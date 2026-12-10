import { ConflictException, Inject, Injectable, UnauthorizedException } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import type { AuthUser } from "@gpi/shared-types";
import type { LoginInput, RegisterInput } from "@gpi/validation";
import { and, eq, isNull } from "drizzle-orm";
import { randomBytes } from "node:crypto";
import { AuditService } from "../audit/audit.service.js";
import type { Env } from "../config/env.js";
import { DRIZZLE, type Database } from "../database/database.module.js";
import {
  passwordResetTokens,
  permissions,
  rolePermissions,
  roles,
  userRoles,
  users,
} from "@gpi/db";
import type { ClientMeta, TokenPair } from "./auth.types.js";
import { MailService } from "./mail.service.js";
import { PasswordService } from "./password.service.js";
import { sha256, TokenService } from "./token.service.js";

@Injectable()
export class AuthService {
  constructor(
    @Inject(DRIZZLE) private readonly db: Database,
    private readonly passwords: PasswordService,
    private readonly tokens: TokenService,
    private readonly audit: AuditService,
    private readonly mail: MailService,
    private readonly config: ConfigService<Env, true>,
  ) {}

  async register(
    input: RegisterInput,
    meta: ClientMeta,
  ): Promise<{ user: AuthUser; tokens: TokenPair }> {
    const passwordHash = await this.passwords.hash(input.password);
    const userId = await this.db.transaction(async (tx) => {
      const [existing] = await tx
        .select({ id: users.id })
        .from(users)
        .where(eq(users.email, input.email));
      if (existing) throw new ConflictException("An account with this email already exists");
      const [created] = await tx
        .insert(users)
        // Registration signs the user in, so it counts as their first login.
        .values({
          email: input.email,
          passwordHash,
          name: input.name,
          locale: input.locale,
          lastLoginAt: new Date(),
        })
        .returning({ id: users.id });
      const [role] = await tx.select({ id: roles.id }).from(roles).where(eq(roles.name, "user"));
      if (!role) throw new Error("System role 'user' is missing; run database migrations");
      await tx.insert(userRoles).values({ userId: created!.id, roleId: role.id });
      return created!.id;
    });

    const user = await this.loadAuthUser(userId);
    await this.audit.log({ action: "auth.register", userId, ...meta });
    return { user, tokens: await this.tokens.issue(user, meta) };
  }

  async login(input: LoginInput, meta: ClientMeta): Promise<{ user: AuthUser; tokens: TokenPair }> {
    const [row] = await this.db.select().from(users).where(eq(users.email, input.email));
    if (!row) {
      await this.passwords.verifyDummy(input.password);
      await this.audit.log({
        action: "auth.login.failed",
        ...meta,
        metadata: { reason: "unknown_email" },
      });
      throw new UnauthorizedException("Invalid email or password");
    }
    const ok = await this.passwords.verify(row.passwordHash, input.password);
    if (!ok || row.status !== "active") {
      await this.audit.log({
        action: "auth.login.failed",
        userId: row.id,
        ...meta,
        metadata: { reason: ok ? "inactive" : "bad_password" },
      });
      throw new UnauthorizedException("Invalid email or password");
    }

    if (this.passwords.needsRehash(row.passwordHash)) {
      await this.db
        .update(users)
        .set({ passwordHash: await this.passwords.hash(input.password) })
        .where(eq(users.id, row.id));
    }
    await this.db.update(users).set({ lastLoginAt: new Date() }).where(eq(users.id, row.id));

    const user = await this.loadAuthUser(row.id);
    await this.audit.log({ action: "auth.login.success", userId: row.id, ...meta });
    return { user, tokens: await this.tokens.issue(user, meta) };
  }

  async refresh(
    presented: string,
    meta: ClientMeta,
  ): Promise<{ user: AuthUser; tokens: TokenPair }> {
    const rotated = await this.tokens.rotate(presented, meta);
    // Roles/permissions are re-read here, so role changes take effect at the next refresh.
    const user = await this.loadAuthUser(rotated.userId);
    return {
      user,
      tokens: {
        accessToken: await this.tokens.signAccess(user),
        refreshToken: rotated.refreshToken,
        accessExpiresInSeconds: this.config.get("JWT_ACCESS_TTL_SECONDS", { infer: true }),
      },
    };
  }

  async logout(presented: string | undefined, meta: ClientMeta): Promise<void> {
    if (!presented) return;
    const userId = await this.tokens.revokeFamilyOf(presented);
    if (userId) await this.audit.log({ action: "auth.logout", userId, ...meta });
  }

  /** Always resolves identically so the endpoint cannot be used to discover registered emails. */
  async requestPasswordReset(email: string, meta: ClientMeta): Promise<void> {
    const [row] = await this.db
      .select({ id: users.id, status: users.status })
      .from(users)
      .where(eq(users.email, email));
    if (!row || row.status !== "active") return;

    await this.db
      .update(passwordResetTokens)
      .set({ usedAt: new Date() })
      .where(and(eq(passwordResetTokens.userId, row.id), isNull(passwordResetTokens.usedAt)));
    const token = randomBytes(32).toString("base64url");
    const ttlMs = this.config.get("PASSWORD_RESET_TTL_MINUTES", { infer: true }) * 60_000;
    await this.db.insert(passwordResetTokens).values({
      userId: row.id,
      tokenHash: sha256(token),
      expiresAt: new Date(Date.now() + ttlMs),
    });

    const url = `${this.config.get("WEB_URL", { infer: true })}/reset-password?token=${token}`;
    await this.mail.sendPasswordReset(email, url);
    await this.audit.log({ action: "auth.password_reset.requested", userId: row.id, ...meta });
  }

  async resetPassword(token: string, newPassword: string, meta: ClientMeta): Promise<void> {
    const hash = sha256(token);
    const passwordHash = await this.passwords.hash(newPassword);
    const userId = await this.db.transaction(async (tx) => {
      const [row] = await tx
        .select()
        .from(passwordResetTokens)
        .where(eq(passwordResetTokens.tokenHash, hash))
        .for("update");
      if (!row || row.usedAt || row.expiresAt.getTime() <= Date.now()) {
        throw new UnauthorizedException("Invalid or expired reset token");
      }
      await tx
        .update(passwordResetTokens)
        .set({ usedAt: new Date() })
        .where(eq(passwordResetTokens.id, row.id));
      await tx.update(users).set({ passwordHash }).where(eq(users.id, row.userId));
      return row.userId;
    });
    await this.tokens.revokeAllForUser(userId); // a reset signs the account out everywhere
    await this.audit.log({ action: "auth.password_reset.completed", userId, ...meta });
  }

  async loadAuthUser(userId: string): Promise<AuthUser> {
    const [u] = await this.db.select().from(users).where(eq(users.id, userId));
    if (!u) throw new UnauthorizedException("User not found");
    const roleRows = await this.db
      .select({ name: roles.name })
      .from(userRoles)
      .innerJoin(roles, eq(roles.id, userRoles.roleId))
      .where(eq(userRoles.userId, userId));
    const permRows = await this.db
      .selectDistinct({ key: permissions.key })
      .from(userRoles)
      .innerJoin(rolePermissions, eq(rolePermissions.roleId, userRoles.roleId))
      .innerJoin(permissions, eq(permissions.id, rolePermissions.permissionId))
      .where(eq(userRoles.userId, userId));
    return {
      id: u.id,
      email: u.email,
      name: u.name,
      locale: u.locale,
      roles: roleRows.map((r) => r.name),
      permissions: permRows.map((p) => p.key),
    };
  }
}
