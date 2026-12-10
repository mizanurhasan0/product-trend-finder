import { fileURLToPath } from "node:url";
import { InMemoryQuotaTracker, getProfile } from "@gpi/connectors";
import {
  countries,
  createDb,
  createPool,
  dataSources,
  forecasts,
  keywords,
  linkProductKeywords,
  marketplaceListings,
  normalizeRawObservations,
  normalizedObservations,
  priceObservations,
  productScores,
  products,
  sellerProfiles,
  storeRawObservations,
  trendEvents,
  trendMetrics,
  type Database,
  type TrendAnalysis,
} from "@gpi/db";
import { eq, sql } from "drizzle-orm";
import { migrate } from "drizzle-orm/node-postgres/migrator";
import type pg from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { AnalyticsClient } from "./analytics-client.js";
import { processScoring, processTrendDetection, type AnalysisDeps } from "./analysis.js";
import { logger } from "./logger.js";
import { workerTestUrl } from "./test-db.js";

const url = workerTestUrl();
const NOW = new Date("2026-12-01T00:00:00Z");

/** Deterministic stand-in for the Python engine (which has its own test-suite and a live run). */
const fakeEngine = (calls: { n: number }): AnalyticsClient => ({
  async analyze({ series }) {
    calls.n++;
    const last = series.at(-1)!;
    const recent = series.slice(-8);
    const mean = recent.reduce((a, p) => a + p.value, 0) / recent.length;
    return {
      rules_version: "test-rules",
      status: "trending",
      rule: "sustained_growth_high_level",
      reasons: ["Recent mean grew 40%."],
      metrics: {
        n: series.length,
        frequency: "weekly",
        coverage: 1,
        first_date: series[0]!.date,
        last_date: last.date,
        recent_mean: mean,
        growth_pct: 40,
        sma_long: mean,
        z_latest: 0.5,
      },
      anomalies: [],
      supporting: {
        recent_window: recent.map((p) => p.date),
        trend_window: series.slice(-12).map((p) => p.date),
      },
      forecast: {
        model: "ETS(A,Ad,N)",
        interval: "80%",
        points: [
          { date: "2026-12-06", value: 70, lower: 60, upper: 80 },
          { date: "2026-12-13", value: 72, lower: 60, upper: 84 },
        ],
      },
      forecast_reason: "ok",
    } satisfies TrendAnalysis;
  },
});

function weeklyCsv(keyword: string, weeks: number, base: number): string {
  const end = Date.parse("2026-11-29T00:00:00Z");
  const rows = Array.from({ length: weeks }, (_, i) => {
    const d = new Date(end - (weeks - 1 - i) * 7 * 86_400_000).toISOString().slice(0, 10);
    return `${d},${base + i}`;
  });
  return `Category: All categories\n\nWeek,${keyword}: (Bangladesh)\n${rows.join("\n")}\n`;
}

