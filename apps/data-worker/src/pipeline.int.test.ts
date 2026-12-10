import { randomBytes } from "node:crypto";
import { fileURLToPath } from "node:url";
import { HttpClient, InMemoryQuotaTracker, createConnector, getProfile } from "@gpi/connectors";
import { CREDENTIAL_KEY_VERSION, encryptJson } from "@gpi/config";
import {
  collectionJobs,
  createDb,
  createPool,
  dataSources,
  keywords,
  marketplaceListings,
  priceObservations,
  rawObservations,
  sourceCredentials,
  storeRawObservations,
  type Database,
} from "@gpi/db";
import { UnrecoverableError } from "bullmq";
import { eq, sql } from "drizzle-orm";
import { migrate } from "drizzle-orm/node-postgres/migrator";
import type pg from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { logger } from "./logger.js";
import { processCollection, processNormalization, type WorkerDeps } from "./processors.js";

import { workerTestUrl } from "./test-db.js";

const url = workerTestUrl();

const SEARCH = { items: [{ id: { videoId: "vid1" } }, { id: { videoId: "vid2" } }] };
const VIDEOS = {
  items: [
    {
      id: "vid1",
      snippet: {
        publishedAt: "2026-11-01T00:00:00Z",
        channelId: "c1",
        title: "Power bank",
        channelTitle: "A",
      },
      statistics: { viewCount: "500", likeCount: "20" },
    },
    {
      id: "vid2",
      snippet: { publishedAt: "2026-11-02T00:00:00Z", channelId: "c2", title: "Other" },
      statistics: { viewCount: "70", commentCount: "2" },
    },
  ],
};

