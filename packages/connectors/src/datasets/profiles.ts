import {
  importRows,
  optionalNumber,
  optionalString,
  parsePeriod,
  readRows,
  requireDate,
  requireNumber,
  requireString,
  toNumber,
  type ImportProfile,
  type ImportInput,
  type ImportResult,
} from "./common.js";
import { parse } from "csv-parse/sync";
import type { RawData } from "../core/types.js";
import type { RowError } from "./common.js";

const KNOWN_DATE = /^\d{4}-\d{2}(-\d{2})?$|^\d{4}-\d{2}-\d{2}T/;

/**
 * Google Trends "Interest over time" CSV exports downloaded by the user from trends.google.com.
 * Google does not document the file layout, so the parser is deliberately tolerant: it finds the
 * first data row whose first cell is a date, treats the row above as the header, and reads each
 * remaining column as one search term ("term: (Region)"). Values are RELATIVE interest (0-100).
 */
function parseTrendsExport(input: ImportInput): ImportResult {
  if (input.format === "json") return trendsJson(input);
  // eslint-disable-next-line no-irregular-whitespace -- intentionally strips a UTF-8 BOM
  const rows = parse(input.content.replace(/^﻿/, ""), {
    relax_column_count: true,
    skip_empty_lines: true,
    trim: true,
  }) as string[][];
  const firstData = rows.findIndex((r, i) => i > 0 && r.length >= 2 && KNOWN_DATE.test(r[0] ?? ""));
  if (firstData < 1)
    throw new Error(
      "Could not find a header row followed by date rows in this Google Trends export",
    );
  const header = rows[firstData - 1]!;
  const terms = header.slice(1).map((h) => h.replace(/:\s*\(.*\)\s*$/, "").trim());
  if (terms.some((t) => !t)) throw new Error("Header row has an empty search-term column");

  const records: RawData[] = [];
  const errors: RowError[] = [];
  const collectedAt = new Date();
  let n = 0;
  for (const row of rows.slice(firstData)) {
    n++;
    const date = parsePeriod(row[0]);
    if (!date) {
      errors.push({ row: n, message: `unrecognised date "${row[0]}"` });
      continue;
    }
    terms.forEach((term, c) => {
      const cell = (row[c + 1] ?? "").trim();
      if (cell === "") return; // no data point: never invent one
      const belowOne = cell === "<1";
      const value = belowOne ? 0 : toNumber(cell);
      if (value === undefined || !Number.isFinite(value) || value < 0 || value > 100) {
        errors.push({ row: n, message: `invalid interest value "${cell}" for "${term}"` });
        return;
      }
      records.push({
        payload: {
          record: { keyword: term, date: date.date.toISOString(), value, belowOne },
          meta: {
            origin: "dataset_import",
            profile: "google_trends_export",
            fileName: input.fileName ?? null,
          },
        },
        collectedAt,
        countryCode: input.countryCode,
        keyword: term,
        externalId: `${term}|${date.date.toISOString()}`,
      });
    });
  }
  return { records, errors, totalRows: rows.length - firstData };
}

function trendsJson(input: ImportInput): ImportResult {
  return importRows(input, "google_trends_export", (r) => {
    const keyword = requireString(r, "keyword");
    const value = requireNumber(r, "value");
    if (value < 0 || value > 100) throw new Error('"value" must be between 0 and 100');
    const date = requireDate(r, "date");
    return {
      payload: { keyword, date, value, belowOne: false },
      keyword,
      externalId: `${keyword}|${date}`,
    };
  });
}

