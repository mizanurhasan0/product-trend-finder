import {
  SCORING_CONFIG,
  type ScoreInput,
  type ScoreResult,
  type TrendEvidence,
} from "@gpi/scoring-engine";
import type { TrendStatus } from "@gpi/shared-types";
import { and, desc, eq, inArray, sql } from "drizzle-orm";
import type { Database } from "../index.js";
import {
  dataSources,
  forecasts,
  keywords,
  marketplaceListings,
  normalizedObservations,
  priceObservations,
  productKeywords,
  productScores,
  scoreVersions,
  trendEvents,
  trendMetrics,
} from "../schema/index.js";

/** Metrics that form a regular time series per keyword. Per-video snapshots (YouTube) are not one. */
export const TREND_METRICS = ["search_interest_index"] as const;

export interface SeriesRef {
  keywordId: string;
  keywordText: string;
  countryId: string;
  metric: string;
  dataSourceId: string;
  sourceKey: string;
}
export interface SeriesPoint {
  id: string;
  date: string; // ISO date
  value: number;
}

/** Shape returned by the analytics engine (`POST /v1/trends/analyze` -> result). */
export interface TrendAnalysis {
  rules_version: string;
  status: TrendStatus;
  rule: string;
  reasons: string[];
  metrics: Record<string, unknown>;
  anomalies: unknown[];
  supporting: { recent_window: string[]; trend_window: string[] };
  forecast: {
    model: string;
    interval: string;
    points: { date: string; value: number; lower: number; upper: number }[];
  } | null;
  forecast_reason: string;
  data_issues: string[];
}

/** One series per keyword+metric: if several sources report it, the one with most observations is analysed (never mixed). */
export async function listAnalyzableSeries(
  db: Database,
  args: { countryId: string; keywordIds?: string[] },
): Promise<SeriesRef[]> {
  const rows = await db
    .select({
      keywordId: normalizedObservations.keywordId,
      keywordText: keywords.text,
      metric: normalizedObservations.metric,
      dataSourceId: normalizedObservations.dataSourceId,
      sourceKey: dataSources.key,
      n: sql<number>`count(*)::int`,
    })
    .from(normalizedObservations)
    .innerJoin(keywords, eq(keywords.id, normalizedObservations.keywordId))
    .innerJoin(dataSources, eq(dataSources.id, normalizedObservations.dataSourceId))
    .where(
      and(
        eq(normalizedObservations.countryId, args.countryId),
        inArray(normalizedObservations.metric, [...TREND_METRICS]),
        args.keywordIds?.length
          ? inArray(normalizedObservations.keywordId, args.keywordIds)
          : undefined,
      ),
    )
    .groupBy(
      normalizedObservations.keywordId,
      keywords.text,
      normalizedObservations.metric,
      normalizedObservations.dataSourceId,
      dataSources.key,
    );
  const best = new Map<string, (typeof rows)[number]>();
  for (const r of rows) {
    const key = `${r.keywordId}|${r.metric}`;
    const cur = best.get(key);
    if (!cur || r.n > cur.n) best.set(key, r);
  }
  return [...best.values()].map((r) => ({
    keywordId: r.keywordId!,
    keywordText: r.keywordText,
    countryId: args.countryId,
    metric: r.metric,
    dataSourceId: r.dataSourceId,
    sourceKey: r.sourceKey,
  }));
}

export async function loadSeries(db: Database, ref: SeriesRef): Promise<SeriesPoint[]> {
  const rows = await db
    .select({
      id: normalizedObservations.id,
      at: normalizedObservations.observedAt,
      value: normalizedObservations.value,
    })
    .from(normalizedObservations)
    .where(
      and(
        eq(normalizedObservations.keywordId, ref.keywordId),
        eq(normalizedObservations.countryId, ref.countryId),
        eq(normalizedObservations.metric, ref.metric),
        eq(normalizedObservations.dataSourceId, ref.dataSourceId),
      ),
    )
    .orderBy(normalizedObservations.observedAt);
  return rows.map((r) => ({
    id: r.id,
    date: r.at.toISOString().slice(0, 10),
    value: Number(r.value),
  }));
}

