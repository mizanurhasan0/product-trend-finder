import {
  createNormalizer,
  type NormalizedData,
  type QuotaTracker,
  type RawData,
} from "@gpi/connectors";
import { and, eq, inArray } from "drizzle-orm";
import type { Database } from "../index.js";
import {
  keywords,
  marketplaceListings,
  normalizedObservations,
  priceObservations,
  productKeywords,
  sellerProfiles,
  categories,
  dataSources,
} from "../schema/index.js";
import { countryIdByCode, loadRaw } from "./raw.js";

const BENGALI = /[ঀ-৿]/;
/** One spelling per keyword: trimmed, single-spaced, English lower-cased (Bengali has no case). */
export const canonicalKeyword = (text: string): string => {
  const t = text.trim().replace(/\s+/g, " ");
  return BENGALI.test(t) ? t : t.toLowerCase();
};
export const keywordLanguage = (text: string): "bn" | "en" => (BENGALI.test(text) ? "bn" : "en");

export interface NormalizeResult {
  rawProcessed: number;
  observationsWritten: number;
  listingsUpserted: number;
  failures: { rawObservationId: string; error: string }[];
}

/**
 * Turns raw observations into normalized ones. Idempotent: the unique constraint on
 * (raw observation, metric, external id) makes re-runs safe. One bad raw row never blocks the rest.
 */
export async function normalizeRawObservations(
  db: Database,
  args: { sourceKey: string; rawObservationIds: string[]; quota: QuotaTracker },
): Promise<NormalizeResult> {
  const result: NormalizeResult = {
    rawProcessed: 0,
    observationsWritten: 0,
    listingsUpserted: 0,
    failures: [],
  };
  if (args.rawObservationIds.length === 0) return result;

  const [source] = await db
    .select({ id: dataSources.id })
    .from(dataSources)
    .where(eq(dataSources.key, args.sourceKey));
  if (!source) throw new Error(`Unknown data source "${args.sourceKey}"`);
  const connector = createNormalizer(args.sourceKey, args.quota);
  const rows = await loadRaw(db, args.rawObservationIds);
  const countryIds = await countryIdByCode(
    db,
    rows.map((r) => r.countryCode),
  );
  const keywordCache = new Map<string, string>();
  const productByKeyword = new Map<string, string | null>();

  async function keywordId(rawText: string, countryId: string): Promise<string> {
    const text = canonicalKeyword(rawText);
    const lang = keywordLanguage(text);
    const cacheKey = `${countryId}|${lang}|${text}`;
    const hit = keywordCache.get(cacheKey);
    if (hit) return hit;
    await db.insert(keywords).values({ text, language: lang, countryId }).onConflictDoNothing();
    const [row] = await db
      .select({ id: keywords.id })
      .from(keywords)
      .where(
        and(
          eq(keywords.text, text),
          eq(keywords.language, lang),
          eq(keywords.countryId, countryId),
        ),
      );
    keywordCache.set(cacheKey, row!.id);
    return row!.id;
  }

  /** A keyword maps to a product only when exactly one product claims it; ambiguity stays unlinked. */
  async function productFor(kwId: string): Promise<string | null> {
    if (productByKeyword.has(kwId)) return productByKeyword.get(kwId)!;
    const links = await db
      .select({ productId: productKeywords.productId })
      .from(productKeywords)
      .where(eq(productKeywords.keywordId, kwId));
    const id = links.length === 1 ? links[0]!.productId : null;
    productByKeyword.set(kwId, id);
    return id;
  }

  for (const { raw, countryCode } of rows) {
    try {
      const rd: RawData = {
        ...(raw.externalId ? { externalId: raw.externalId } : {}),
        ...(raw.keyword ? { keyword: raw.keyword } : {}),
        payload: raw.payload,
        collectedAt: raw.collectedAt,
        countryCode,
      };
      const normalized: NormalizedData[] = await connector.normalize([rd]);
      const countryId = countryIds.get(countryCode)!;
      for (const n of normalized) {
        const kwId = n.keyword ? await keywordId(n.keyword, countryId) : null;
        const productId = kwId ? await productFor(kwId) : null;
        const inserted = await db
          .insert(normalizedObservations)
          .values({
            rawObservationId: raw.id,
            dataSourceId: raw.dataSourceId,
            countryId,
            productId,
            keywordId: kwId,
            metric: n.metric,
            value: String(n.value),
            unit: n.unit ?? null,
            observedAt: n.observedAt,
            provenance: n.provenance,
            methodology: n.methodology,
            externalId: n.externalId ?? null,
            dimensions: n.dimensions ?? {},
            attribution: n.attribution,
            isDemo: raw.isDemo,
          })
          .onConflictDoNothing()
          .returning({ id: normalizedObservations.id });
        result.observationsWritten += inserted.length;
        if (n.listing) {
          await upsertListing(db, raw.dataSourceId, raw.id, n);
          result.listingsUpserted++;
        }
      }
      result.rawProcessed++;
    } catch (err) {
      result.failures.push({
        rawObservationId: raw.id,
        error: err instanceof Error ? err.message : String(err),
      });
    }
  }
  return result;
}

async function upsertListing(
  db: Database,
  dataSourceId: string,
  rawId: string,
  n: NormalizedData,
): Promise<void> {
  const l = n.listing!;
  let sellerId: string | null = null;
  if (l.seller) {
    const [s] = await db
      .insert(sellerProfiles)
      .values({ dataSourceId, externalId: l.seller.externalId, name: l.seller.name })
      .onConflictDoUpdate({
        target: [sellerProfiles.dataSourceId, sellerProfiles.externalId],
        set: { name: l.seller.name, lastSeenAt: n.observedAt },
      })
      .returning({ id: sellerProfiles.id });
    sellerId = s!.id;
  }
  let categoryId: string | null = null;
  if (l.categoryName) {
    // Best-effort exact match against the managed taxonomy (en or bn name); unmatched stays in metadata.
    const [c] = await db
      .select({ id: categories.id })
      .from(categories)
      .where(inArray(categories.nameEn, [l.categoryName]));
    categoryId = c?.id ?? null;
  }
  const [listing] = await db
    .insert(marketplaceListings)
    .values({
      dataSourceId,
      sellerId,
      categoryId,
      externalId: l.externalId,
      title: l.title,
      url: l.url ?? null,
      ratingAvg: l.ratingAvg !== undefined ? String(l.ratingAvg) : null,
      reviewCount: l.reviewCount ?? null,
      metadata: l.categoryName && !categoryId ? { sourceCategory: l.categoryName } : {},
      firstSeenAt: n.observedAt,
      lastSeenAt: n.observedAt,
    })
    .onConflictDoUpdate({
      target: [marketplaceListings.dataSourceId, marketplaceListings.externalId],
      set: {
        title: l.title,
        ratingAvg: l.ratingAvg !== undefined ? String(l.ratingAvg) : null,
        reviewCount: l.reviewCount ?? null,
        lastSeenAt: n.observedAt,
      },
    })
    .returning({ id: marketplaceListings.id });
  await db
    .insert(priceObservations)
    .values({
      listingId: listing!.id,
      rawObservationId: rawId,
      price: String(l.price),
      currency: l.currency,
      observedAt: n.observedAt,
    })
    .onConflictDoNothing();
}
