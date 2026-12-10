import { BadRequestException, Inject, Injectable, NotFoundException } from "@nestjs/common";
import {
  alertSubscriptions,
  alerts,
  countries,
  notifications,
  products,
  savedProducts,
} from "@gpi/db";
import { QUEUE_NAMES, type AuthUser } from "@gpi/shared-types";
import type {
  CreateAlertInput,
  NotificationsQuery,
  PaginationQuery,
  SavedProductInput,
  UpdateAlertInput,
} from "@gpi/validation";
import { and, count, desc, eq, isNull, sql } from "drizzle-orm";
import { AuditService } from "../audit/audit.service.js";
import { rethrowConflict } from "../common/pg-errors.js";
import { DRIZZLE, type Database } from "../database/database.module.js";
import { QUEUES, type QueueRegistry } from "../queues/queues.module.js";

type Row = Record<string, unknown>;
const num = (v: unknown): number | null => (v === null || v === undefined ? null : Number(v));
const page = <T>(items: T[], total: number, q: PaginationQuery) => ({
  items,
  meta: {
    page: q.page,
    pageSize: q.pageSize,
    total,
    totalPages: Math.max(1, Math.ceil(total / q.pageSize)),
  },
});
const MAX_ALERTS = 50;

/** The signed-in user's own data: saved products, alerts and notifications. Every query is scoped by user id. */
@Injectable()
export class MeService {
  constructor(
    @Inject(DRIZZLE) private readonly db: Database,
    @Inject(QUEUES) private readonly queues: QueueRegistry,
    private readonly audit: AuditService,
  ) {}

  private async requireProduct(id: string) {
    const [p] = await this.db.select({ id: products.id }).from(products).where(eq(products.id, id));
    if (!p) throw new NotFoundException("Product not found");
  }

  // ---- saved products ----
  async saved(userId: string, q: PaginationQuery) {
    const [{ total }] = (await this.db
      .select({ total: count() })
      .from(savedProducts)
      .where(eq(savedProducts.userId, userId))) as [{ total: number }];
    const rows = (
      await this.db.execute(sql`
        select sp.id, sp.product_id, sp.note, sp.created_at, p.canonical_name, p.name_bn, c.name_en as category,
               s.status, s.opportunity_score, s.demand_score, s.growth_score, s.competition_score, s.confidence_score, s.computed_at
        from saved_products sp
        join products p on p.id = sp.product_id
        left join categories c on c.id = p.category_id
        left join lateral (select * from product_scores ps where ps.product_id = p.id order by ps.computed_at desc limit 1) s on true
        where sp.user_id = ${userId}
        order by sp.created_at desc limit ${q.pageSize} offset ${(q.page - 1) * q.pageSize}`)
    ).rows as Row[];
    return page(
      rows.map((r) => ({
        id: r.id,
        productId: r.product_id,
        note: r.note ?? null,
        savedAt: new Date(String(r.created_at)).toISOString(),
        product: {
          name: r.canonical_name,
          nameBn: r.name_bn ?? null,
          category: r.category ?? null,
        },
        score:
          r.status === "scored"
            ? {
                opportunity: num(r.opportunity_score),
                demand: num(r.demand_score),
                growth: num(r.growth_score),
                competition: num(r.competition_score),
                confidence: num(r.confidence_score),
                computedAt: new Date(String(r.computed_at)).toISOString(),
              }
            : null,
      })),
      total,
      q,
    );
  }

  async savedIds(userId: string) {
    const rows = await this.db
      .select({ productId: savedProducts.productId })
      .from(savedProducts)
      .where(eq(savedProducts.userId, userId));
    return rows.map((r) => r.productId);
  }

  async save(userId: string, input: SavedProductInput) {
    await this.requireProduct(input.productId);
    try {
      const [row] = await this.db
        .insert(savedProducts)
        .values({ userId, productId: input.productId, note: input.note ?? null })
        .returning();
      return row;
    } catch (err) {
      rethrowConflict(err, "Product is already saved");
    }
  }

  async updateSaved(userId: string, id: string, note: string | null) {
    const [row] = await this.db
      .update(savedProducts)
      .set({ note })
      .where(and(eq(savedProducts.id, id), eq(savedProducts.userId, userId)))
      .returning();
    if (!row) throw new NotFoundException("Saved product not found");
    return row;
  }

  async unsave(userId: string, productId: string) {
    const res = await this.db
      .delete(savedProducts)
      .where(and(eq(savedProducts.productId, productId), eq(savedProducts.userId, userId)))
      .returning({ id: savedProducts.id });
    if (!res.length) throw new NotFoundException("Saved product not found");
  }

  // ---- alerts ----
  async alerts(userId: string) {
    const rows = (
      await this.db.execute(sql`
        select a.id, a.name, a.kind, a.condition, a.is_active, a.last_state, a.last_evaluated_at, a.last_triggered_at,
               a.created_at, a.product_id, p.canonical_name, p.name_bn, c.code as country
        from alerts a join products p on p.id = a.product_id left join countries c on c.id = a.country_id
        where a.user_id = ${userId} order by a.created_at desc`)
    ).rows as Row[];
    return rows.map((r) => this.alertDto(r));
  }