describe.skipIf(!url)("collection and normalization pipeline (integration)", () => {
  let pool: pg.Pool;
  let db: Database;
  const key = randomBytes(32);
  const queued: {
    queue: string;
    data: { sourceKey: string; rawObservationIds: string[] };
    jobId: string;
  }[] = [];
  let fetchCalls = 0;

  const deps = (): WorkerDeps => ({
    db,
    logger,
    quota: new InMemoryQuotaTracker(),
    encryptionKey: key,
    async enqueue(queue, _name, data, jobId) {
      queued.push({ queue, data: data as never, jobId });
    },
    createConnector: (k, ctx) =>
      createConnector(k, {
        ...ctx,
        http: new HttpClient({
          sleep: async () => {},
          fetch: (async (u: string) => {
            fetchCalls++;
            return new Response(JSON.stringify(u.includes("/search?") ? SEARCH : VIDEOS));
          }) as unknown as typeof fetch,
        }),
      }),
  });
  const job = <T>(data: T, attemptsMade = 0, attempts = 3) => ({
    data,
    attemptsMade,
    opts: { attempts },
  });

  async function setSource(status: "enabled" | "disabled", withCredentials: boolean) {
    await db.delete(dataSources).where(eq(dataSources.key, "youtube"));
    const [s] = await db
      .insert(dataSources)
      .values({ key: "youtube", name: "YouTube", kind: "api", status })
      .returning();
    if (withCredentials)
      await db.insert(sourceCredentials).values({
        dataSourceId: s!.id,
        label: "default",
        encryptedPayload: encryptJson({ apiKey: "TEST-KEY" }, key),
        keyVersion: CREDENTIAL_KEY_VERSION,
      });
    return s!;
  }

  beforeAll(async () => {
    pool = createPool(url!, 4);
    db = createDb(pool);
    await migrate(db, {
      migrationsFolder: fileURLToPath(new URL("../../../packages/db/drizzle", import.meta.url)),
    });
    await pool.query(
      `INSERT INTO countries (code, name, currency_code, currency_symbol, timezone, enabled) VALUES ('BD','Bangladesh','BDT','৳','Asia/Dhaka',true) ON CONFLICT (code) DO NOTHING`,
    );
    await pool.query(
      `TRUNCATE raw_observations, normalized_observations, collection_jobs, marketplace_listings, seller_profiles, keywords CASCADE`,
    );
  });
  afterAll(async () => {
    await pool?.end();
  });

  it("collects from a (mocked) YouTube API, stores raw payloads, and normalizes idempotently", async () => {
    const source = await setSource("enabled", true);
    const [cj] = await db
      .insert(collectionJobs)
      .values({ dataSourceId: source.id, queue: "youtube-collection" })
      .returning();

    const out = await processCollection(
      deps(),
      job({
        collectionJobId: cj!.id,
        sourceKey: "youtube",
        country: "BD",
        keywords: ["power bank", "পাওয়ার ব্যাংক"],
      }),
    );
    expect(out.stored).toBe(4); // 2 videos x 2 keywords: same video under different keywords is a distinct observation
    expect(fetchCalls).toBe(4); // search+videos per keyword

    const [done] = await db.select().from(collectionJobs).where(eq(collectionJobs.id, cj!.id));
    expect(done).toMatchObject({ status: "succeeded", itemsCollected: 4 });
    expect(queued.at(-1)).toMatchObject({
      queue: "product-normalization",
      jobId: `norm-${cj!.id}-0`,
    });

    const normJob = queued.filter((q) => q.queue === "product-normalization").at(-1)!;
    const norm = await processNormalization(deps(), job(normJob.data));
    // A successful normalization requests a (debounced) trend analysis for the country.
    expect(queued.at(-1)).toMatchObject({ queue: "trend-detection", data: { country: "BD" } });
    expect(norm.rawProcessed).toBe(4);
    expect(norm.failures).toBe(0);
    const count = async () =>
      Number((await pool.query("SELECT count(*) FROM normalized_observations")).rows[0].count);
    const first = await count();
    expect(first).toBe(8); // per keyword: vid1 views+likes, vid2 views+comments (absent likes are not zero-filled)
    const zeroLikes = await pool.query(
      "SELECT 1 FROM normalized_observations WHERE metric='video_likes' AND value = 0",
    );
    expect(zeroLikes.rowCount).toBe(0);

    await processNormalization(deps(), job(normJob.data)); // re-run
    expect(await count()).toBe(first);

    const kws = await db.select().from(keywords);
    expect(kws.map((k) => `${k.language}:${k.text}`).sort()).toEqual([
      "bn:পাওয়ার ব্যাংক",
      "en:power bank",
    ]);
    const sample = await pool.query(
      "SELECT provenance, methodology, attribution, dimensions FROM normalized_observations LIMIT 1",
    );
    expect(sample.rows[0].provenance).toBe("verified");
    expect(sample.rows[0].attribution.source).toMatch(/YouTube/);
    expect(sample.rows[0].dimensions.videoId).toBeTruthy();
  });

  it("deduplicates raw payloads on a repeated, unchanged collection", async () => {
    const source = await setSource("enabled", true);
    const run = () =>
      processCollection(
        deps(),
        job({ sourceKey: "youtube", country: "BD", keywords: ["dup test"] }),
      ); // no row: scheduler-style
    expect((await run()).stored).toBe(2);
    const again = await run();
    expect(again).toEqual({ stored: 0, duplicates: 2 });
    const jobs = await db
      .select()
      .from(collectionJobs)
      .where(eq(collectionJobs.dataSourceId, source.id));
    expect(jobs.length).toBe(2); // processor created its own rows
  });

  it("fails permanently (no retries) when credentials or enablement are missing", async () => {
    await setSource("enabled", false);
    const [s] = await db.select().from(dataSources).where(eq(dataSources.key, "youtube"));
    const [cj] = await db
      .insert(collectionJobs)
      .values({ dataSourceId: s!.id, queue: "youtube-collection" })
      .returning();
    await expect(
      processCollection(
        deps(),
        job({ collectionJobId: cj!.id, sourceKey: "youtube", country: "BD", keywords: ["x"] }),
      ),
    ).rejects.toBeInstanceOf(UnrecoverableError);
    const [row] = await db.select().from(collectionJobs).where(eq(collectionJobs.id, cj!.id));
    expect(row).toMatchObject({ status: "failed" });
    expect(row!.error).toMatch(/apiKey/);

    await setSource("disabled", true);
    await expect(
      processCollection(deps(), job({ sourceKey: "youtube", country: "BD", keywords: ["x"] })),
    ).rejects.toThrow(/disabled/);
  });

  it("keeps retryable failures queued until the last attempt, then marks them failed", async () => {
    const source = await setSource("enabled", true);
    const flaky: WorkerDeps = {
      ...deps(),
      createConnector: () => {
        throw new Error("network down");
      },
    };
    const [cj] = await db
      .insert(collectionJobs)
      .values({ dataSourceId: source.id, queue: "youtube-collection" })
      .returning();
    const data = { collectionJobId: cj!.id, sourceKey: "youtube", country: "BD", keywords: ["x"] };
    await expect(processCollection(flaky, job(data, 0, 3))).rejects.toThrow("network down");
    expect(
      (await db.select().from(collectionJobs).where(eq(collectionJobs.id, cj!.id)))[0]!.status,
    ).toBe("queued");
    await expect(processCollection(flaky, job(data, 2, 3))).rejects.toThrow("network down");
    expect(
      (await db.select().from(collectionJobs).where(eq(collectionJobs.id, cj!.id)))[0]!.status,
    ).toBe("failed");
  });

  it("imports Daraz listing snapshots into raw storage, listings, sellers and price history", async () => {
    await db.delete(dataSources).where(eq(dataSources.key, "daraz"));
    const [s] = await db
      .insert(dataSources)
      .values({ key: "daraz", name: "Daraz", kind: "dataset_import", status: "enabled" })
      .returning();
    const csv =
      "listing_id,title,price,observed_at,seller_name\nL1,Power bank,1250,2026-11-01,Shop A\nL1,Power bank,1199,2026-11-08,Shop A\n";
    const parsed = getProfile("daraz_listings")!.parse({
      content: csv,
      format: "csv",
      countryCode: "BD",
      fileName: "a.csv",
    });
    const stored = await storeRawObservations(db, { dataSourceId: s!.id, records: parsed.records });
    expect(stored.insertedIds).toHaveLength(2);
    expect(
      (await storeRawObservations(db, { dataSourceId: s!.id, records: parsed.records })).duplicates,
    ).toBe(2); // re-upload adds nothing

    await processNormalization(
      deps(),
      job({ sourceKey: "daraz", rawObservationIds: stored.insertedIds }),
    );
    expect((await db.select().from(marketplaceListings)).length).toBe(1);
    const prices = await db.select().from(priceObservations).orderBy(priceObservations.observedAt);
    expect(prices.map((p) => p.price)).toEqual(["1250.00", "1199.00"]);
    const raw = await db
      .select({ n: sql<number>`count(*)::int` })
      .from(rawObservations)
      .where(eq(rawObservations.dataSourceId, s!.id));
    expect(raw[0]!.n).toBe(2);
  });

  it("refuses to store raw data for an unknown country", async () => {
    const [s] = await db.select().from(dataSources).where(eq(dataSources.key, "daraz"));
    await expect(
      storeRawObservations(db, {
        dataSourceId: s!.id,
        records: [{ payload: { x: 1 }, collectedAt: new Date(), countryCode: "QQ" }],
      }),
    ).rejects.toThrow(/Unknown country/);
  });
});
