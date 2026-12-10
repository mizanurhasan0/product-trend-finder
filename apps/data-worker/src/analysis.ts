import type { Logger } from "@gpi/connectors";
import {
  backfillObservationProducts,
  countries,
  gatherScoreInput,
  listAnalyzableSeries,
  loadSeries,
  matchListingsToProducts,
  persistScore,
  persistTrendAnalysis,
  productKeywords,
  products,
  type Database,
} from "@gpi/db";
import { scoreProduct } from "@gpi/scoring-engine";
import {
  QUEUE_NAMES,
  type QueueName,
  type ScoringJobData,
  type TrendDetectionJobData,
} from "@gpi/shared-types";
import { UnrecoverableError, type JobsOptions } from "bullmq";
import { and, eq, inArray } from "drizzle-orm";
import type { AnalyticsClient } from "./analytics-client.js";
import type { JobLike } from "./processors.js";

export interface AnalysisDeps {
  db: Database;
  logger: Logger;
  analytics: AnalyticsClient;
  enqueue(
    queue: QueueName,
    name: string,
    data: unknown,
    jobId: string,
    opts?: JobsOptions,
  ): Promise<void>;
  now?: () => Date;
}

async function countryId(db: Database, code: string): Promise<string> {
  const [row] = await db
    .select({ id: countries.id })
    .from(countries)
    .where(eq(countries.code, code.toUpperCase()));
  if (!row) throw new UnrecoverableError(`Unknown country "${code}"`);
  return row.id;
}

/** Link observations/listings to catalog products, analyse each keyword series, then (optionally) re-score. */
export async function processTrendDetection(
  deps: AnalysisDeps,
  job: JobLike<TrendDetectionJobData>,
) {
  const cid = await countryId(deps.db, job.data.country);
  const now = deps.now?.() ?? new Date();
  const linked = await backfillObservationProducts(deps.db);
  const listings = await matchListingsToProducts(deps.db);

  const series = await listAnalyzableSeries(deps.db, {
    countryId: cid,
    ...(job.data.keywordIds ? { keywordIds: job.data.keywordIds } : {}),
  });
  let changed = 0;
  let failed = 0;
  const touchedKeywords = new Set<string>();
  for (const ref of series) {
    try {
      const points = await loadSeries(deps.db, ref);
      const analysis = await deps.analytics.analyze({
        metric: ref.metric,
        series: points.map((p) => ({ date: p.date, value: p.value })),
        asOf: now,
      });
      const res = await persistTrendAnalysis(deps.db, ref, points, analysis);
      if (res.changed) {
        changed++;
        touchedKeywords.add(ref.keywordId);
      }
    } catch (err) {
      failed++;
      deps.logger.error("trend analysis failed for a series", {
        keyword: ref.keywordText,
        metric: ref.metric,
        error: err instanceof Error ? err.message : String(err),
      });
    }
  }
  // Every series failing means the engine is down or broken: retry the job rather than report success.
  if (series.length > 0 && failed === series.length) {
    throw new Error(
      `Trend analysis failed for all ${failed} series (is the analytics engine reachable?)`,
    );
  }

  let scoringQueued = false;
  if (job.data.thenScore !== false) {
    // Time passes even when data does not (staleness), so score every product that has keywords.
    await deps.enqueue(
      QUEUE_NAMES.scoring,
      "score",
      { country: job.data.country } satisfies ScoringJobData,
      `score-${job.data.country}-${job.id ?? now.getTime()}`,
    );
    scoringQueued = true;
  }
  const result = {
    series: series.length,
    changed,
    failed,
    observationsLinked: linked,
    listingsLinked: listings.matched,
    ambiguousListings: listings.ambiguous,
    scoringQueued,
  };
  deps.logger.info("trend detection finished", result);
  return result;
}

export async function processScoring(deps: AnalysisDeps, job: JobLike<ScoringJobData>) {
  const cid = await countryId(deps.db, job.data.country);
  const now = deps.now?.() ?? new Date();
  const ids = job.data.productIds
    ? job.data.productIds
    : (
        await deps.db
          .selectDistinct({ id: products.id })
          .from(products)
          .innerJoin(productKeywords, eq(productKeywords.productId, products.id))
          .where(eq(products.isActive, true))
      ).map((r) => r.id);
  const active = ids.length
    ? await deps.db
        .select({ id: products.id })
        .from(products)
        .where(and(inArray(products.id, ids), eq(products.isActive, true)))
    : [];

  let scored = 0;
  let insufficient = 0;
  let written = 0;
  for (const { id: productId } of active) {
    const input = await gatherScoreInput(deps.db, { productId, countryId: cid, now });
    const result = scoreProduct(input);
    const saved = await persistScore(deps.db, { productId, countryId: cid, result });
    if (saved.created) written++;
    if (result.status === "scored") scored++;
    else insufficient++;
  }
  const summary = { products: active.length, scored, insufficient, written };
  deps.logger.info("scoring finished", summary);
  return { ...summary, productIds: active.map((p) => p.id) };
}