  private alertDto(r: Row) {
    const t = (v: unknown) => (v ? new Date(String(v)).toISOString() : null);
    return {
      id: r.id,
      name: r.name,
      kind: r.kind,
      condition: r.condition,
      isActive: r.is_active,
      lastState: r.last_state ?? null,
      lastEvaluatedAt: t(r.last_evaluated_at),
      lastTriggeredAt: t(r.last_triggered_at),
      createdAt: t(r.created_at),
      product: { id: r.product_id, name: r.canonical_name, nameBn: r.name_bn ?? null },
      country: r.country ?? null,
    };
  }

  async createAlert(user: AuthUser, input: CreateAlertInput) {
    await this.requireProduct(input.productId);
    let countryId: string | null = null;
    if (input.country) {
      const [c] = await this.db.select().from(countries).where(eq(countries.code, input.country));
      if (!c?.enabled) throw new BadRequestException(`Country ${input.country} is not enabled`);
      countryId = c.id;
    }
    const [{ n }] = (await this.db
      .select({ n: count() })
      .from(alerts)
      .where(eq(alerts.userId, user.id))) as [{ n: number }];
    if (n >= MAX_ALERTS) throw new BadRequestException(`You can have at most ${MAX_ALERTS} alerts`);
    const alert = await this.db.transaction(async (tx) => {
      const [a] = await tx
        .insert(alerts)
        .values({
          userId: user.id,
          productId: input.productId,
          countryId,
          name: input.name,
          kind: input.condition.kind,
          condition: input.condition,
        })
        .returning();
      await tx.insert(alertSubscriptions).values({ alertId: a!.id, channel: "in_app" });
      return a!;
    });
    await this.enqueue([alert.id]);
    await this.audit.log({
      action: "alert.create",
      userId: user.id,
      entityType: "alert",
      entityId: alert.id,
    });
    return (await this.alerts(user.id)).find((a) => a.id === alert.id);
  }

  private async enqueue(alertIds: string[]) {
    await this.queues
      .get(QUEUE_NAMES.alerts)!
      .add(
        "evaluate",
        { alertIds },
        { jobId: `alerts-${alertIds.join("-").slice(0, 100)}-${Date.now()}` },
      );
  }

  async updateAlert(userId: string, id: string, input: UpdateAlertInput) {
    const [row] = await this.db
      .update(alerts)
      .set({
        ...(input.name !== undefined && { name: input.name }),
        ...(input.isActive !== undefined && { isActive: input.isActive }),
      })
      .where(and(eq(alerts.id, id), eq(alerts.userId, userId)))
      .returning({ id: alerts.id, isActive: alerts.isActive });
    if (!row) throw new NotFoundException("Alert not found");
    if (row.isActive && input.isActive) await this.enqueue([row.id]);
    return (await this.alerts(userId)).find((a) => a.id === id);
  }

  async deleteAlert(userId: string, id: string) {
    const res = await this.db
      .delete(alerts)
      .where(and(eq(alerts.id, id), eq(alerts.userId, userId)))
      .returning({ id: alerts.id });
    if (!res.length) throw new NotFoundException("Alert not found");
  }

  // ---- notifications ----
  async notifications(userId: string, q: NotificationsQuery) {
    const where = and(
      eq(notifications.userId, userId),
      q.unread === "true" ? isNull(notifications.readAt) : undefined,
    );
    const [{ total }] = (await this.db
      .select({ total: count() })
      .from(notifications)
      .where(where)) as [{ total: number }];
    const [{ unread }] = (await this.db
      .select({ unread: count() })
      .from(notifications)
      .where(and(eq(notifications.userId, userId), isNull(notifications.readAt)))) as [
      { unread: number },
    ];
    const items = await this.db
      .select()
      .from(notifications)
      .where(where)
      .orderBy(desc(notifications.createdAt))
      .limit(q.pageSize)
      .offset((q.page - 1) * q.pageSize);
    return {
      ...page(
        items.map(({ userId: _u, ...n }) => n),
        total,
        q,
      ),
      unread,
    };
  }

  async markRead(userId: string, id: string) {
    const [row] = await this.db
      .update(notifications)
      .set({ readAt: sql`coalesce(${notifications.readAt}, now())` })
      .where(and(eq(notifications.id, id), eq(notifications.userId, userId)))
      .returning({ id: notifications.id });
    if (!row) throw new NotFoundException("Notification not found");
  }

  async markAllRead(userId: string) {
    const res = await this.db
      .update(notifications)
      .set({ readAt: sql`now()` })
      .where(and(eq(notifications.userId, userId), isNull(notifications.readAt)))
      .returning({ id: notifications.id });
    return { updated: res.length };
  }
}
