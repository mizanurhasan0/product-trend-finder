import { Inject, Injectable, UnauthorizedException } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { JwtService } from "@nestjs/jwt";
import type { AuthUser } from "@gpi/shared-types";
import { and, eq, isNull } from "drizzle-orm";
import { createHash, randomBytes, randomUUID } from "node:crypto";
import { AuditService } from "../audit/audit.service.js";
import type { Env } from "../config/env.js";
import { DRIZZLE, type Database } from "../database/database.module.js";
import { refreshTokens, users } from "@gpi/db";
import type { ClientMeta, TokenPair } from "./auth.types.js";

export const sha256 = (value: string): string => createHash("sha256").update(value).digest("hex");

@Injectable()
export class TokenService {
  private readonly accessTtl: number;
  private readonly refreshTtlMs: number;

  constructor(
    @Inject(DRIZZLE) private readonly db: Database,
    private readonly jwt: JwtService,
    private readonly audit: AuditService,
    config: ConfigService<Env, true>,
  ) {
    this.accessTtl = config.get("JWT_ACCESS_TTL_SECONDS", { infer: true });
    this.refreshTtlMs = config.get("REFRESH_TTL_DAYS", { infer: true }) * 86_400_000;
  }

  /** Short-lived stateless access token carrying roles and permissions (revocation lag <= TTL). */
  async signAccess(user: AuthUser): Promise<string> {
    return this.jwt.signAsync(
      {
        email: user.email,
        name: user.name,
        locale: user.locale,
        roles: user.roles,
        permissions: user.permissions,
      },
      { subject: user.id, expiresIn: this.accessTtl },
    );
  }

  async verifyAccess(token: string): Promise<AuthUser | null> {
    try {
      const p = await this.jwt.verifyAsync<{
        sub: string;
        email: string;
        name: string;
        locale: string;
        roles: string[];
        permissions: string[];
      }>(token, { algorithms: ["HS256"] });
      return {
        id: p.sub,
        email: p.email,
        name: p.name,
        locale: p.locale,
        roles: p.roles,
        permissions: p.permissions,
      };
    } catch {
      return null;
    }
  }

  /** Starts a new session (token family) and returns an access/refresh pair. */
  async issue(
    user: AuthUser,
    meta: ClientMeta,
    familyId: string = randomUUID(),
  ): Promise<TokenPair> {
    const refreshToken = await this.createRefresh(user.id, familyId, meta);
    return {
      accessToken: await this.signAccess(user),
      refreshToken,
      accessExpiresInSeconds: this.accessTtl,
    };
  }

  private async createRefresh(userId: string, familyId: string, meta: ClientMeta): Promise<string> {
    const token = randomBytes(32).toString("base64url");
    await this.db.insert(refreshTokens).values({
      userId,
      familyId,
      tokenHash: sha256(token),
      expiresAt: new Date(Date.now() + this.refreshTtlMs),
      userAgent: meta.userAgent?.slice(0, 500) ?? null,
      ip: meta.ip ?? null,
    });
    return token;
  }

  /**
   * Refresh-token rotation. Each token is single-use; presenting an already-rotated token means it
   * was stolen or replayed, so the whole family (session) is revoked.
   */
  async rotate(
    presented: string,
    meta: ClientMeta,
  ): Promise<{ userId: string; familyId: string; refreshToken: string }> {
    const hash = sha256(presented);
    const result = await this.db.transaction(async (tx) => {
      const [row] = await tx
        .select()
        .from(refreshTokens)
        .where(eq(refreshTokens.tokenHash, hash))
        .for("update");
      if (!row) return { error: "unknown" as const };
      if (row.revokedAt) {
        await tx
          .update(refreshTokens)
          .set({ revokedAt: new Date() })
          .where(and(eq(refreshTokens.familyId, row.familyId), isNull(refreshTokens.revokedAt)));
        return { error: "reuse" as const, userId: row.userId, familyId: row.familyId };
      }
      if (row.expiresAt.getTime() <= Date.now()) return { error: "expired" as const };

      const [owner] = await tx
        .select({ status: users.status })
        .from(users)
        .where(eq(users.id, row.userId));
      if (!owner || owner.status !== "active") return { error: "inactive" as const };

      const next = randomBytes(32).toString("base64url");
      const [created] = await tx
        .insert(refreshTokens)
        .values({
          userId: row.userId,
          familyId: row.familyId,
          tokenHash: sha256(next),
          expiresAt: new Date(Date.now() + this.refreshTtlMs),
          userAgent: meta.userAgent?.slice(0, 500) ?? null,
          ip: meta.ip ?? null,
        })
        .returning({ id: refreshTokens.id });
      await tx
        .update(refreshTokens)
        .set({ revokedAt: new Date(), replacedById: created!.id })
        .where(eq(refreshTokens.id, row.id));
      return { ok: true as const, userId: row.userId, familyId: row.familyId, refreshToken: next };
    });

    if ("error" in result) {
      if (result.error === "reuse") {
        await this.audit.log({
          action: "auth.refresh.reuse_detected",
          userId: result.userId,
          ...meta,
          metadata: { familyId: result.familyId },
        });
      }
      throw new UnauthorizedException("Invalid refresh token");
    }
    return result;
  }

  /** Revokes the session that the presented refresh token belongs to. Idempotent. */
  async revokeFamilyOf(presented: string): Promise<string | null> {
    const [row] = await this.db
      .select()
      .from(refreshTokens)
      .where(eq(refreshTokens.tokenHash, sha256(presented)));
    if (!row) return null;
    await this.db
      .update(refreshTokens)
      .set({ revokedAt: new Date() })
      .where(and(eq(refreshTokens.familyId, row.familyId), isNull(refreshTokens.revokedAt)));
    return row.userId;
  }

  async revokeAllForUser(userId: string): Promise<void> {
    await this.db
      .update(refreshTokens)
      .set({ revokedAt: new Date() })
      .where(and(eq(refreshTokens.userId, userId), isNull(refreshTokens.revokedAt)));
  }

  get refreshTtl(): number {
    return this.refreshTtlMs;
  }
}
