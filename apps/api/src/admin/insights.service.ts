import { BadRequestException, Inject, Injectable, NotFoundException } from "@nestjs/common";
import { auditLogs, refreshTokens, roles, userRoles, users } from "@gpi/db";
import type { AuthUser } from "@gpi/shared-types";
import type {
  AdminUsersQuery,
  AuditQuery,
  SystemEventsQuery,
  UpdateUserInput,
} from "@gpi/validation";
import { and, eq, inArray, isNull, sql } from "drizzle-orm";
import { AiService } from "../ai/ai.service.js";
import { AuditService } from "../audit/audit.service.js";
import { DRIZZLE, type Database } from "../database/database.module.js";

type Row = Record<string, unknown>;
const num = (v: unknown): number => (v === null || v === undefined ? 0 : Number(v));
const iso = (v: unknown) => (v ? new Date(String(v)).toISOString() : null);
const meta = (total: number, q: { page: number; pageSize: number }) => ({
  page: q.page,
  pageSize: q.pageSize,
  total,
  totalPages: Math.max(1, Math.ceil(total / q.pageSize)),
});

/** Admin overview, users, audit history, AI usage, scoring configuration and system events. */
@Injectable()
export class AdminInsightsService {
  constructor(
    @Inject(DRIZZLE) private readonly db: Database,
    private readonly audit: AuditService,
    private readonly ai: AiService,
  ) {}

  private async rows(q: ReturnType<typeof sql>) {
    return (await this.db.execute(q)).rows as Row[];
  }

  async overview() {
    const [u] = await this.rows(sql`
      select count(*)::int as total, count(*) filter (where status = 'active')::int as active,
             count(*) filter (where status = 'suspended')::int as suspended,
             count(*) filter (where created_at > now() - interval '7 days')::int as new7d,
             count(*) filter (where last_login_at > now() - interval '7 days')::int as active7d
      from users`);
    const [d] = await this.rows(sql`
      select (select count(*)::int from products where is_active) as products,
             (select count(*)::int from normalized_observations) as observations,
             (select count(*)::int from marketplace_listings) as listings,
             (select count(*)::int from data_sources where status = 'enabled') as sources_enabled,
             (select count(*)::int from data_sources) as sources_total`);
    const [j] = await this.rows(sql`
      select count(*) filter (where status = 'failed' and created_at > now() - interval '24 hours')::int as failed24h,
             count(*) filter (where status in ('queued','running'))::int as active,
             count(*) filter (where status = 'succeeded' and created_at > now() - interval '24 hours')::int as completed24h
      from collection_jobs`);
    const [a] = await this.rows(sql`
      select coalesce(sum(quantity) filter (where metric = 'ai_tokens' and recorded_at > now() - interval '30 days'), 0)::bigint as tokens30d,
             (select count(*)::int from ai_reports where created_at > now() - interval '30 days') as reports30d,
             (select count(*)::int from ai_reports where status = 'failed' and created_at > now() - interval '30 days') as failed_reports30d,
             (select count(*)::int from ai_conversations where created_at > now() - interval '30 days') as conversations30d
      from usage_records`);
    const recentErrors = await this.rows(sql`
      select id, source, message, created_at from system_events where level = 'error' order by created_at desc limit 5`);
    return {
      users: {
        total: num(u?.total),
        active: num(u?.active),
        suspended: num(u?.suspended),
        new7d: num(u?.new7d),
        active7d: num(u?.active7d),
      },
      data: {
        products: num(d?.products),
        observations: num(d?.observations),
        listings: num(d?.listings),
        sourcesEnabled: num(d?.sources_enabled),
        sourcesTotal: num(d?.sources_total),
      },
      jobs: {
        failed24h: num(j?.failed24h),
        active: num(j?.active),
        completed24h: num(j?.completed24h),
      },
      ai: {
        ...this.ai.status(),
        tokens30d: num(a?.tokens30d),
        reports30d: num(a?.reports30d),
        failedReports30d: num(a?.failed_reports30d),
        conversations30d: num(a?.conversations30d),
      },
      recentErrors: recentErrors.map((e) => ({
        id: num(e.id),
        source: e.source,
        message: e.message,
        createdAt: iso(e.created_at),
      })),
    };
  }

