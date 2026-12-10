import {
  type AnyPgColumn,
  boolean,
  index,
  integer,
  jsonb,
  pgTable,
  primaryKey,
  text,
  unique,
  uuid,
} from "drizzle-orm/pg-core";
import { createdAt, id, updatedAt } from "./_helpers.js";
import { countries } from "./geography.js";

export const categories = pgTable(
  "categories",
  {
    id: id(),
    parentId: uuid("parent_id").references((): AnyPgColumn => categories.id, {
      onDelete: "restrict",
    }),
    slug: text("slug").notNull().unique(),
    nameEn: text("name_en").notNull(),
    nameBn: text("name_bn"),
    hsCodes: text("hs_codes").array(), // customs tariff codes for import analysis (Phase 3)
    sortOrder: integer("sort_order").notNull().default(0),
    isActive: boolean("is_active").notNull().default(true),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [index("categories_parent_idx").on(t.parentId)],
);

export const products = pgTable(
  "products",
  {
    id: id(),
    categoryId: uuid("category_id").references(() => categories.id, { onDelete: "set null" }),
    canonicalName: text("canonical_name").notNull(),
    nameBn: text("name_bn"),
    brand: text("brand"),
    description: text("description"),
    attributes: jsonb("attributes").$type<Record<string, unknown>>().notNull().default({}),
    isActive: boolean("is_active").notNull().default(true),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    index("products_category_idx").on(t.categoryId),
    unique("products_name_category_uq").on(t.canonicalName, t.categoryId),
  ],
);

export const productVariants = pgTable(
  "product_variants",
  {
    id: id(),
    productId: uuid("product_id")
      .notNull()
      .references(() => products.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    attributes: jsonb("attributes").$type<Record<string, unknown>>().notNull().default({}),
    createdAt: createdAt(),
  },
  (t) => [index("product_variants_product_idx").on(t.productId)],
);

export const keywords = pgTable(
  "keywords",
  {
    id: id(),
    text: text("text").notNull(),
    language: text("language").notNull(), // 'en' | 'bn'
    countryId: uuid("country_id").references(() => countries.id, { onDelete: "cascade" }),
    createdAt: createdAt(),
  },
  (t) => [
    unique("keywords_text_lang_country_uq").on(t.text, t.language, t.countryId).nullsNotDistinct(),
  ],
);

export const productKeywords = pgTable(
  "product_keywords",
  {
    productId: uuid("product_id")
      .notNull()
      .references(() => products.id, { onDelete: "cascade" }),
    keywordId: uuid("keyword_id")
      .notNull()
      .references(() => keywords.id, { onDelete: "cascade" }),
    origin: text("origin").notNull().default("manual"), // manual | matched | imported
    createdAt: createdAt(),
  },
  (t) => [
    primaryKey({ columns: [t.productId, t.keywordId] }),
    index("product_keywords_keyword_idx").on(t.keywordId),
  ],
);