async function singleProductFor(db: Database, keywordId: string): Promise<string | null> {
  const rows = await db
    .select({ productId: productKeywords.productId })
    .from(productKeywords)
    .where(eq(productKeywords.keywordId, keywordId));
  return rows.length === 1 ? rows[0]!.productId : null;
}

const num = (v: unknown): number | null => (typeof v === "number" && Number.isFinite(v) ? v : null);

/**
 * Stores one analysis. Idempotent: if the newest stored event for this series has the same status, rules version
 * and latest observation date, nothing is written (so re-running a schedule over unchanged data adds no rows).
 */
export async function persistTrendAnalysis(
  db: Database,
  ref: SeriesRef,
  series: SeriesPoint[],
  analysis: TrendAnalysis,
): Promise<{ changed: boolean }> {
  const lastDate =
    (analysis.metrics.last_date as string | undefined) ?? series.at(-1)?.date ?? null;
  const [latest] = await db
    .select({
      status: trendEvents.status,
      rules: trendEvents.rulesVersion,
      stats: trendEvents.statistics,
    })
    .from(trendEvents)
    .where(
      and(
        eq(trendEvents.keywordId, ref.keywordId),
        eq(trendEvents.countryId, ref.countryId),
        eq(trendEvents.metric, ref.metric),
      ),
    )
    .orderBy(desc(trendEvents.detectedAt))
    .limit(1);
  const prevMetrics = (
    latest?.stats as { metrics?: { last_date?: string; n?: number } } | undefined
  )?.metrics;
  if (
    latest &&
    latest.status === analysis.status &&
    latest.rules === analysis.rules_version &&
    prevMetrics?.last_date === lastDate &&
    prevMetrics?.n === analysis.metrics.n
  ) {
    return { changed: false };
  }

  const productId = await singleProductFor(db, ref.keywordId);
  const windowDates = new Set(analysis.supporting.trend_window);
  const supporting = series.filter((p) => windowDates.has(p.date)).map((p) => p.id);
  await db.transaction(async (tx) => {
    await tx.insert(trendEvents).values({
      productId,
      keywordId: ref.keywordId,
      countryId: ref.countryId,
      metric: ref.metric,
      rulesVersion: analysis.rules_version,
      status: analysis.status,
      explanation: analysis.reasons.join(" "),
      statistics: {
        rule: analysis.rule,
        source: ref.sourceKey,
        metrics: analysis.metrics,
        anomalies: analysis.anomalies,
        dataIssues: analysis.data_issues,
        forecastNote: analysis.forecast ? null : analysis.forecast_reason,
      },
      supportingObservationIds: supporting,
    });
    const m = analysis.metrics;
    const recentMean = num(m.recent_mean);
    if (analysis.status !== "insufficient_data" && recentMean !== null && lastDate) {
      const values = {
        productId,
        keywordId: ref.keywordId,
        countryId: ref.countryId,
        metric: ref.metric,
        sourceKey: ref.sourceKey,
        periodStart: new Date(String(m.first_date)),
        periodEnd: new Date(lastDate),
        value: String(recentMean),
        movingAverage: num(m.sma_long)?.toString() ?? null,
        growthPct: num(m.growth_pct)?.toString() ?? null,
        zScore: num(m.z_latest)?.toString() ?? null,
        sampleSize: num(m.n) ?? 0,
        evidence: supporting,
      };
      await tx
        .insert(trendMetrics)
        .values(values)
        .onConflictDoUpdate({
          target: [
            trendMetrics.keywordId,
            trendMetrics.countryId,
            trendMetrics.metric,
            trendMetrics.periodEnd,
          ],
          set: values,
        });
    }
    if (analysis.forecast && lastDate) {
      const last = analysis.forecast.points.at(-1)!;
      const horizonDays = Math.round((Date.parse(last.date) - Date.parse(lastDate)) / 86_400_000);
      await tx.insert(forecasts).values({
        productId,
        keywordId: ref.keywordId,
        countryId: ref.countryId,
        metric: ref.metric,
        model: analysis.forecast.model,
        horizonDays,
        points: analysis.forecast.points,
        trainingObservations: num(m.n) ?? series.length,
      });
    }
  });
  return { changed: true };
}

