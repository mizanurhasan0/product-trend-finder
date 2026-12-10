import { index, integer, jsonb, numeric, pgTable, text, unique, uuid } from "drizzle-orm/pg-core";
import { createdAt, id, ts } from "./_helpers.js";
import { categories, products } from "./catalog.js";
import { dataSources, rawObservations } from "./sources.js";

export const sellerProfiles = pgTable(
  "seller_profiles",
  {
    id: id(),
    dataSourceId: uuid("data_source_id")
      .notNull()
      .references(() => dataSources.id, { onDelete: "cascade" }),
    externalId: text("external_id").notNull(),
    name: text("name").notNull(),
    url: text("url"),
    ratingAvg: numeric("rating_avg", { precision: 3, scale: 2 }),
    ratingCount: integer("rating_count"),
    metadata: jsonb("metadata").$type<Record<string, unknown>>().notNull().default({}),
    firstSeenAt: ts("first_seen_at").notNull().defaultNow(),
    lastSeenAt: ts("last_seen_at").notNull().defaultNow(),
  },
  (t) => [unique("seller_profiles_source_ext_uq").on(t.dataSourceId, t.externalId)],
);

/** Listing counts are NOT sales volume; this table records what is listed, never what sold. */
export const marketplaceListings = pgTable(
  "marketplace_listings",
  {
    id: id(),
    dataSourceId: uuid("data_source_id")
      .notNull()
      .references(() => dataSources.id, { onDelete: "cascade" }),
    sellerId: uuid("seller_id").references(() => sellerProfiles.id, { onDelete: "set null" }),
    productId: uuid("product_id").references(() => products.id, { onDelete: "set null" }),
    categoryId: uuid("category_id").references(() => categories.id, { onDelete: "set null" }),
    externalId: text("external_id").notNull(),
    title: text("title").notNull(),
    url: text("url"),
    ratingAvg: numeric("rating_avg", { precision: 3, scale: 2 }),
    reviewCount: integer("review_count"),
    metadata: jsonb("metadata").$type<Record<string, unknown>>().notNull().default({}),
    firstSeenAt: ts("first_seen_at").notNull().defaultNow(),
    lastSeenAt: ts("last_seen_at").notNull().defaultNow(),
  },
  (t) => [
    unique("listings_source_ext_uq").on(t.dataSourceId, t.externalId),
    index("listings_product_idx").on(t.productId),
  ],
);

export const priceObservations = pgTable(
  "price_observations",
  {
    id: id(),
    listingId: uuid("listing_id")
      .notNull()
      .references(() => marketplaceListings.id, { onDelete: "cascade" }),
    rawObservationId: uuid("raw_observation_id").references(() => rawObservations.id, {
      onDelete: "set null",
    }),
    price: numeric("price", { precision: 14, scale: 2 }).notNull(),
    currency: text("currency").notNull(),
    observedAt: ts("observed_at").notNull(),
    createdAt: createdAt(),
  },
  (t) => [
    unique("price_observations_listing_time_uq").on(t.listingId, t.observedAt),
    index("price_observations_listing_idx").on(t.listingId, t.observedAt),
  ],
);
