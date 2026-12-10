import { BadRequestException, Inject, Injectable, NotFoundException } from "@nestjs/common";
import { countries, profitEstimates } from "@gpi/db";
import { calculateProfit } from "@gpi/scoring-engine";
import type {
  AnalyzeCompetitionInput,
  AnalyzePricingInput,
  PaginationQuery,
  ProfitCalculateInput,
} from "@gpi/validation";
import { and, asc, eq, sql } from "drizzle-orm";
import { DRIZZLE, type Database } from "../database/database.module.js";

type Row = Record<string, unknown>;
const num = (v: unknown): number | null => (v === null || v === undefined ? null : Number(v));
const iso = (v: unknown): string | null => (v ? new Date(String(v)).toISOString() : null);

const LISTING_NOTE =
  "Built only from imported marketplace listing snapshots. Listing and seller counts are not sales; no competitor sales or revenue are shown because no source provides them.";

/** Competition, pricing, niche and profit analysis. Everything is computed from stored rows; nothing is estimated by an AI. */
@Injectable()
export class MarketService {
  constructor(@Inject(DRIZZLE) private readonly db: Database) {}

  private async rows(q: ReturnType<typeof sql>) {
    return (await this.db.execute(q)).rows as Row[];
  }

  private async country(code?: string) {
    const [c] = await this.db
      .select()
      .from(countries)
      .where(code ? eq(countries.code, code) : eq(countries.enabled, true))
      .orderBy(asc(countries.code))
      .limit(1);
    if (!c || !c.enabled)
      throw new BadRequestException(
        code ? `Country ${code} is not enabled` : "No country is enabled",
      );
    return c;
  }

  private async product(id: string) {
    const [p] = await this.rows(sql`
      select p.id, p.canonical_name, p.name_bn, p.category_id, c.name_en as category_name, c.name_bn as category_name_bn
      from products p left join categories c on c.id = p.category_id where p.id = ${id}`);
    if (!p) throw new NotFoundException("Product not found");
    return p;
  }

  /** Latest price per listing with its seller and source. */
  private latestListings(productId: string) {
    return sql`
      select l.id, l.title, l.url, l.rating_avg, l.review_count, l.first_seen_at, l.last_seen_at,
             d.key as source_key, d.name as source_name,
             s.id as seller_id, s.name as seller_name, s.rating_avg as seller_rating, s.rating_count as seller_rating_count,
             lp.price, lp.currency, lp.observed_at
      from marketplace_listings l
      join data_sources d on d.id = l.data_source_id
      left join seller_profiles s on s.id = l.seller_id
      left join lateral (select price, currency, observed_at from price_observations po
                         where po.listing_id = l.id order by po.observed_at desc limit 1) lp on true
      where l.product_id = ${productId}`;
  }