export function methodologyText(): string {
  return [
    `Scoring config ${SCORING_CONFIG.version}.`,
    "Demand = mean recent search-interest index (relative 0-100, not volume). Growth = 50 + growth%/2 (viral capped).",
    "Competition = log-scaled listing and seller counts from imported snapshots (not sales).",
    "Profit potential needs a supplied unit cost. Opportunity needs demand, growth and competition; missing terms are dropped and weights renormalised.",
    "Confidence = sample size, coverage, source corroboration, completeness, freshness.",
  ].join(" ");
}

async function ensureScoreVersion(db: Database): Promise<string> {
  const version = SCORING_CONFIG.version;
  await db
    .insert(scoreVersions)
    .values({
      version,
      config: JSON.parse(JSON.stringify(SCORING_CONFIG)) as Record<string, unknown>,
      methodology: methodologyText(),
      isActive: true,
    })
    .onConflictDoNothing({ target: scoreVersions.version });
  await db.update(scoreVersions).set({ isActive: sql`${scoreVersions.version} = ${version}` });
  const [row] = await db
    .select({ id: scoreVersions.id })
    .from(scoreVersions)
    .where(eq(scoreVersions.version, version));
  return row!.id;
}

/** Collects the stored evidence for one product. Costs are per-user (Phase 5) and never part of the platform score. */
export async function gatherScoreInput(
  db: Database,
  args: { productId: string; countryId: string; now?: Date },
): Promise<ScoreInput> {
  const now = args.now ?? new Date();
  const kws = await db
    .select({ id: keywords.id, text: keywords.text })
    .from(productKeywords)
    .innerJoin(keywords, eq(keywords.id, productKeywords.keywordId))
    .where(eq(productKeywords.productId, args.productId));
  const kwIds = kws.map((k) => k.id);

  const searchTrends: TrendEvidence[] = [];
  if (kwIds.length) {
    const events = await db
      .select()
      .from(trendEvents)
      .where(
        and(
          inArray(trendEvents.keywordId, kwIds),
          eq(trendEvents.countryId, args.countryId),
          inArray(trendEvents.metric, [...TREND_METRICS]),
        ),
      )
      .orderBy(desc(trendEvents.detectedAt));
    const seen = new Set<string>();
    for (const e of events) {
      const k = `${e.keywordId}|${e.metric}`;
      if (seen.has(k)) continue;
      seen.add(k);
      const m = (e.statistics as { metrics?: Record<string, unknown> }).metrics ?? {};
      searchTrends.push({
        keywordId: e.keywordId!,
        keywordText: kws.find((x) => x.id === e.keywordId)?.text ?? "",
        metric: e.metric!,
        status: e.status,
        n: num(m.n) ?? 0,
        coverage: num(m.coverage) ?? 0,
        recentMean: num(m.recent_mean) ?? Number.NaN,
        growthPct: num(m.growth_pct) ?? Number.NaN,
        lastDate: String(m.last_date ?? e.detectedAt.toISOString().slice(0, 10)),
        observationIds: e.supportingObservationIds,
      });
    }
  }

  const listingRows = await db
    .select({
      id: marketplaceListings.id,
      sellerId: marketplaceListings.sellerId,
      price: sql<
        string | null
      >`(select p.price from ${priceObservations} p where p.listing_id = ${marketplaceListings.id} order by p.observed_at desc limit 1)`,
      currency: sql<
        string | null
      >`(select p.currency from ${priceObservations} p where p.listing_id = ${marketplaceListings.id} order by p.observed_at desc limit 1)`,
      at: sql<Date | null>`(select max(p.observed_at) from ${priceObservations} p where p.listing_id = ${marketplaceListings.id})`,
    })
    .from(marketplaceListings)
    .where(eq(marketplaceListings.productId, args.productId));
  let listings: ScoreInput["listings"] = null;
  if (listingRows.length) {
    const currencies = new Set(listingRows.map((r) => r.currency).filter(Boolean));
    const currency = currencies.size === 1 ? [...currencies][0]! : null;
    const prices = currency
      ? listingRows
          .filter((r) => r.price !== null && r.currency === currency)
          .map((r) => Number(r.price))
          .sort((a, b) => a - b)
      : [];
    const mid = Math.floor(prices.length / 2);
    const times = listingRows.map((r) => (r.at ? new Date(r.at).getTime() : 0)).filter(Boolean);
    listings = {
      listingCount: listingRows.length,
      sellerCount: new Set(listingRows.map((r) => r.sellerId).filter(Boolean)).size,
      priceMedian: prices.length
        ? prices.length % 2
          ? prices[mid]!
          : (prices[mid - 1]! + prices[mid]!) / 2
        : null,
      currency,
      asOf: times.length ? new Date(Math.max(...times)).toISOString().slice(0, 10) : null,
    };
  }

  const engagement = kwIds.length
    ? (
        await db
          .select({
            metric: normalizedObservations.metric,
            n: sql<number>`count(*)::int`,
            last: sql<Date | null>`max(${normalizedObservations.observedAt})`,
          })
          .from(normalizedObservations)
          .where(
            and(
              inArray(normalizedObservations.keywordId, kwIds),
              sql`${normalizedObservations.metric} like 'video\\_%'`,
            ),
          )
          .groupBy(normalizedObservations.metric)
      ).map((r) => ({
        metric: r.metric,
        observationCount: r.n,
        lastDate: r.last ? new Date(r.last).toISOString().slice(0, 10) : null,
      }))
    : [];

  return { now, searchTrends, listings, engagement, cost: null };
}

