import { and, eq, inArray, isNull, sql } from "drizzle-orm";
import type { Database } from "../index.js";
import { keywords, marketplaceListings, productKeywords, products } from "../schema/index.js";
import { canonicalKeyword, keywordLanguage } from "./normalize.js";

export interface KeywordInput {
  text: string;
  language?: "en" | "bn";
}

/** Replaces nothing: adds keywords (deduplicated, case-insensitive for English) and links them to a product. */
export async function linkProductKeywords(
  db: Database,
  input: { productId: string; countryId: string | null; keywords: KeywordInput[]; origin?: string },
): Promise<{ keywordIds: string[] }> {
  const ids: string[] = [];
  for (const k of input.keywords) {
    const norm = canonicalKeyword(k.text);
    if (!norm) continue;
    const language = k.language ?? keywordLanguage(norm);
    await db
      .insert(keywords)
      .values({ text: norm, language, countryId: input.countryId })
      .onConflictDoNothing();
    const [row] = await db
      .select({ id: keywords.id })
      .from(keywords)
      .where(
        and(
          eq(keywords.text, norm),
          eq(keywords.language, language),
          input.countryId ? eq(keywords.countryId, input.countryId) : isNull(keywords.countryId),
        ),
      );
    ids.push(row!.id);
    await db
      .insert(productKeywords)
      .values({ productId: input.productId, keywordId: row!.id, origin: input.origin ?? "manual" })
      .onConflictDoNothing();
  }
  return { keywordIds: [...new Set(ids)] };
}

/**
 * Attaches already-collected observations to a product when (and only when) their keyword belongs to exactly one
 * product. A keyword shared by several products stays unlinked: the platform never guesses.
 */
export async function backfillObservationProducts(db: Database): Promise<number> {
  const res = await db.execute(sql`
    UPDATE normalized_observations n SET product_id = m.product_id
    FROM (
      SELECT keyword_id, min(product_id::text)::uuid AS product_id
      FROM product_keywords GROUP BY keyword_id HAVING count(*) = 1
    ) m
    WHERE n.keyword_id = m.keyword_id AND n.product_id IS NULL`);
  return res.rowCount ?? 0;
}

function containsPhrase(title: string, phrase: string): boolean {
  const t = title.toLowerCase();
  const p = phrase.toLowerCase();
  if (/^\p{ASCII}+$/u.test(p)) {
    // ASCII phrase: require word boundaries so "tv" does not match "tvs" inside other words.
    const escaped = p.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    return new RegExp(`(^|[^a-z0-9])${escaped}($|[^a-z0-9])`).test(t);
  }
  return t.includes(p); // Bengali has no ASCII word boundaries; plain containment
}

/**
 * Links unassigned marketplace listings to a product when the title contains a keyword of exactly one product.
 * Ambiguous titles (several products match) are left unlinked and counted.
 */
export async function matchListingsToProducts(
  db: Database,
): Promise<{ matched: number; ambiguous: number; unmatched: number }> {
  const links = await db
    .select({ productId: productKeywords.productId, text: keywords.text })
    .from(productKeywords)
    .innerJoin(keywords, eq(keywords.id, productKeywords.keywordId))
    .innerJoin(products, eq(products.id, productKeywords.productId))
    .where(eq(products.isActive, true));
  if (links.length === 0) return { matched: 0, ambiguous: 0, unmatched: 0 };
  const listings = await db
    .select({ id: marketplaceListings.id, title: marketplaceListings.title })
    .from(marketplaceListings)
    .where(isNull(marketplaceListings.productId));
  const byProduct = new Map<string, string[]>();
  for (const l of listings) {
    const hits = new Set(
      links.filter((k) => containsPhrase(l.title, k.text)).map((k) => k.productId),
    );
    if (hits.size === 1) {
      const pid = [...hits][0]!;
      byProduct.set(pid, [...(byProduct.get(pid) ?? []), l.id]);
    }
  }
  let matched = 0;
  for (const [productId, ids] of byProduct) {
    await db
      .update(marketplaceListings)
      .set({ productId })
      .where(inArray(marketplaceListings.id, ids));
    matched += ids.length;
  }
  let ambiguous = 0;
  for (const l of listings) {
    const hits = new Set(
      links.filter((k) => containsPhrase(l.title, k.text)).map((k) => k.productId),
    );
    if (hits.size > 1) ambiguous++;
  }
  return { matched, ambiguous, unmatched: listings.length - matched - ambiguous };
}