  async competition(input: AnalyzeCompetitionInput) {
    const c = await this.country(input.country);
    const p = await this.product(input.productId);
    const base = this.latestListings(input.productId);

    const listings = await this.rows(
      sql`select * from (${base}) t order by price asc nulls last limit 200`,
    );
    const sellers = await this.rows(sql`
      select seller_id, coalesce(seller_name, 'Unknown seller') as name, max(seller_rating) as rating,
             max(seller_rating_count) as rating_count, count(*)::int as listings,
             min(price) as min_price, max(price) as max_price, array_agg(distinct currency) as currencies,
             array_agg(distinct source_name) as sources
      from (${base}) t group by seller_id, seller_name order by listings desc, name limit 100`);
    const presence = await this.rows(sql`
      select source_key, source_name, count(*)::int as listings, count(distinct seller_id)::int as sellers,
             max(observed_at) as as_of
      from (${base}) t group by source_key, source_name order by listings desc`);
    const [reviews] = await this.rows(sql`
      select count(rating_avg)::int as rated_listings, avg(rating_avg) as avg_rating,
             sum(review_count)::bigint as total_reviews, count(review_count)::int as with_review_count
      from (${base}) t`);
    const category = p.category_id
      ? (
          await this.rows(sql`
            select count(distinct pr.id)::int as products, count(l.id)::int as listings,
                   count(distinct l.seller_id)::int as sellers
            from products pr left join marketplace_listings l on l.product_id = pr.id
            where pr.category_id = ${String(p.category_id)} and pr.is_active`)
        )[0]
      : undefined;
    const [score] = await this.rows(sql`
      select competition_score, confidence_score, computed_at, status from product_scores
      where product_id = ${input.productId} and country_id = ${c.id} order by computed_at desc limit 1`);
    const history = await this.priceHistory(input.productId);

    const listingCount = listings.length;
    return {
      country: c.code,
      product: { id: p.id, name: p.canonical_name, nameBn: p.name_bn },
      provenance: listingCount ? ("verified" as const) : ("missing" as const),
      note: LISTING_NOTE,
      summary: {
        listings: listingCount,
        sellers: new Set(listings.map((l) => l.seller_id ?? `none-${String(l.id)}`)).size,
        marketplaces: presence.length,
        asOf: iso(
          presence.reduce<unknown>(
            (m, r) => (!m || String(r.as_of) > String(m) ? r.as_of : m),
            null,
          ),
        ),
      },
      competitionScore:
        score && num(score.competition_score) !== null
          ? {
              value: num(score.competition_score),
              confidence: num(score.confidence_score),
              computedAt: iso(score.computed_at),
              provenance: "estimated" as const,
            }
          : null,
      listings: listings.map((l) => ({
        id: l.id,
        title: l.title,
        url: l.url,
        source: l.source_name,
        seller: l.seller_name ?? null,
        price: num(l.price),
        currency: l.currency ?? null,
        rating: num(l.rating_avg),
        reviewCount: num(l.review_count),
        observedAt: iso(l.observed_at),
        firstSeenAt: iso(l.first_seen_at),
      })),
      sellers: sellers.map((s) => ({
        id: s.seller_id ?? null,
        name: s.name,
        listings: num(s.listings),
        rating: num(s.rating),
        ratingCount: num(s.rating_count),
        minPrice: num(s.min_price),
        maxPrice: num(s.max_price),
        currencies: ((s.currencies as (string | null)[]) ?? []).filter(Boolean),
        sources: ((s.sources as (string | null)[]) ?? []).filter(Boolean),
      })),
      presence: presence.map((r) => ({
        source: r.source_key,
        name: r.source_name,
        listings: num(r.listings),
        sellers: num(r.sellers),
        asOf: iso(r.as_of),
      })),
      reviews: {
        ratedListings: num(reviews?.rated_listings) ?? 0,
        averageRating:
          reviews?.avg_rating === null ? null : Math.round(Number(reviews?.avg_rating) * 100) / 100,
        totalReviews: num(reviews?.total_reviews),
        listingsWithReviewCount: num(reviews?.with_review_count) ?? 0,
      },
      category: p.category_id
        ? {
            id: p.category_id,
            name: p.category_name,
            nameBn: p.category_name_bn,
            products: num(category?.products) ?? 0,
            listings: num(category?.listings) ?? 0,
            sellers: num(category?.sellers) ?? 0,
          }
        : null,
      priceHistory: history,
    };
  }

  /** Monthly median listing price per currency. */
  private async priceHistory(productId: string) {
    const rows = await this.rows(sql`
      select date_trunc('month', po.observed_at)::date as month, po.currency,
             percentile_cont(0.5) within group (order by po.price) as median,
             min(po.price) as min, max(po.price) as max, count(*)::int as n
      from price_observations po join marketplace_listings l on l.id = po.listing_id
      where l.product_id = ${productId} group by 1, 2 order by 1 asc limit 240`);
    return rows.map((r) => ({
      month: new Date(String(r.month)).toISOString().slice(0, 7),
      currency: r.currency,
      median: num(r.median),
      min: num(r.min),
      max: num(r.max),
      observations: num(r.n),
    }));
  }