/** Appends a score row unless the newest row for this product/country is numerically identical (same inputs, same result). */
export async function persistScore(
  db: Database,
  args: { productId: string; countryId: string; result: ScoreResult },
): Promise<{ id: string; created: boolean }> {
  const scoreVersionId = await ensureScoreVersion(db);
  const r = args.result;
  const s = (v: number | null) => (v === null ? null : v.toFixed(2));
  const next = {
    status: r.status,
    demandScore: s(r.demand),
    growthScore: s(r.growth),
    competitionScore: s(r.competition),
    opportunityScore: s(r.opportunity),
    confidenceScore: s(r.confidence),
  };
  const [prev] = await db
    .select()
    .from(productScores)
    .where(
      and(eq(productScores.productId, args.productId), eq(productScores.countryId, args.countryId)),
    )
    .orderBy(desc(productScores.computedAt))
    .limit(1);
  if (
    prev &&
    prev.scoreVersionId === scoreVersionId &&
    (Object.keys(next) as (keyof typeof next)[]).every((k) => prev[k] === next[k])
  ) {
    return { id: prev.id, created: false };
  }
  const [row] = await db
    .insert(productScores)
    .values({
      productId: args.productId,
      countryId: args.countryId,
      scoreVersionId,
      ...next,
      evidence: r.evidenceSummary,
      methodology: {
        components: r.components,
        opportunityBreakdown: r.opportunityBreakdown,
        weightCoverage: r.weightCoverage,
        missing: r.missing,
        warnings: r.warnings,
        configVersion: r.configVersion,
      },
    })
    .returning({ id: productScores.id });
  return { id: row!.id, created: true };
}
