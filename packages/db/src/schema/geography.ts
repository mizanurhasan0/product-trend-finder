import { boolean, char, index, numeric, pgTable, text, unique, uuid } from "drizzle-orm/pg-core";
import { createdAt, id, updatedAt } from "./_helpers.js";

export const countries = pgTable("countries", {
  id: id(),
  code: char("code", { length: 2 }).notNull().unique(),
  name: text("name").notNull(),
  currencyCode: char("currency_code", { length: 3 }).notNull(),
  currencySymbol: text("currency_symbol").notNull(),
  defaultLocale: text("default_locale").notNull().default("en"),
  timezone: text("timezone").notNull(),
  enabled: boolean("enabled").notNull().default(false),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
});

export const regions = pgTable(
  "regions",
  {
    id: id(),
    countryId: uuid("country_id")
      .notNull()
      .references(() => countries.id, { onDelete: "cascade" }),
    code: text("code").notNull(),
    name: text("name").notNull(),
    nameBn: text("name_bn"),
    createdAt: createdAt(),
  },
  (t) => [unique("regions_country_code_uq").on(t.countryId, t.code)],
);

export const cities = pgTable(
  "cities",
  {
    id: id(),
    countryId: uuid("country_id")
      .notNull()
      .references(() => countries.id, { onDelete: "cascade" }),
    regionId: uuid("region_id").references(() => regions.id, { onDelete: "set null" }),
    name: text("name").notNull(),
    nameBn: text("name_bn"),
    latitude: numeric("latitude", { precision: 9, scale: 6 }),
    longitude: numeric("longitude", { precision: 9, scale: 6 }),
    createdAt: createdAt(),
  },
  (t) => [
    index("cities_country_idx").on(t.countryId),
    unique("cities_region_name_uq").on(t.regionId, t.name),
  ],
);
