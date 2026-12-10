import { bigserial, boolean, index, jsonb, pgTable, text, uuid } from "drizzle-orm/pg-core";
import { createdAt, id, ts } from "./_helpers.js";
import { products, keywords } from "./catalog.js";
import { countries } from "./geography.js";
import { users } from "./identity.js";

export const alerts = pgTable(
  "alerts",
  {
    id: id(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    countryId: uuid("country_id").references(() => countries.id, { onDelete: "cascade" }),
    productId: uuid("product_id").references(() => products.id, { onDelete: "cascade" }),
    keywordId: uuid("keyword_id").references(() => keywords.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    kind: text("kind").notNull(), // trend_status | score_threshold | price_change
    condition: jsonb("condition").$type<Record<string, unknown>>().notNull(),
    isActive: boolean("is_active").notNull().default(true),
    /** Last evaluated condition state; a notification is sent only when it changes to "met". */
    lastState: text("last_state"),
    lastEvaluatedAt: ts("last_evaluated_at"),
    lastTriggeredAt: ts("last_triggered_at"),
    createdAt: createdAt(),
  },
  (t) => [index("alerts_user_idx").on(t.userId, t.isActive)],
);

export const alertSubscriptions = pgTable(
  "alert_subscriptions",
  {
    id: id(),
    alertId: uuid("alert_id")
      .notNull()
      .references(() => alerts.id, { onDelete: "cascade" }),
    channel: text("channel").notNull(), // in_app | email
    target: text("target"),
    lastTriggeredAt: ts("last_triggered_at"),
    createdAt: createdAt(),
  },
  (t) => [index("alert_subscriptions_alert_idx").on(t.alertId)],
);

/** In-app notification center. */
export const notifications = pgTable(
  "notifications",
  {
    id: id(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    alertId: uuid("alert_id").references(() => alerts.id, { onDelete: "set null" }),
    kind: text("kind").notNull(), // alert | report | system
    title: text("title").notNull(),
    body: text("body").notNull(),
    data: jsonb("data").$type<Record<string, unknown>>().notNull().default({}),
    readAt: ts("read_at"),
    createdAt: createdAt(),
  },
  (t) => [index("notifications_user_idx").on(t.userId, t.readAt, t.createdAt)],
);

export const systemEvents = pgTable(
  "system_events",
  {
    id: bigserial("id", { mode: "number" }).primaryKey(),
    level: text("level").notNull(), // info | warn | error
    source: text("source").notNull(),
    message: text("message").notNull(),
    data: jsonb("data").$type<Record<string, unknown>>().notNull().default({}),
    createdAt: createdAt(),
  },
  (t) => [index("system_events_level_idx").on(t.level, t.createdAt)],
);
