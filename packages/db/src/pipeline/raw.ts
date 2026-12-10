import { hashPayload, type RawData } from "@gpi/connectors";
import { eq, inArray } from "drizzle-orm";
import type { Database } from "../index.js";
import { countries, rawObservations } from "../schema/index.js";

const CHUNK = 500;

/** Dataset imports wrap rows as { record, meta }; `meta` (file name, profile) must not defeat deduplication. */
function contentOf(payload: unknown): unknown {
  if (payload && typeof payload === "object" && "record" in payload && "meta" in payload)
    return (payload as { record: unknown }).record;
  return payload;
}

export async function countryIdByCode(db: Database, codes: string[]): Promise<Map<string, string>> {
  const unique = [...new Set(codes.map((c) => c.toUpperCase()))];
  if (unique.length === 0) return new Map();
  const rows = await db
    .select({ id: countries.id, code: countries.code })
    .from(countries)
    .where(inArray(countries.code, unique));
  return new Map(rows.map((r) => [r.code, r.id]));
}

export interface StoreRawInput {
  dataSourceId: string;
  collectionJobId?: string | null;
  records: RawData[];
  isDemo?: boolean;
}

/**
 * Persists raw source payloads untouched. Rows are deduplicated by (data source, content hash), so
 * re-importing the same file or re-collecting an unchanged payload adds nothing.
 */
export async function storeRawObservations(
  db: Database,
  input: StoreRawInput,
): Promise<{ insertedIds: string[]; duplicates: number }> {
  const countryIds = await countryIdByCode(
    db,
    input.records.map((r) => r.countryCode),
  );
  const missing = [...new Set(input.records.map((r) => r.countryCode.toUpperCase()))].filter(
    (c) => !countryIds.has(c),
  );
  if (missing.length)
    throw new Error(`Unknown country code(s): ${missing.join(", ")}. Add the country first.`);

  const insertedIds: string[] = [];
  for (let i = 0; i < input.records.length; i += CHUNK) {
    const chunk = input.records.slice(i, i + CHUNK).map((r) => ({
      dataSourceId: input.dataSourceId,
      collectionJobId: input.collectionJobId ?? null,
      countryId: countryIds.get(r.countryCode.toUpperCase())!,
      externalId: r.externalId ?? null,
      keyword: r.keyword ?? null,
      payload: r.payload,
      payloadHash: hashPayload({
        payload: contentOf(r.payload),
        country: r.countryCode.toUpperCase(),
        keyword: r.keyword ?? null,
      }),
      collectedAt: r.collectedAt,
      isDemo: input.isDemo ?? false,
    }));
    const rows = await db
      .insert(rawObservations)
      .values(chunk)
      .onConflictDoNothing({ target: [rawObservations.dataSourceId, rawObservations.payloadHash] })
      .returning({ id: rawObservations.id });
    insertedIds.push(...rows.map((r) => r.id));
  }
  return { insertedIds, duplicates: input.records.length - insertedIds.length };
}

export async function loadRaw(db: Database, ids: string[]) {
  return db
    .select({ raw: rawObservations, countryCode: countries.code })
    .from(rawObservations)
    .innerJoin(countries, eq(countries.id, rawObservations.countryId))
    .where(inArray(rawObservations.id, ids));
}
