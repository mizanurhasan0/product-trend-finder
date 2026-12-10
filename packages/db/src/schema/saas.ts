import { boolean, index, integer, jsonb, pgTable, text, uuid, bigint } from "drizzle-orm/pg-core";
import { createdAt, id, ts } from "./_helpers.js";
import { users } from "./identity.js";

export const plans = pgTable("plans", {
  id: id(),
  key: text("key").notNull().unique(),
  name: text("name").notNull(),
  priceMinor: integer("price_minor").notNull().default(0), // minor currency units
  currency: text("currency").notNull().default("BDT"),
  limits: jsonb("limits").$type<Record<string, number>>().notNull().default({}),
  isActive: boolean("is_active").notNull().default(true),
  createdAt: createdAt(),
});

export const subscriptions = pgTable(
  "subscriptions",
  {
    id: id(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    planId: uuid("plan_id")
      .notNull()
      .references(() => plans.id, { onDelete: "restrict" }),
    status: text("status").notNull(), // active | past_due | cancelled
    currentPeriodStart: ts("current_period_start").notNull(),
    currentPeriodEnd: ts("current_period_end").notNull(),
    cancelAt: ts("cancel_at"),
    createdAt: createdAt(),
  },
  (t) => [index("subscriptions_user_idx").on(t.userId)],
);

export const usageRecords = pgTable(
  "usage_records",
  {
    id: id(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    metric: text("metric").notNull(), // ai_tokens | reports | research_runs
    quantity: bigint("quantity", { mode: "number" }).notNull(),
    metadata: jsonb("metadata").$type<Record<string, unknown>>().notNull().default({}),
    recordedAt: ts("recorded_at").notNull().defaultNow(),
  },
  (t) => [
    index("usage_user_metric_idx").on(t.userId, t.metric, t.recordedAt),
    index("usage_records_recorded_idx").on(t.recordedAt), // admin AI usage over the last 30 days
  ],
);

export const payments = pgTable(
  "payments",
  {
    id: id(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "restrict" }),
    subscriptionId: uuid("subscription_id").references(() => subscriptions.id, {
      onDelete: "set null",
    }),
    amountMinor: integer("amount_minor").notNull(),
    currency: text("currency").notNull(),
    status: text("status").notNull(),
    provider: text("provider").notNull(),
    providerReference: text("provider_reference"),
    createdAt: createdAt(),
  },
  (t) => [index("payments_user_idx").on(t.userId, t.createdAt)],
);
