import {
  boolean,
  index,
  integer,
  jsonb,
  numeric,
  pgTable,
  text,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";
import { createdAt, id, ts } from "./_helpers.js";
import { keywords, products } from "./catalog.js";
import { scoreStatusEnum, trendStatusEnum } from "./enums.js";
import { countries } from "./geography.js";

/** Versioned scoring configuration (weights, thresholds, staleness rules). Immutable once used. */
export const scoreVersions = pgTable("score_versions", {
  id: id(),
  version: text("version").notNull().unique(),
  config: jsonb("config").$type<Record<string, unknown>>().notNull(),
  methodology: text("methodology").notNull(),
  isActive: boolean("is_active").notNull().default(false),
  createdAt: createdAt(),
});

export const trendMetrics = pgTable(
  "trend_metrics",
  {
    id: id(),
    productId: uuid("product_id").references(() => products.id, { onDelete: "cascade" }),
    keywordId: uuid("keyword_id").references(() => keywords.id, { onDelete: "cascade" }),
    countryId: uuid("country_id")
      .notNull()
      .references(() => countries.id, { onDelete: "cascade" }),
    metric: text("metric").notNull(),
    periodStart: ts("period_start").notNull(),
    periodEnd: ts("period_end").notNull(),
    sourceKey: text("source_key"), // which data source's series was analysed
    value: numeric("value", { precision: 20, scale: 6 }).notNull(),
    movingAverage: numeric("moving_average", { precision: 20, scale: 6 }),
    growthPct: numeric("growth_pct", { precision: 12, scale: 4 }),
    zScore: numeric("z_score", { precision: 10, scale: 4 }),
    sampleSize: integer("sample_size").notNull(),
    evidence: jsonb("evidence").$type<unknown>().notNull().default([]), // normalized_observation ids
    createdAt: createdAt(),
  },
  (t) => [
    index("trend_metrics_product_idx").on(t.productId, t.metric, t.periodEnd),
    index("trend_metrics_keyword_idx").on(t.keywordId, t.metric, t.periodEnd),
    // One analysis row per keyword/country/metric/period: re-running an analysis updates it instead of duplicating.
    uniqueIndex("trend_metrics_keyword_period_uq").on(
      t.keywordId,
      t.countryId,
      t.metric,
      t.periodEnd,
    ),
  ],
);

/**
 * Append-only scoring history. A null score means "not computable from the available evidence", never zero.
 * `status = insufficient_data` means the opportunity score was not computed (sub-scores that had evidence are kept).
 */
export const productScores = pgTable(
  "product_scores",
  {
    id: id(),
    productId: uuid("product_id")
      .notNull()
      .references(() => products.id, { onDelete: "cascade" }),
    countryId: uuid("country_id")
      .notNull()
      .references(() => countries.id, { onDelete: "cascade" }),
    scoreVersionId: uuid("score_version_id")
      .notNull()
      .references(() => scoreVersions.id, { onDelete: "restrict" }),
    status: scoreStatusEnum("status").notNull(),
    demandScore: numeric("demand_score", { precision: 5, scale: 2 }),
    growthScore: numeric("growth_score", { precision: 5, scale: 2 }),
    competitionScore: numeric("competition_score", { precision: 5, scale: 2 }),
    opportunityScore: numeric("opportunity_score", { precision: 5, scale: 2 }),
    confidenceScore: numeric("confidence_score", { precision: 5, scale: 2 }),
    evidence: jsonb("evidence").$type<unknown>().notNull().default({}),
    methodology: jsonb("methodology").$type<unknown>().notNull().default({}),
    computedAt: ts("computed_at").notNull().defaultNow(),
  },
  (t) => [
    index("product_scores_latest_idx").on(t.productId, t.countryId, t.computedAt),
    index("product_scores_opportunity_idx").on(t.countryId, t.opportunityScore),
  ],
);

export const trendEvents = pgTable(
  "trend_events",
  {
    id: id(),
    productId: uuid("product_id").references(() => products.id, { onDelete: "cascade" }),
    keywordId: uuid("keyword_id").references(() => keywords.id, { onDelete: "cascade" }),
    countryId: uuid("country_id")
      .notNull()
      .references(() => countries.id, { onDelete: "cascade" }),
    metric: text("metric"),
    rulesVersion: text("rules_version"),
    status: trendStatusEnum("status").notNull(),
    explanation: text("explanation").notNull(), // human-readable reasoning derived from the statistics
    statistics: jsonb("statistics").$type<Record<string, unknown>>().notNull(), // growth, z-score, consistency, seasonality
    supportingObservationIds: jsonb("supporting_observation_ids")
      .$type<string[]>()
      .notNull()
      .default([]),
    detectedAt: ts("detected_at").notNull().defaultNow(),
  },
  (t) => [
    index("trend_events_country_status_idx").on(t.countryId, t.status, t.detectedAt),
    // Alert evaluation and product pages read the latest event per keyword.
    index("trend_events_keyword_idx").on(t.keywordId, t.detectedAt),
  ],
);

export const forecasts = pgTable(
  "forecasts",
  {
    id: id(),
    productId: uuid("product_id").references(() => products.id, { onDelete: "cascade" }),
    keywordId: uuid("keyword_id").references(() => keywords.id, { onDelete: "cascade" }),
    countryId: uuid("country_id")
      .notNull()
      .references(() => countries.id, { onDelete: "cascade" }),
    metric: text("metric").notNull(),
    model: text("model").notNull(),
    horizonDays: integer("horizon_days").notNull(),
    points: jsonb("points")
      .$type<{ date: string; value: number; lower: number; upper: number }[]>()
      .notNull(),
    trainingObservations: integer("training_observations").notNull(),
    computedAt: ts("computed_at").notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex("forecasts_target_uq").on(
      t.productId,
      t.keywordId,
      t.countryId,
      t.metric,
      t.model,
      t.computedAt,
    ),
  ],
);