export const PROFILES: Record<string, ImportProfile> = {
  google_trends_export: {
    key: "google_trends_export",
    description:
      "CSV exported from trends.google.com (Interest over time) or JSON [{keyword,date,value}]. Values are relative 0-100 interest, not search volume.",
    columns: [
      { name: "date", required: true, notes: "first column of the export" },
      { name: "<term>: (<region>)", required: true, notes: "one column per search term" },
    ],
    parse: parseTrendsExport,
  },

  daraz_listings: {
    key: "daraz_listings",
    description:
      "Marketplace listing snapshots you collected or were licensed to use (e.g. a CSV export from your own seller account). Listings are not sales.",
    columns: [
      { name: "listing_id", required: true },
      { name: "title", required: true },
      { name: "price", required: true, notes: "BDT unless currency given" },
      { name: "observed_at", required: true, notes: "ISO date of the observation" },
      { name: "currency", required: false },
      { name: "seller_id", required: false },
      { name: "seller_name", required: false },
      { name: "category", required: false },
      { name: "url", required: false },
      { name: "rating", required: false },
      { name: "review_count", required: false },
    ],
    parse: (input) =>
      importRows(input, "daraz_listings", (r) => {
        const price = requireNumber(r, "price");
        if (price < 0) throw new Error('"price" cannot be negative');
        const listingId = requireString(r, "listing_id");
        const observedAt = requireDate(r, "observed_at");
        const rating = optionalNumber(r, "rating");
        if (rating !== undefined && (rating < 0 || rating > 5))
          throw new Error('"rating" must be between 0 and 5');
        return {
          externalId: `${listingId}|${observedAt}`,
          payload: {
            listingId,
            title: requireString(r, "title"),
            price,
            currency: (optionalString(r, "currency") ?? "BDT").toUpperCase(),
            observedAt,
            sellerId: optionalString(r, "seller_id"),
            sellerName: optionalString(r, "seller_name"),
            category: optionalString(r, "category"),
            url: optionalString(r, "url"),
            rating,
            reviewCount: optionalNumber(r, "review_count"),
          },
        };
      }),
  },

  bbs_statistics: {
    key: "bbs_statistics",
    description:
      "Indicator tables from Bangladesh Bureau of Statistics publications (household spending, ICT/e-commerce, consumer statistics), transcribed to CSV/JSON.",
    columns: [
      { name: "indicator", required: true, notes: "e.g. household_monthly_expenditure_food" },
      { name: "period", required: true, notes: "YYYY, YYYY-MM, YYYY-MM-DD or fiscal year 2022-23" },
      { name: "value", required: true },
      { name: "unit", required: false },
      { name: "region", required: false },
      { name: "table", required: false, notes: "publication/table reference for attribution" },
    ],
    parse: (input) =>
      importRows(input, "bbs_statistics", (r) => {
        const period = parsePeriod(r.period);
        if (!period)
          throw new Error(
            '"period" must be YYYY, YYYY-MM, YYYY-MM-DD or a fiscal year like 2022-23',
          );
        const indicator = requireString(r, "indicator");
        const region = optionalString(r, "region");
        return {
          externalId: `${indicator}|${region ?? ""}|${period.label}`,
          payload: {
            indicator,
            periodStart: period.date.toISOString(),
            periodLabel: period.label,
            value: requireNumber(r, "value"),
            unit: optionalString(r, "unit"),
            region,
            table: optionalString(r, "table"),
          },
        };
      }),
  },

  nbr_imports: {
    key: "nbr_imports",
    description:
      "Import statistics by HS code (National Board of Revenue / customs publications you are permitted to use), transcribed to CSV/JSON.",
    columns: [
      { name: "hs_code", required: true, notes: "2-10 digits, dots allowed" },
      { name: "period", required: true },
      { name: "quantity", required: false, notes: "quantity or value must be present" },
      { name: "quantity_unit", required: false },
      { name: "value", required: false },
      { name: "currency", required: false, notes: "default BDT" },
      { name: "origin_country", required: false },
      { name: "description", required: false },
    ],
    parse: (input) =>
      importRows(input, "nbr_imports", (r) => {
        const hs = requireString(r, "hs_code").replace(/\./g, "");
        if (!/^\d{2,10}$/.test(hs)) throw new Error('"hs_code" must be 2-10 digits');
        const period = parsePeriod(r.period);
        if (!period)
          throw new Error(
            '"period" must be YYYY, YYYY-MM, YYYY-MM-DD or a fiscal year like 2022-23',
          );
        const quantity = optionalNumber(r, "quantity");
        const value = optionalNumber(r, "value");
        if (quantity === undefined && value === undefined)
          throw new Error('either "quantity" or "value" is required');
        if ((quantity ?? 0) < 0 || (value ?? 0) < 0)
          throw new Error("quantity and value cannot be negative");
        const origin = optionalString(r, "origin_country")?.toUpperCase();
        return {
          externalId: `${hs}|${origin ?? ""}|${period.label}`,
          payload: {
            hsCode: hs,
            periodStart: period.date.toISOString(),
            periodLabel: period.label,
            quantity,
            quantityUnit: optionalString(r, "quantity_unit"),
            value,
            currency: (optionalString(r, "currency") ?? "BDT").toUpperCase(),
            originCountry: origin,
            description: optionalString(r, "description"),
          },
        };
      }),
  },

  licensed_metrics: {
    key: "licensed_metrics",
    description: "Generic metric observations from a licensed data provider, in normalized form.",
    columns: [
      { name: "metric", required: true, notes: "lowercase snake_case" },
      { name: "value", required: true },
      { name: "observed_at", required: true },
      { name: "unit", required: false },
      { name: "keyword", required: false },
      { name: "methodology", required: false, notes: "provider's definition of the metric" },
      { name: "dimensions", required: false, notes: "JSON object (string in CSV)" },
    ],
    parse: (input) =>
      importRows(input, "licensed_metrics", (r) => {
        const metric = requireString(r, "metric");
        if (!/^[a-z][a-z0-9_:.]{1,60}$/.test(metric))
          throw new Error('"metric" must be lowercase snake_case');
        let dimensions: unknown = r.dimensions;
        if (typeof dimensions === "string" && dimensions.trim()) {
          try {
            dimensions = JSON.parse(dimensions);
          } catch {
            throw new Error('"dimensions" must be valid JSON');
          }
        }
        const keyword = optionalString(r, "keyword");
        const observedAt = requireDate(r, "observed_at");
        return {
          keyword,
          externalId: `${metric}|${keyword ?? ""}|${observedAt}`,
          payload: {
            metric,
            value: requireNumber(r, "value"),
            observedAt,
            unit: optionalString(r, "unit"),
            methodology: optionalString(r, "methodology"),
            dimensions:
              typeof dimensions === "object" && dimensions !== null ? dimensions : undefined,
          },
        };
      }),
  },
};

export function getProfile(key: string): ImportProfile | undefined {
  return PROFILES[key];
}

export { readRows };