describe.skipIf(!url)("trend detection and scoring (integration)", () => {
  let pool: pg.Pool;
  let db: Database;
  let bd: string;
  let trendsSource: string;
  let darazSource: string;
  const queued: { queue: string; data: unknown; jobId: string }[] = [];
  const calls = { n: 0 };
  const deps = (engine: AnalyticsClient = fakeEngine(calls)): AnalysisDeps => ({
    db,
    logger,
    analytics: engine,
    now: () => NOW,
    async enqueue(queue, _n, data, jobId) {
      queued.push({ queue, data, jobId });
    },
  });
  const job = <T>(data: T) => ({ data, attemptsMade: 0, opts: { attempts: 3 } });

  async function importTrends(keyword: string, weeks: number, base: number) {
    const profile = getProfile("google_trends_export")!;
    const parsed = profile.parse({
      content: weeklyCsv(keyword, weeks, base),
      format: "csv",
      countryCode: "BD",
    });
    const { insertedIds } = await storeRawObservations(db, {
      dataSourceId: trendsSource,
      records: parsed.records,
    });
    await normalizeRawObservations(db, {
      sourceKey: "google_trends",
      rawObservationIds: insertedIds,
      quota: new InMemoryQuotaTracker(),
    });
  }

  async function addListings(titlePrefix: string, count: number, sellers: number) {
    for (let i = 0; i < count; i++) {
      const [seller] = await db
        .insert(sellerProfiles)
        .values({
          dataSourceId: darazSource,
          externalId: `s-${titlePrefix}-${i % sellers}`,
          name: `Seller ${i % sellers}`,
        })
        .onConflictDoUpdate({
          target: [sellerProfiles.dataSourceId, sellerProfiles.externalId],
          set: { name: `Seller ${i % sellers}` },
        })
        .returning();
      const [l] = await db
        .insert(marketplaceListings)
        .values({
          dataSourceId: darazSource,
          sellerId: seller!.id,
          externalId: `${titlePrefix}-${i}`,
          title: `${titlePrefix} model ${i}`,
        })
        .returning();
      await db.insert(priceObservations).values({
        listingId: l!.id,
        price: String(900 + i),
        currency: "BDT",
        observedAt: new Date("2026-11-28T00:00:00Z"),
      });
    }
  }

  beforeAll(async () => {
    pool = createPool(url!, 4);
    db = createDb(pool);
    await migrate(db, {
      migrationsFolder: fileURLToPath(new URL("../../../packages/db/drizzle", import.meta.url)),
    });
    await pool.query(
      `TRUNCATE raw_observations, normalized_observations, collection_jobs, marketplace_listings, seller_profiles, keywords, products, trend_events, trend_metrics, forecasts, product_scores CASCADE`,
    );
    await pool.query(
      `INSERT INTO countries (code, name, currency_code, currency_symbol, timezone, enabled) VALUES ('BD','Bangladesh','BDT','৳','Asia/Dhaka',true) ON CONFLICT (code) DO NOTHING`,
    );
    [{ id: bd }] = (await db
      .select({ id: countries.id })
      .from(countries)
      .where(eq(countries.code, "BD"))) as [{ id: string }];
    for (const [key, name, kind] of [
      ["google_trends", "Google Trends", "dataset_import"],
      ["daraz", "Daraz", "dataset_import"],
    ] as const) {
      await db
        .insert(dataSources)
        .values({ key, name, kind, status: "enabled" })
        .onConflictDoUpdate({ target: dataSources.key, set: { status: "enabled" } });
    }
    const rows = await db.select().from(dataSources);
    trendsSource = rows.find((r) => r.key === "google_trends")!.id;
    darazSource = rows.find((r) => r.key === "daraz")!.id;
  });
  afterAll(async () => {
    await pool?.end();
  });

  it("analyses linked keyword series, stores explanations/metrics/forecasts, and is idempotent", async () => {
    const [pb] = await db.insert(products).values({ canonicalName: "Power bank" }).returning();
    await linkProductKeywords(db, {
      productId: pb!.id,
      countryId: bd,
      keywords: [{ text: "Power Bank" }],
    }); // canonicalised to lower case
    await importTrends("power bank", 40, 30);
    expect((await db.select().from(keywords)).map((k) => k.text)).toEqual(["power bank"]); // one keyword, not two spellings

    const first = await processTrendDetection(deps(), job({ country: "BD" }));
    expect(first).toMatchObject({
      series: 1,
      changed: 1,
      failed: 0,
      observationsLinked: 0, // already linked while normalizing
      scoringQueued: true,
    });
    expect(queued.at(-1)).toMatchObject({ queue: "scoring" });

    const [ev] = await db.select().from(trendEvents);
    expect(ev).toMatchObject({
      status: "trending",
      metric: "search_interest_index",
      rulesVersion: "test-rules",
      productId: pb!.id,
    });
    expect(ev!.supportingObservationIds).toHaveLength(12);
    expect(ev!.explanation).toMatch(/grew 40%/);
    expect(await db.select().from(trendMetrics)).toHaveLength(1);
    expect(await db.select().from(forecasts)).toHaveLength(1);
    expect(
      await db
        .select()
        .from(normalizedObservations)
        .where(sql`product_id is null`),
    ).toHaveLength(0);

    const second = await processTrendDetection(deps(), job({ country: "BD" }));
    expect(second.changed).toBe(0);
    expect(await db.select().from(trendEvents)).toHaveLength(1);
    expect(await db.select().from(forecasts)).toHaveLength(1);

    await importTrends("power bank", 41, 30); // one more week of data -> new analysis
    const third = await processTrendDetection(deps(), job({ country: "BD", thenScore: false }));
    expect(third).toMatchObject({ changed: 1, scoringQueued: false });
  });

  it("scores only from real evidence: no listings -> opportunity not computed; with listings -> scored; unchanged -> no new row", async () => {
    const [pb] = await db.select().from(products);
    const noListings = await processScoring(deps(), job({ country: "BD" }));
    expect(noListings).toMatchObject({ products: 1, scored: 0, insufficient: 1, written: 1 });
    const [s1] = await db.select().from(productScores);
    expect(s1).toMatchObject({
      status: "insufficient_data",
      opportunityScore: null,
      competitionScore: null,
    });
    expect(Number(s1!.demandScore)).toBeGreaterThan(0); // demand IS evidenced, so it is kept
    expect(s1!.opportunityScore).toBeNull();

    await addListings("power bank", 30, 10);
    const matched = await processTrendDetection(deps(), job({ country: "BD", thenScore: false }));
    expect(matched.listingsLinked).toBe(30);
    expect(
      await db.select().from(marketplaceListings).where(eq(marketplaceListings.productId, pb!.id)),
    ).toHaveLength(30);

    const withListings = await processScoring(deps(), job({ country: "BD" }));
    expect(withListings).toMatchObject({ scored: 1, insufficient: 0, written: 1 });
    const latest = (
      await db
        .select()
        .from(productScores)
        .orderBy(sql`computed_at desc`)
        .limit(1)
    )[0]!;
    expect(latest.status).toBe("scored");
    expect(Number(latest.opportunityScore)).toBeGreaterThan(0);
    const methodology = latest.methodology as { missing: string[]; weightCoverage: number };
    expect(methodology.missing).toEqual(["unit_cost"]);
    expect(methodology.weightCoverage).toBeCloseTo(0.8, 5);

    const again = await processScoring(deps(), job({ country: "BD" }));
    expect(again.written).toBe(0);
    expect(await db.select().from(productScores)).toHaveLength(2);
  });

  it("never guesses: a keyword shared by two products links nothing, ambiguous listings stay unlinked", async () => {
    const [a] = await db.insert(products).values({ canonicalName: "Gadget A" }).returning();
    const [b] = await db.insert(products).values({ canonicalName: "Gadget B" }).returning();
    for (const p of [a!, b!])
      await linkProductKeywords(db, {
        productId: p.id,
        countryId: bd,
        keywords: [{ text: "smart gadget" }],
      });
    await importTrends("smart gadget", 20, 10);
    await addListings("smart gadget", 5, 2);
    const r = await processTrendDetection(deps(), job({ country: "BD", thenScore: false }));
    expect(r.ambiguousListings).toBe(5);
    const [kw] = await db.select().from(keywords).where(eq(keywords.text, "smart gadget"));
    expect(
      await db
        .select()
        .from(normalizedObservations)
        .where(sql`keyword_id = ${kw!.id} and product_id is not null`),
    ).toHaveLength(0);
    const [ev] = await db.select().from(trendEvents).where(eq(trendEvents.keywordId, kw!.id));
    expect(ev!.productId).toBeNull();
    // Both products still get scores from the shared keyword's evidence, each computed independently.
    const s = await processScoring(deps(), job({ country: "BD", productIds: [a!.id, b!.id] }));
    expect(s.products).toBe(2);
  });

  it("back-links earlier observations when a keyword is attached to a product later", async () => {
    await importTrends("solar lamp", 12, 20); // collected before any product claims the keyword
    const [kw] = await db.select().from(keywords).where(eq(keywords.text, "solar lamp"));
    expect(
      await db
        .select()
        .from(normalizedObservations)
        .where(sql`keyword_id = ${kw!.id} and product_id is not null`),
    ).toHaveLength(0);
    const [p] = await db.insert(products).values({ canonicalName: "Solar lamp" }).returning();
    await linkProductKeywords(db, {
      productId: p!.id,
      countryId: bd,
      keywords: [{ text: "solar lamp" }],
    });
    const r = await processTrendDetection(deps(), job({ country: "BD", thenScore: false }));
    expect(r.observationsLinked).toBe(12);
  });

  it("records insufficient data honestly and retries the job when the engine is down", async () => {
    const [c] = await db
      .insert(products)
      .values({ canonicalName: "Brand new product" })
      .returning();
    await linkProductKeywords(db, {
      productId: c!.id,
      countryId: bd,
      keywords: [{ text: "brand new thing" }],
    });
    const noData = await processScoring(deps(), job({ country: "BD", productIds: [c!.id] }));
    expect(noData).toMatchObject({ scored: 0, insufficient: 1 });
    const [row] = await db.select().from(productScores).where(eq(productScores.productId, c!.id));
    expect(row).toMatchObject({
      status: "insufficient_data",
      demandScore: null,
      growthScore: null,
      opportunityScore: null,
      confidenceScore: null,
    });

    const down: AnalyticsClient = {
      analyze: async () => {
        throw new Error("connect ECONNREFUSED");
      },
    };
    await expect(processTrendDetection(deps(down), job({ country: "BD" }))).rejects.toThrow(
      /analytics engine reachable/,
    );
    await expect(processScoring(deps(), job({ country: "QQ" }))).rejects.toThrow(/Unknown country/);
  });
});
