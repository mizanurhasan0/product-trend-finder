import { BadRequestException, Inject, Injectable, NotFoundException } from "@nestjs/common";
import { DEMO_SOURCE_KEYS } from "@gpi/connectors";
import { countries, forecasts, keywords, trendEvents } from "@gpi/db";
import { and, asc, desc, eq, sql } from "drizzle-orm";
import { DRIZZLE, type Database } from "../database/database.module.js";

type Row = Record<string, unknown>;
const num = (v: unknown): number | null => (v === null || v === undefined ? null : Number(v));

@Injectable()
export class AnalyticsService {
  constructor(@Inject(DRIZZLE) private readonly db: Database) {}

  /** Whether synthetic demo data is present, so every page can show a clear "demo data" banner. */
  async dataStatus(): Promise<{ demoData: boolean; demoSources: string[] }> {
    const rows = await this.db.execute<{ key: string }>(sql`
      SELECT d.key FROM data_sources d
      WHERE d.key IN (${sql.join(
        DEMO_SOURCE_KEYS.map((k) => sql`${k}`),
        sql`, `,
      )})
        AND EXISTS (SELECT 1 FROM raw_observations r WHERE r.data_source_id = d.id)`);
    const keys = rows.rows.map((r) => r.key);
    return { demoData: keys.length > 0, demoSources: keys };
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

  /** Dashboard numbers. Everything is derived from stored rows; an empty database yields zeros-as-counts and empty lists, never invented values. */
  async summary(countryCode?: string) {
    const c = await this.country(countryCode);
    const q = async (query: ReturnType<typeof sql>) => (await this.db.execute(query)).rows as Row[];

    const [counts] = await q(sql`
      select count(*)::int as products,
             count(*) filter (where s.status = 'scored')::int as scored,
             count(*) filter (where s.status = 'insufficient_data')::int as insufficient,
             count(*) filter (where s.id is null)::int as not_analysed
      from products p
      left join lateral (select id, status from product_scores ps where ps.product_id = p.id and ps.country_id = ${c.id} order by ps.computed_at desc limit 1) s on true
      where p.is_active`);

    const latestEvents = sql`
      select distinct on (te.keyword_id, te.metric) te.*, k.text as keyword_text
      from trend_events te join keywords k on k.id = te.keyword_id
      where te.country_id = ${c.id}
      order by te.keyword_id, te.metric, te.detected_at desc`;
    const distribution = await q(
      sql`select status, count(*)::int as n from (${latestEvents}) t group by status`,
    );
    const spotlight = await q(sql`
      select keyword_id, keyword_text, product_id, status, explanation, detected_at,
             (statistics->'metrics'->>'growth_pct')::float as growth_pct
      from (${latestEvents}) t where status in ('emerging','trending','viral')
      order by case status when 'viral' then 0 when 'trending' then 1 else 2 end, growth_pct desc nulls last limit 8`);

    const top = await q(sql`
      select p.id, p.canonical_name, p.name_bn, s.opportunity_score, s.demand_score, s.growth_score,
             s.competition_score, s.confidence_score, s.computed_at
      from products p
      join lateral (select * from product_scores ps where ps.product_id = p.id and ps.country_id = ${c.id} order by ps.computed_at desc limit 1) s on true
      where p.is_active and s.status = 'scored'
      order by s.opportunity_score desc limit 5`);

    const coverage = await q(sql`
      select d.key, d.name, d.status, d.kind,
             count(n.id)::int as observations,
             min(n.observed_at) as first_observed, max(n.observed_at) as last_observed
      from data_sources d
      left join normalized_observations n on n.data_source_id = d.id and n.country_id = ${c.id}
      group by d.id order by d.key`);
    const [listings] = await q(
      sql`select count(*)::int as n, max(lp.observed_at) as latest from marketplace_listings l left join price_observations lp on lp.listing_id = l.id`,
    );

    return {
      country: c.code,
      currency: { code: c.currencyCode, symbol: c.currencySymbol },
      products: {
        tracked: num(counts?.products) ?? 0,
        scored: num(counts?.scored) ?? 0,
        insufficientData: num(counts?.insufficient) ?? 0,
        notAnalysed: num(counts?.not_analysed) ?? 0,
      },
      trendDistribution: Object.fromEntries(
        distribution.map((r) => [r.status as string, num(r.n)]),
      ),
      spotlight: spotlight.map((r) => ({
        keywordId: r.keyword_id,
        keyword: r.keyword_text,
        productId: r.product_id,
        status: r.status,
        explanation: r.explanation,
        growthPct: num(r.growth_pct),
        detectedAt: r.detected_at,
      })),
      topOpportunities: top.map((r) => ({
        id: r.id,
        name: r.canonical_name,
        nameBn: r.name_bn,
        opportunity: num(r.opportunity_score),
        demand: num(r.demand_score),
        growth: num(r.growth_score),
        competition: num(r.competition_score),
        confidence: num(r.confidence_score),
        computedAt: r.computed_at,
        provenance: "estimated" as const,
      })),
      dataCoverage: coverage.map((r) => ({
        key: r.key,
        name: r.name,
        status: r.status,
        kind: r.kind,
        observations: num(r.observations) ?? 0,
        firstObserved: r.first_observed,
        lastObserved: r.last_observed,
      })),
      listings: { count: num(listings?.n) ?? 0, latestPriceAt: listings?.latest ?? null },
    };
  }

  /** Observations for one keyword/metric plus its latest classification and forecast, ready to chart. */
  async keywordSeries(keywordId: string, countryCode: string | undefined, metric: string) {
    const c = await this.country(countryCode);
    const [kw] = await this.db.select().from(keywords).where(eq(keywords.id, keywordId));
    if (!kw) throw new NotFoundException("Keyword not found");
    const points = (
      await this.db.execute(sql`
        select n.observed_at, n.value, n.provenance, d.key as source, n.unit, n.methodology
        from normalized_observations n join data_sources d on d.id = n.data_source_id
        where n.keyword_id = ${keywordId} and n.country_id = ${c.id} and n.metric = ${metric}
        order by n.observed_at asc limit 2000`)
    ).rows as Row[];
    const [event] = await this.db
      .select()
      .from(trendEvents)
      .where(
        and(
          eq(trendEvents.keywordId, keywordId),
          eq(trendEvents.countryId, c.id),
          eq(trendEvents.metric, metric),
        ),
      )
      .orderBy(desc(trendEvents.detectedAt))
      .limit(1);
    const [fc] = await this.db
      .select()
      .from(forecasts)
      .where(
        and(
          eq(forecasts.keywordId, keywordId),
          eq(forecasts.countryId, c.id),
          eq(forecasts.metric, metric),
        ),
      )
      .orderBy(desc(forecasts.computedAt))
      .limit(1);
    return {
      keyword: { id: kw.id, text: kw.text, language: kw.language },
      metric,
      unit: (points[0]?.unit as string | null) ?? null,
      methodology: (points[0]?.methodology as string | null) ?? null,
      sources: [...new Set(points.map((p) => p.source as string))],
      points: points.map((p) => ({
        date: new Date(p.observed_at as string).toISOString().slice(0, 10),
        value: Number(p.value),
        provenance: p.provenance,
        source: p.source,
      })),
      trend: event
        ? {
            status: event.status,
            explanation: event.explanation,
            statistics: event.statistics,
            rulesVersion: event.rulesVersion,
            detectedAt: event.detectedAt,
          }
        : null,
      forecast: fc
        ? {
            model: fc.model,
            points: fc.points,
            note: "Statistical projection (80% interval) of the relative index. Not a sales forecast.",
          }
        : null,
    };
  }

  /** Marketplace snapshot analytics for a product: counts, price distribution and price history. Listings are not sales. */
  async productMarket(productId: string, countryCode: string | undefined) {
    const c = await this.country(countryCode);
    const [{ n }] = (
      await this.db.execute(sql`select count(*)::int as n from products where id = ${productId}`)
    ).rows as [{ n: number }];
    if (!n) throw new NotFoundException("Product not found");
    const [agg] = (
      await this.db.execute(sql`
        with latest as (
          select l.id, l.seller_id, p.price, p.currency, p.observed_at
          from marketplace_listings l
          join lateral (select * from price_observations po where po.listing_id = l.id order by po.observed_at desc limit 1) p on true
          where l.product_id = ${productId})
        select count(*)::int as listings, count(distinct seller_id)::int as sellers,
               array_agg(distinct currency) as currencies, max(observed_at) as as_of,
               min(price) as min, max(price) as max,
               percentile_cont(0.25) within group (order by price) as p25,
               percentile_cont(0.5) within group (order by price) as median,
               percentile_cont(0.75) within group (order by price) as p75
        from latest`)
    ).rows as Row[];
    const currencies = ((agg?.currencies as string[] | null) ?? []).filter(Boolean);
    const history = (
      await this.db.execute(sql`
        select date_trunc('day', po.observed_at)::date as day, po.currency,
               percentile_cont(0.5) within group (order by po.price) as median, count(*)::int as n
        from price_observations po join marketplace_listings l on l.id = po.listing_id
        where l.product_id = ${productId}
        group by 1, 2 order by 1 asc limit 400`)
    ).rows as Row[];
    const listingCount = num(agg?.listings) ?? 0;
    return {
      country: c.code,
      listingCount,
      sellerCount: num(agg?.sellers) ?? 0,
      currencies,
      mixedCurrencies: currencies.length > 1,
      asOf: agg?.as_of ?? null,
      price:
        listingCount > 0 && currencies.length === 1
          ? {
              currency: currencies[0],
              min: num(agg?.min),
              p25: num(agg?.p25),
              median: num(agg?.median),
              p75: num(agg?.p75),
              max: num(agg?.max),
            }
          : null,
      priceHistory: history.map((h) => ({
        date: new Date(h.day as string).toISOString().slice(0, 10),
        currency: h.currency,
        median: num(h.median),
        listings: num(h.n),
      })),
      provenance: listingCount > 0 ? ("verified" as const) : ("missing" as const),
      note: "Counts and prices describe imported listing snapshots only. Listings are not sales and a snapshot is not the whole market.",
    };
  }
}