  async pricing(input: AnalyzePricingInput) {
    const c = await this.country(input.country);
    const p = await this.product(input.productId);
    const prices = await this.rows(
      sql`select price, currency from (${this.latestListings(input.productId)}) t where price is not null`,
    );
    const currencies = [...new Set(prices.map((r) => String(r.currency)))];
    const history = await this.priceHistory(input.productId);
    const base = {
      country: c.code,
      product: { id: p.id, name: p.canonical_name, nameBn: p.name_bn },
      note: "Observed listing prices, not transaction prices. Percentiles describe what sellers ask, not what buyers pay.",
      history,
    };
    if (!prices.length)
      return {
        ...base,
        provenance: "missing" as const,
        currency: null,
        listings: 0,
        stats: null,
        buckets: [],
        target: null,
      };
    if (currencies.length > 1)
      return {
        ...base,
        provenance: "verified" as const,
        currency: null,
        listings: prices.length,
        stats: null,
        buckets: [],
        target: null,
        warning: `Prices are in several currencies (${currencies.join(", ")}) and are not combined.`,
      };
    const values = prices.map((r) => Number(r.price)).sort((a, b) => a - b);
    const q = (f: number) => {
      const pos = (values.length - 1) * f;
      const lo = Math.floor(pos);
      const hi = Math.ceil(pos);
      return Math.round((values[lo]! + (values[hi]! - values[lo]!) * (pos - lo)) * 100) / 100;
    };
    const min = values[0]!;
    const max = values[values.length - 1]!;
    const nBuckets = Math.min(8, Math.max(1, Math.ceil(Math.sqrt(values.length))));
    const width = (max - min) / nBuckets || 1;
    const buckets = Array.from({ length: nBuckets }, (_, i) => ({
      from: Math.round((min + i * width) * 100) / 100,
      to: Math.round((i === nBuckets - 1 ? max : min + (i + 1) * width) * 100) / 100,
      listings: 0,
    }));
    for (const v of values)
      buckets[Math.min(nBuckets - 1, Math.floor((v - min) / width))]!.listings++;
    let target = null;
    if (input.targetPrice !== undefined) {
      const below = values.filter((v) => v < input.targetPrice!).length;
      target = {
        price: input.targetPrice,
        /** Share of current listings priced below the target. */
        percentile: Math.round((below / values.length) * 100),
        listingsBelow: below,
        listingsAbove: values.filter((v) => v > input.targetPrice!).length,
        position:
          input.targetPrice < q(0.25)
            ? "below_typical"
            : input.targetPrice > q(0.75)
              ? "above_typical"
              : "within_typical",
      };
    }
    return {
      ...base,
      provenance: "verified" as const,
      currency: currencies[0],
      listings: values.length,
      stats: {
        min,
        p25: q(0.25),
        median: q(0.5),
        p75: q(0.75),
        max,
        mean: Math.round((values.reduce((s, v) => s + v, 0) / values.length) * 100) / 100,
      },
      buckets,
      target,
    };
  }

  /** Niches are product categories with aggregates over scored products only (n is always shown). */
  async niches(countryCode?: string, categoryId?: string) {
    const c = await this.country(countryCode);
    const only = categoryId ? sql`and cat.id = ${categoryId}` : sql``;
    const rows = await this.rows(sql`
      with latest as (
        select distinct on (ps.product_id) ps.* from product_scores ps where ps.country_id = ${c.id}
        order by ps.product_id, ps.computed_at desc),
      trends as (
        select distinct on (te.keyword_id) te.keyword_id, te.status from trend_events te where te.country_id = ${c.id}
        order by te.keyword_id, te.detected_at desc)
      select cat.id, cat.slug, cat.name_en, cat.name_bn,
             count(distinct p.id)::int as products,
             count(distinct p.id) filter (where s.status = 'scored')::int as scored,
             avg(s.opportunity_score) filter (where s.status = 'scored') as opportunity,
             avg(s.demand_score) filter (where s.status = 'scored') as demand,
             avg(s.growth_score) filter (where s.status = 'scored') as growth,
             avg(s.competition_score) filter (where s.status = 'scored') as competition,
             count(distinct pk.keyword_id) filter (where t.status in ('emerging','trending','viral'))::int as rising_keywords,
             (select count(*)::int from marketplace_listings l join products p2 on p2.id = l.product_id where p2.category_id = cat.id) as listings
      from categories cat
      join products p on p.category_id = cat.id and p.is_active
      left join latest s on s.product_id = p.id
      left join product_keywords pk on pk.product_id = p.id
      left join trends t on t.keyword_id = pk.keyword_id
      where true ${only}
      group by cat.id order by opportunity desc nulls last, products desc`);
    const items = rows.map((r) => ({
      id: r.id,
      slug: r.slug,
      name: r.name_en,
      nameBn: r.name_bn,
      products: num(r.products) ?? 0,
      scoredProducts: num(r.scored) ?? 0,
      averages: num(r.scored)
        ? {
            opportunity: Math.round(Number(r.opportunity)),
            demand: Math.round(Number(r.demand)),
            growth: Math.round(Number(r.growth)),
            competition: r.competition === null ? null : Math.round(Number(r.competition)),
            provenance: "estimated" as const,
          }
        : null,
      risingKeywords: num(r.rising_keywords) ?? 0,
      listings: num(r.listings) ?? 0,
    }));
    return {
      country: c.code,
      note: "A niche is a product category. Averages cover scored products only; categories without scored products show no averages.",
      items,
    };
  }

