import { parse } from "csv-parse/sync";
import type { RawData } from "../core/types.js";

export const MAX_DATASET_ROWS = 50_000;

export interface RowError {
  row: number; // 1-based data row (excluding header)
  message: string;
}

export interface ImportInput {
  content: string;
  format: "csv" | "json";
  countryCode: string;
  fileName?: string;
}

export interface ImportResult {
  records: RawData[];
  errors: RowError[];
  totalRows: number;
}

export interface ImportProfile {
  key: string;
  description: string;
  /** Documented columns/fields so the admin UI and docs can show them. */
  columns: { name: string; required: boolean; notes?: string }[];
  parse(input: ImportInput): ImportResult;
}

/** Reads CSV (header row, case-insensitive snake_case) or a JSON array into plain objects. */
export function readRows(input: ImportInput): Record<string, unknown>[] {
  let rows: Record<string, unknown>[];
  if (input.format === "json") {
    const data: unknown = JSON.parse(input.content);
    if (!Array.isArray(data)) throw new Error("JSON dataset must be an array of objects");
    rows = data as Record<string, unknown>[];
  } else {
    // eslint-disable-next-line no-irregular-whitespace -- intentionally strips a UTF-8 BOM
    rows = parse(input.content.replace(/^﻿/, ""), {
      columns: (header: string[]) =>
        header.map((h) =>
          h
            .trim()
            .toLowerCase()
            .replace(/[\s-]+/g, "_"),
        ),
      skip_empty_lines: true,
      trim: true,
      relax_column_count: false,
    }) as Record<string, unknown>[];
  }
  if (rows.length > MAX_DATASET_ROWS)
    throw new Error(`Dataset has ${rows.length} rows; the limit is ${MAX_DATASET_ROWS}`);
  return rows.map((r) =>
    Object.fromEntries(
      Object.entries(r).map(([k, v]) => [
        k
          .trim()
          .toLowerCase()
          .replace(/[\s-]+/g, "_"),
        v,
      ]),
    ),
  );
}

/** Parses "1,234.50" or 1234.5; returns undefined for blanks and NaN for garbage. */
export function toNumber(v: unknown): number | undefined {
  if (v === undefined || v === null || v === "") return undefined;
  if (typeof v === "number") return v;
  const n = Number(String(v).replace(/[,\s]/g, ""));
  return n;
}

/**
 * Period parsing for statistical tables: YYYY, YYYY-MM, YYYY-MM-DD, ISO timestamps, and
 * Bangladesh fiscal years ("2022-23" or "FY2022-23", July-June, mapped to 1 July of the first year).
 */
export function parsePeriod(v: unknown): { date: Date; label: string } | undefined {
  const s = String(v ?? "").trim();
  if (!s) return undefined;
  let m = /^(?:FY\s?)?(\d{4})\s*[-/]\s*(\d{2}|\d{4})$/i.exec(s);
  if (m && Number(m[2]!.slice(-2)) === (Number(m[1]) + 1) % 100)
    return { date: new Date(Date.UTC(Number(m[1]), 6, 1)), label: s };
  m = /^(\d{4})$/.exec(s);
  if (m) return { date: new Date(Date.UTC(Number(m[1]), 0, 1)), label: s };
  m = /^(\d{4})-(\d{2})$/.exec(s);
  if (m && Number(m[2]) >= 1 && Number(m[2]) <= 12)
    return { date: new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, 1)), label: s };
  if (/^\d{4}-\d{2}-\d{2}/.test(s)) {
    const d = new Date(s);
    if (!Number.isNaN(d.getTime())) return { date: d, label: s };
  }
  return undefined;
}

/** Runs a per-row validator, collecting row errors instead of aborting the whole import. */
export function importRows(
  input: ImportInput,
  profile: string,
  mapRow: (row: Record<string, unknown>) => {
    payload: Record<string, unknown>;
    externalId?: string;
    keyword?: string;
  },
): ImportResult {
  const rows = readRows(input);
  const records: RawData[] = [];
  const errors: RowError[] = [];
  const collectedAt = new Date();
  rows.forEach((row, i) => {
    try {
      const { payload, externalId, keyword } = mapRow(row);
      records.push({
        payload: {
          record: payload,
          meta: { origin: "dataset_import", profile, fileName: input.fileName ?? null },
        },
        collectedAt,
        countryCode: input.countryCode,
        ...(externalId ? { externalId } : {}),
        ...(keyword ? { keyword } : {}),
      });
    } catch (err) {
      errors.push({ row: i + 1, message: err instanceof Error ? err.message : String(err) });
    }
  });
  return { records, errors, totalRows: rows.length };
}

export function requireString(row: Record<string, unknown>, field: string): string {
  const v = row[field];
  if (v === undefined || v === null || String(v).trim() === "")
    throw new Error(`"${field}" is required`);
  return String(v).trim();
}

export function requireNumber(row: Record<string, unknown>, field: string): number {
  const n = toNumber(row[field]);
  if (n === undefined || !Number.isFinite(n)) throw new Error(`"${field}" must be a number`);
  return n;
}

export function optionalNumber(row: Record<string, unknown>, field: string): number | undefined {
  const n = toNumber(row[field]);
  if (n !== undefined && !Number.isFinite(n)) throw new Error(`"${field}" must be a number`);
  return n;
}

export function optionalString(row: Record<string, unknown>, field: string): string | undefined {
  const v = row[field];
  return v === undefined || v === null || String(v).trim() === "" ? undefined : String(v).trim();
}

export function requireDate(row: Record<string, unknown>, field: string): string {
  const s = requireString(row, field);
  const d = new Date(s);
  if (Number.isNaN(d.getTime())) throw new Error(`"${field}" must be an ISO date (YYYY-MM-DD)`);
  return d.toISOString();
}