  async users(q: AdminUsersQuery) {
    const like = q.q ? `%${q.q.replace(/[%_\\]/g, (m) => `\\${m}`)}%` : null;
    const where = sql`where true
      ${like ? sql`and (u.email ilike ${like} or u.name ilike ${like})` : sql``}
      ${q.status ? sql`and u.status = ${q.status}` : sql``}`;
    const [{ total }] = (await this.rows(
      sql`select count(*)::int as total from users u ${where}`,
    )) as [{ total: number }];
    const items = await this.rows(sql`
      select u.id, u.email, u.name, u.status, u.locale, u.created_at, u.last_login_at,
             coalesce(array_agg(r.name order by r.name) filter (where r.name is not null), '{}') as roles
      from users u left join user_roles ur on ur.user_id = u.id left join roles r on r.id = ur.role_id
      ${where} group by u.id order by u.created_at desc
      limit ${q.pageSize} offset ${(q.page - 1) * q.pageSize}`);
    return {
      items: items.map((r) => ({
        id: r.id,
        email: r.email,
        name: r.name,
        status: r.status,
        locale: r.locale,
        roles: r.roles as string[],
        createdAt: iso(r.created_at),
        lastLoginAt: iso(r.last_login_at),
      })),
      meta: meta(total, q),
    };
  }

  async updateUser(actor: AuthUser, id: string, input: UpdateUserInput, ip?: string) {
    if (
      actor.id === id &&
      (input.status === "suspended" || (input.roles && !input.roles.includes("admin")))
    )
      throw new BadRequestException("You cannot suspend yourself or remove your own admin role");
    if (input.roles && !actor.permissions.includes("roles:manage"))
      throw new BadRequestException("Changing roles requires the roles:manage permission");
    const [target] = await this.db.select({ id: users.id }).from(users).where(eq(users.id, id));
    if (!target) throw new NotFoundException("User not found");
    await this.db.transaction(async (tx) => {
      if (input.status) {
        await tx
          .update(users)
          .set({ status: input.status, updatedAt: new Date() })
          .where(eq(users.id, id));
        if (input.status === "suspended")
          await tx
            .update(refreshTokens)
            .set({ revokedAt: new Date() })
            .where(and(eq(refreshTokens.userId, id), isNull(refreshTokens.revokedAt)));
      }
      if (input.roles) {
        const roleRows = await tx.select().from(roles).where(inArray(roles.name, input.roles));
        await tx.delete(userRoles).where(eq(userRoles.userId, id));
        await tx.insert(userRoles).values(roleRows.map((r) => ({ userId: id, roleId: r.id })));
      }
    });
    await this.audit.log({
      action: "admin.user.update",
      userId: actor.id,
      entityType: "user",
      entityId: id,
      ip,
      metadata: { ...input },
    });
    const [row] = await this.rows(sql`
      select u.id, u.email, u.name, u.status, coalesce(array_agg(r.name order by r.name) filter (where r.name is not null), '{}') as roles
      from users u left join user_roles ur on ur.user_id = u.id left join roles r on r.id = ur.role_id
      where u.id = ${id} group by u.id`);
    return row;
  }

  async roles() {
    const rows = await this.rows(sql`
      select r.name, r.description, coalesce(array_agg(p.key order by p.key) filter (where p.key is not null), '{}') as permissions,
             (select count(*)::int from user_roles ur where ur.role_id = r.id) as users
      from roles r left join role_permissions rp on rp.role_id = r.id left join permissions p on p.id = rp.permission_id
      group by r.id order by r.name`);
    return rows.map((r) => ({
      name: r.name,
      description: r.description,
      permissions: r.permissions,
      users: num(r.users),
    }));
  }

