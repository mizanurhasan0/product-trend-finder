import {
  boolean,
  index,
  integer,
  jsonb,
  numeric,
  pgTable,
  text,
  unique,
  uuid,
} from "drizzle-orm/pg-core";
import { createdAt, id, ts, updatedAt } from "./_helpers.js";
import { products, keywords } from "./catalog.js";
import { jobStatusEnum, provenanceEnum, sourceStatusEnum } from "./enums.js";
import { countries } from "./geography.js";
import { users } from "./identity.js";

export const dataSources = pgTable("data_sources", {
  id: id(),
  key: text("key").notNull().unique(), // google_trends, youtube, daraz, meta, bbs, nbr, ...
  name: text("name").notNull(),
  kind: text("kind").notNull(), // api | dataset_import | licensed | public_web
  status: sourceStatusEnum("status").notNull().default("disabled"),
  config: jsonb("config").$type<Record<string, unknown>>().notNull().default({}), // non-secret settings only
  rateLimitPerMinute: integer("rate_limit_per_minute"),
  dailyQuota: integer("daily_quota"),
  docsUrl: text("docs_url"),
  lastHealthCheckAt: ts("last_health_check_at"),
  lastHealthOk: boolean("last_health_ok"),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
});

/** Secrets are encrypted at the application layer before storage and never returned by the API. */
export const sourceCredentials = pgTable(
  "source_credentials",
  {
    id: id(),
    dataSourceId: uuid("data_source_id")
      .notNull()
      .references(() => dataSources.id, { onDelete: "cascade" }),
    label: text("label").notNull(),
    encryptedPayload: text("encrypted_payload").notNull(),
    keyVersion: integer("key_version").notNull().default(1),
    createdBy: uuid("created_by").references(() => users.id, { onDelete: "set null" }),
    createdAt: createdAt(),
    rotatedAt: ts("rotated_at"),
  },
  (t) => [unique("source_credentials_label_uq").on(t.dataSourceId, t.label)],
);

export const collectionJobs = pgTable(
  "collection_jobs",
  {
    id: id(),
    dataSourceId: uuid("data_source_id")
      .notNull()
      .references(() => dataSources.id, { onDelete: "cascade" }),
    countryId: uuid("country_id").references(() => countries.id, { onDelete: "set null" }),
    queue: text("queue").notNull(),
    bullJobId: text("bull_job_id"),
    status: jobStatusEnum("status").notNull().default("queued"),
    params: jsonb("params").$type<Record<string, unknown>>().notNull().default({}),
    itemsCollected: integer("items_collected").notNull().default(0),
    error: text("error"),
    requestedBy: uuid("requested_by").references(() => users.id, { onDelete: "set null" }),
    startedAt: ts("started_at"),
    finishedAt: ts("finished_at"),
    createdAt: createdAt(),
  },
  (t) => [
    index("collection_jobs_source_status_idx").on(t.dataSourceId, t.status, t.createdAt),
    index("collection_jobs_created_idx").on(t.createdAt), // admin job list and 24 h counts
  ],
);

/** Immutable source payloads, kept separate from normalized data. Deduplicated by payload hash. */
export const rawObservations = pgTable(
  "raw_observations",
  {
    id: id(),
    dataSourceId: uuid("data_source_id")
      .notNull()
      .references(() => dataSources.id, { onDelete: "cascade" }),
    collectionJobId: uuid("collection_job_id").references(() => collectionJobs.id, {
      onDelete: "set null",
    }),
    countryId: uuid("country_id").references(() => countries.id, { onDelete: "set null" }),
    externalId: text("external_id"),
    keyword: text("keyword"),
    payload: jsonb("payload").$type<unknown>().notNull(),
    payloadHash: text("payload_hash").notNull(),
    collectedAt: ts("collected_at").notNull().defaultNow(),
    isDemo: boolean("is_demo").notNull().default(false), // true marks synthetic development data
  },
  (t) => [
    unique("raw_observations_dedupe_uq").on(t.dataSourceId, t.payloadHash),
    index("raw_observations_source_collected_idx").on(t.dataSourceId, t.collectedAt),
  ],
);

export const normalizedObservations = pgTable(
  "normalized_observations",
  {
    id: id(),
    rawObservationId: uuid("raw_observation_id").references(() => rawObservations.id, {
      onDelete: "set null",
    }),
    dataSourceId: uuid("data_source_id")
      .notNull()
      .references(() => dataSources.id, { onDelete: "cascade" }),
    countryId: uuid("country_id")
      .notNull()
      .references(() => countries.id, { onDelete: "cascade" }),
    productId: uuid("product_id").references(() => products.id, { onDelete: "set null" }),
    keywordId: uuid("keyword_id").references(() => keywords.id, { onDelete: "set null" }),
    metric: text("metric").notNull(), // e.g. search_interest_index, listing_price, video_views
    value: numeric("value", { precision: 20, scale: 6 }).notNull(),
    unit: text("unit"),
    observedAt: ts("observed_at").notNull(),
    provenance: provenanceEnum("provenance").notNull().default("verified"),
    methodology: text("methodology").notNull(),
    externalId: text("external_id"),
    dimensions: jsonb("dimensions").$type<Record<string, unknown>>().notNull().default({}),
    attribution: jsonb("attribution").$type<{ source: string; url?: string }>(),
    isDemo: boolean("is_demo").notNull().default(false),
    createdAt: createdAt(),
  },
  (t) => [
    // Re-running normalization over the same raw rows must not duplicate observations.
    unique("normalized_raw_metric_ext_uq")
      .on(t.rawObservationId, t.metric, t.externalId)
      .nullsNotDistinct(),
    index("normalized_metric_observed_idx").on(t.metric, t.observedAt),
    index("normalized_product_metric_idx").on(t.productId, t.metric, t.observedAt),
    index("normalized_keyword_metric_idx").on(t.keywordId, t.metric, t.observedAt),
  ],
);
