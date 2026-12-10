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
  vector,
} from "drizzle-orm/pg-core";
import { createdAt, id, ts, updatedAt } from "./_helpers.js";
import { provenanceEnum } from "./enums.js";
import { countries } from "./geography.js";
import { users } from "./identity.js";
import { products } from "./catalog.js";
import { dataSources, normalizedObservations } from "./sources.js";

/** Reports are owned by one user; every query must filter by user_id (multi-tenant isolation). */
export const aiReports = pgTable(
  "ai_reports",
  {
    id: id(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    countryId: uuid("country_id")
      .notNull()
      .references(() => countries.id, { onDelete: "restrict" }),
    kind: text("kind").notNull(), // product | market (niche/advisor reports: later phases)
    productId: uuid("product_id").references(() => products.id, { onDelete: "set null" }),
    language: text("language").notNull().default("en"),
    title: text("title").notNull(),
    status: text("status").notNull().default("pending"), // pending | running | completed | failed
    error: text("error"),
    model: text("model"),
    completedAt: ts("completed_at"),
    periodStart: ts("period_start"),
    periodEnd: ts("period_end"),
    content: jsonb("content").$type<unknown>(), // validated against a Zod schema before storage
    methodology: text("methodology"),
    limitations: jsonb("limitations").$type<string[]>().notNull().default([]),
    shareToken: text("share_token").unique(), // private shareable link
    isShared: boolean("is_shared").notNull().default(false),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [index("ai_reports_user_idx").on(t.userId, t.createdAt)],
);

export const aiRecommendations = pgTable(
  "ai_recommendations",
  {
    id: id(),
    reportId: uuid("report_id")
      .notNull()
      .references(() => aiReports.id, { onDelete: "cascade" }),
    kind: text("kind").notNull(), // opportunity | risk | action
    body: text("body").notNull(),
    provenance: provenanceEnum("provenance").notNull().default("ai_generated"),
    confidence: numeric("confidence", { precision: 5, scale: 2 }),
    /** low | medium | high as judged against the cited evidence (AI-generated label). */
    confidenceLevel: text("confidence_level"),
    createdAt: createdAt(),
  },
  (t) => [index("ai_recommendations_report_idx").on(t.reportId)],
);

export const aiConversations = pgTable(
  "ai_conversations",
  {
    id: id(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    countryId: uuid("country_id").references(() => countries.id, { onDelete: "set null" }),
    title: text("title").notNull(),
    messages: jsonb("messages").$type<unknown[]>().notNull().default([]),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [index("ai_conversations_user_idx").on(t.userId, t.updatedAt)],
);

/**
 * Embedding dimension is fixed at 1024 (Voyage voyage-4 family default). A model with another dimension needs a
 * new column/table. One row per (owner, model); `content_hash` lets the worker skip unchanged content.
 */
export const embeddings = pgTable(
  "embeddings",
  {
    id: id(),
    ownerType: text("owner_type").notNull(), // product | keyword | document | report
    ownerId: uuid("owner_id").notNull(),
    model: text("model").notNull(),
    content: text("content").notNull(),
    embedding: vector("embedding", { dimensions: 1024 }).notNull(),
    contentHash: text("content_hash").notNull(),
    createdAt: createdAt(),
  },
  (t) => [
    uniqueIndex("embeddings_owner_model_uq").on(t.ownerType, t.ownerId, t.model),
    index("embeddings_hnsw_idx").using("hnsw", t.embedding.op("vector_cosine_ops")),
  ],
);

export const sourceReferences = pgTable(
  "source_references",
  {
    id: id(),
    reportId: uuid("report_id").references(() => aiReports.id, { onDelete: "cascade" }),
    recommendationId: uuid("recommendation_id").references(() => aiRecommendations.id, {
      onDelete: "cascade",
    }),
    dataSourceId: uuid("data_source_id").references(() => dataSources.id, { onDelete: "set null" }),
    observationId: uuid("observation_id").references(() => normalizedObservations.id, {
      onDelete: "set null",
    }),
    title: text("title").notNull(),
    url: text("url"),
    excerpt: text("excerpt"),
    observedAt: ts("observed_at"),
    sortOrder: integer("sort_order").notNull().default(0),
  },
  (t) => [index("source_references_report_idx").on(t.reportId)],
);