  async auditLogs(q: AuditQuery) {
    const where = and(
      q.action
        ? sql`${auditLogs.action} like ${`${q.action.replace(/[%_\\]/g, (m) => `\\${m}`)}%`}`
        : undefined,
      q.userId ? eq(auditLogs.userId, q.userId) : undefined,
    );
    const [{ total }] = (await this.db
      .select({ total: sql<number>`count(*)::int` })
      .from(auditLogs)
      .where(where)) as [{ total: number }];
    const items = await this.db
      .select({
        id: auditLogs.id,
        action: auditLogs.action,
        userId: auditLogs.userId,
        email: users.email,
        entityType: auditLogs.entityType,
        entityId: auditLogs.entityId,
        ip: auditLogs.ip,
        metadata: auditLogs.metadata,
        createdAt: auditLogs.createdAt,
      })
      .from(auditLogs)
      .leftJoin(users, eq(users.id, auditLogs.userId))
      .where(where)
      .orderBy(sql`${auditLogs.createdAt} desc, ${auditLogs.id} desc`)
      .limit(q.pageSize)
      .offset((q.page - 1) * q.pageSize);
    return { items, meta: meta(total, q) };
  }

  async aiUsage() {
    const daily = await this.rows(sql`
      select date_trunc('day', recorded_at)::date as day, sum(quantity)::bigint as tokens, count(*)::int as calls
      from usage_records where metric = 'ai_tokens' and recorded_at > now() - interval '30 days'
      group by 1 order by 1`);
    const models = await this.rows(sql`
      select coalesce(metadata->>'model', 'unknown') as model, coalesce(metadata->>'purpose', 'unknown') as purpose,
             sum(quantity)::bigint as tokens, count(*)::int as calls
      from usage_records where metric = 'ai_tokens' and recorded_at > now() - interval '30 days'
      group by 1, 2 order by tokens desc`);
    const topUsers = await this.rows(sql`
      select u.email, sum(r.quantity)::bigint as tokens, count(*)::int as calls
      from usage_records r join users u on u.id = r.user_id
      where r.metric = 'ai_tokens' and r.recorded_at > now() - interval '30 days'
      group by u.email order by tokens desc limit 10`);
    const reports = await this.rows(
      sql`select status, count(*)::int as n from ai_reports group by status`,
    );
    return {
      status: this.ai.status(),
      note: "Token counts are reported by the provider per request. Provider-side quotas and billing are managed in the provider console.",
      daily: daily.map((d) => ({
        day: new Date(String(d.day)).toISOString().slice(0, 10),
        tokens: num(d.tokens),
        calls: num(d.calls),
      })),
      byModel: models.map((m) => ({
        model: m.model,
        purpose: m.purpose,
        tokens: num(m.tokens),
        calls: num(m.calls),
      })),
      topUsers: topUsers.map((t) => ({
        email: t.email,
        tokens: num(t.tokens),
        calls: num(t.calls),
      })),
      reports: Object.fromEntries(reports.map((r) => [String(r.status), num(r.n)])),
    };
  }

  async scoring() {
    const versions = await this.rows(sql`
      select sv.id, sv.version, sv.config, sv.methodology, sv.is_active, sv.created_at,
             (select count(*)::int from product_scores ps where ps.score_version_id = sv.id) as scores
      from score_versions sv order by sv.created_at desc`);
    return {
      note: "Scoring versions are defined in code (packages/scoring-engine) and recorded here when first used, so every stored score can be traced to its exact weights. A new configuration ships as a new version.",
      versions: versions.map((v) => ({
        id: v.id,
        version: v.version,
        config: v.config,
        methodology: v.methodology,
        isActive: v.is_active,
        scores: num(v.scores),
        createdAt: iso(v.created_at),
      })),
    };
  }

  async systemEvents(q: SystemEventsQuery) {
    const where = q.level ? sql`where level = ${q.level}` : sql``;
    const [{ total }] = (await this.rows(
      sql`select count(*)::int as total from system_events ${where}`,
    )) as [{ total: number }];
    const items = await this.rows(sql`
      select id, level, source, message, data, created_at from system_events ${where}
      order by created_at desc, id desc limit ${q.pageSize} offset ${(q.page - 1) * q.pageSize}`);
    return {
      items: items.map((e) => ({
        id: num(e.id),
        level: e.level,
        source: e.source,
        message: e.message,
        data: e.data,
        createdAt: iso(e.created_at),
      })),
      meta: meta(total, q),
    };
  }
}
