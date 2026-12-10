import { boolean, index, jsonb, numeric, pgTable, text, unique, uuid } from "drizzle-orm/pg-core";
import { createdAt, id, updatedAt } from "./_helpers.js";
import { categories, products } from "./catalog.js";
import { costOriginEnum, provenanceEnum } from "./enums.js";
import { countries } from "./geography.js";
import { users } from "./identity.js";
import { dataSources } from "./sources.js";

export const niches = pgTable(
  "niches",
  {
    id: id(),
    countryId: uuid("country_id")
      .notNull()
      .references(() => countries.id, { onDelete: "cascade" }),
    categoryId: uuid("category_id").references(() => categories.id, { onDelete: "set null" }),
    slug: text("slug").notNull(),
    nameEn: text("name_en").notNull(),
    nameBn: text("name_bn"),
    description: text("description"),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [unique("niches_country_slug_uq").on(t.countryId, t.slug)],
);

export const businessOpportunities = pgTable(
  "business_opportunities",
  {
    id: id(),
    countryId: uuid("country_id")
      .notNull()
      .references(() => countries.id, { onDelete: "cascade" }),
    nicheId: uuid("niche_id").references(() => niches.id, { onDelete: "set null" }),
    productId: uuid("product_id").references(() => products.id, { onDelete: "set null" }),
    title: text("title").notNull(),
    summary: text("summary").notNull(),
    provenance: provenanceEnum("provenance").notNull(),
    risks: jsonb("risks").$type<string[]>().notNull().default([]),
    evidence: jsonb("evidence").$type<unknown>().notNull().default([]),
    createdAt: createdAt(),
  },
  (t) => [index("opportunities_country_idx").on(t.countryId, t.createdAt)],
);

export const productCosts = pgTable(
  "product_costs",
  {
    id: id(),
    userId: uuid("user_id").references(() => users.id, { onDelete: "cascade" }), // null = platform estimate
    productId: uuid("product_id")
      .notNull()
      .references(() => products.id, { onDelete: "cascade" }),
    countryId: uuid("country_id")
      .notNull()
      .references(() => countries.id, { onDelete: "cascade" }),
    kind: text("kind").notNull(), // purchase | wholesale | shipping | customs | packaging | marketing | gateway | delivery | returns
    amount: numeric("amount", { precision: 14, scale: 2 }).notNull(),
    currency: text("currency").notNull(),
    origin: costOriginEnum("origin").notNull(), // user-provided vs estimated is always explicit
    note: text("note"),
    createdAt: createdAt(),
  },
  (t) => [index("product_costs_product_idx").on(t.productId, t.userId)],
);

export const profitEstimates = pgTable(
  "profit_estimates",
  {
    id: id(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    productId: uuid("product_id").references(() => products.id, { onDelete: "set null" }),
    currency: text("currency").notNull(),
    inputs: jsonb("inputs").$type<Record<string, unknown>>().notNull(),
    outputs: jsonb("outputs").$type<Record<string, unknown>>().notNull(),
    createdAt: createdAt(),
  },
  (t) => [index("profit_estimates_user_idx").on(t.userId, t.createdAt)],
);

/** A user's watch list. Private to the user. */
export const savedProducts = pgTable(
  "saved_products",
  {
    id: id(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    productId: uuid("product_id")
      .notNull()
      .references(() => products.id, { onDelete: "cascade" }),
    note: text("note"),
    createdAt: createdAt(),
  },
  (t) => [
    unique("saved_products_user_product_uq").on(t.userId, t.productId),
    index("saved_products_user_idx").on(t.userId, t.createdAt),
  ],
);

export const supplierProfiles = pgTable("supplier_profiles", {
  id: id(),
  dataSourceId: uuid("data_source_id").references(() => dataSources.id, { onDelete: "set null" }),
  name: text("name").notNull(),
  countryCode: text("country_code"),
  contact: jsonb("contact").$type<Record<string, unknown>>().notNull().default({}),
  verified: boolean("verified").notNull().default(false),
  notes: text("notes"),
  createdAt: createdAt(),
});