  async niche(id: string, countryCode?: string) {
    const list = await this.niches(countryCode, id);
    const n = list.items[0];
    if (!n) throw new NotFoundException("Niche not found or has no products");
    const c = await this.country(countryCode);
    const products = await this.rows(sql`
      select p.id, p.canonical_name, p.name_bn, s.status, s.opportunity_score, s.demand_score, s.growth_score, s.competition_score, s.confidence_score
      from products p
      left join lateral (select * from product_scores ps where ps.product_id = p.id and ps.country_id = ${c.id} order by ps.computed_at desc limit 1) s on true
      where p.category_id = ${id} and p.is_active
      order by s.opportunity_score desc nulls last, p.canonical_name limit 100`);
    return {
      ...n,
      country: list.country,
      note: list.note,
      productList: products.map((p) => ({
        id: p.id,
        name: p.canonical_name,
        nameBn: p.name_bn,
        status: p.status ?? null,
        opportunity: num(p.opportunity_score),
        demand: num(p.demand_score),
        growth: num(p.growth_score),
        competition: num(p.competition_score),
        confidence: num(p.confidence_score),
      })),
    };
  }

  async calculateProfit(userId: string, input: ProfitCalculateInput) {
    const { productId, save, label, ...inputs } = input;
    if (productId) await this.product(productId);
    const result = calculateProfit(inputs);
    let savedId: string | null = null;
    if (save) {
      const [row] = await this.db
        .insert(profitEstimates)
        .values({
          userId,
          productId: productId ?? null,
          currency: inputs.currency,
          inputs: { ...inputs, label: label ?? null },
          outputs: result as unknown as Record<string, unknown>,
        })
        .returning({ id: profitEstimates.id });
      savedId = row!.id;
    }
    return { ...result, id: savedId };
  }

  async profitHistory(userId: string, q: PaginationQuery) {
    const [{ total }] = (await this.db
      .select({ total: sql<number>`count(*)::int` })
      .from(profitEstimates)
      .where(eq(profitEstimates.userId, userId))) as [{ total: number }];
    const items = await this.rows(sql`
      select e.id, e.product_id, p.canonical_name as product_name, e.currency, e.inputs, e.outputs, e.created_at
      from profit_estimates e left join products p on p.id = e.product_id
      where e.user_id = ${userId} order by e.created_at desc
      limit ${q.pageSize} offset ${(q.page - 1) * q.pageSize}`);
    return {
      items: items.map((r) => ({
        id: r.id,
        productId: r.product_id,
        productName: r.product_name ?? null,
        currency: r.currency,
        inputs: r.inputs,
        outputs: r.outputs,
        createdAt: iso(r.created_at),
      })),
      meta: {
        page: q.page,
        pageSize: q.pageSize,
        total,
        totalPages: Math.max(1, Math.ceil(total / q.pageSize)),
      },
    };
  }

  async deleteProfit(userId: string, id: string) {
    const res = await this.db
      .delete(profitEstimates)
      .where(and(eq(profitEstimates.id, id), eq(profitEstimates.userId, userId)))
      .returning({ id: profitEstimates.id });
    if (!res.length) throw new NotFoundException("Calculation not found");
  }
}
