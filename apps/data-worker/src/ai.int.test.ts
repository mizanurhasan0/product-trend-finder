import { fileURLToPath } from "node:url";
import { AiError, type EmbeddingProvider, type LlmProvider } from "@gpi/ai";
import { createDb, createPool, retrieveEvidence, type Database } from "@gpi/db";
import { migrate } from "drizzle-orm/node-postgres/migrator";
import type pg from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { processEmbeddings, processReport, type AiDeps } from "./ai.js";
import { logger } from "./logger.js";
import { workerTestUrl } from "./test-db.js";

const url = workerTestUrl();

/** Test doubles (test code only): an LLM that cites the evidence it is given, and a deterministic embedder. */
function reportLlm(): LlmProvider {
  return {
    provider: "test",
    model: "test-model",
    async generate(req) {
      const user = req.messages.at(-1)!.content;
      const id = (kind: string) =>
        new RegExp(`<evidence id="(E\\d+)" kind="${kind}"`).exec(user)![1]!;
      return {
        data: req.schema.parse({
          title: "Power bank in Bangladesh",
          executiveSummary: "Search interest is at 80 on the relative index.",
          sections: [
            {
              heading: "Search demand",
              findings: [
                {
                  statement: "The latest relative index is 80.",
                  kind: "verified_fact",
                  evidenceIds: [id("series")],
                },
                {
                  statement: "About 5000 units sell monthly.",
                  kind: "verified_fact",
                  evidenceIds: [id("series")],
                },
              ],
            },
            {
              heading: "Marketplace",
              findings: [
                {
                  statement: "There are 3 listings.",
                  kind: "verified_fact",
                  evidenceIds: [id("market")],
                },
              ],
            },
          ],
          opportunities: [],
          risks: [
            { statement: "Few sellers so far.", kind: "insight", evidenceIds: [id("market")] },
          ],
          recommendations: [
            {
              body: "Test demand with small stock.",
              kind: "action",
              confidence: "low",
              evidenceIds: [id("market")],
            },
          ],
          missingData: ["Supplier prices"],
        }),
        usage: { inputTokens: 1000, outputTokens: 400 },
        model: "test-model",
      };
    },
  };
}

function embedder(): EmbeddingProvider & { calls: number } {
  const e = {
    provider: "test",
    model: "test-embed",
    dimensions: 1024,
    calls: 0,
    async embed(texts: string[]) {
      e.calls++;
      // Deterministic unit vectors: products containing "power" point one way, others another.
      const vectors = texts.map((t) => {
        const v = new Array(1024).fill(0);
        v[t.toLowerCase().includes("power") ? 0 : 1] = 1;
        return v;
      });
      return { vectors, model: "test-embed", dimensions: 1024, tokens: texts.length };
    },
  };
  return e;
}

describe.skipIf(!url)("AI report generation and embeddings (integration)", () => {
  let pool: pg.Pool;
  let db: Database;
  let bd: string;
  let userId: string;
  let productId: string;
  const job = <T>(data: T, attemptsMade = 0) => ({ data, attemptsMade, opts: { attempts: 3 } });
  const deps = (over: Partial<AiDeps> = {}): AiDeps => ({
    db,
    logger,
    llm: reportLlm(),
    embeddings: null,
    ...over,
  });
  const newReport = async () =>
    (
      await pool.query(
        `INSERT INTO ai_reports (user_id, country_id, kind, product_id, title) VALUES ($1,$2,'product',$3,'Product report') RETURNING id`,
        [userId, bd, productId],
      )
    ).rows[0].id as string;

  beforeAll(async () => {
    pool = createPool(url!, 4);
    db = createDb(pool);
    await migrate(db, {
      migrationsFolder: fileURLToPath(new URL("../../../packages/db/drizzle", import.meta.url)),
    });
    await pool.query(
      `TRUNCATE raw_observations, normalized_observations, marketplace_listings, seller_profiles, keywords, products, trend_events, product_scores, ai_reports, embeddings, usage_records CASCADE`,
    );
    await pool.query(
      `INSERT INTO countries (code, name, currency_code, currency_symbol, timezone, enabled) VALUES ('BD','Bangladesh','BDT','৳','Asia/Dhaka',true) ON CONFLICT (code) DO NOTHING`,
    );
    bd = (await pool.query(`SELECT id FROM countries WHERE code='BD'`)).rows[0].id;
    userId = (
      await pool.query(
        `INSERT INTO users (email, password_hash, name) VALUES ($1,'x','W') ON CONFLICT (email) DO UPDATE SET name='W' RETURNING id`,
        ["worker-ai@example.com"],
      )
    ).rows[0].id;
    productId = (
      await pool.query(`INSERT INTO products (canonical_name) VALUES ('Power bank') RETURNING id`)
    ).rows[0].id;
    await pool.query(`INSERT INTO products (canonical_name) VALUES ('Rice cooker')`);
    const kw = (
      await pool.query(
        `INSERT INTO keywords (text, language, country_id) VALUES ('power bank','en',$1) RETURNING id`,
        [bd],
      )
    ).rows[0].id;
    await pool.query(`INSERT INTO product_keywords (product_id, keyword_id) VALUES ($1,$2)`, [
      productId,
      kw,
    ]);
    const trends = (
      await pool.query(
        `INSERT INTO data_sources (key, name, kind, status) VALUES ('google_trends','Google Trends','dataset_import','enabled') ON CONFLICT (key) DO UPDATE SET status='enabled' RETURNING id`,
      )
    ).rows[0].id;
    for (const [i, v] of [60, 70, 80].entries())
      await pool.query(
        `INSERT INTO normalized_observations (data_source_id, country_id, keyword_id, product_id, metric, value, unit, observed_at, provenance, methodology, external_id) VALUES ($1,$2,$3,$4,'search_interest_index',$5,'relative_index_0_100',$6,'verified','m',$7)`,
        [trends, bd, kw, productId, v, new Date(Date.now() - (3 - i) * 7 * 86_400_000), `w${i}`],
      );
    const daraz = (
      await pool.query(
        `INSERT INTO data_sources (key, name, kind, status) VALUES ('daraz','Daraz','dataset_import','enabled') ON CONFLICT (key) DO UPDATE SET status='enabled' RETURNING id`,
      )
    ).rows[0].id;
    for (const [i, price] of [900, 1000, 1100].entries()) {
      const l = (
        await pool.query(
          `INSERT INTO marketplace_listings (data_source_id, product_id, external_id, title) VALUES ($1,$2,$3,'pb') RETURNING id`,
          [daraz, productId, `pb-${i}`],
        )
      ).rows[0].id;
      await pool.query(
        `INSERT INTO price_observations (listing_id, price, currency, observed_at) VALUES ($1,$2,'BDT',now())`,
        [l, price],
      );
    }
  });
  afterAll(async () => pool?.end());

  it("generates a grounded report with recommendations, source references, limitations and usage", async () => {
    const id = await newReport();
    const res = await processReport(deps(), job({ reportId: id }));
    expect(res).toMatchObject({ completed: id, removedStatements: 1 });
    const r = (await pool.query(`SELECT * FROM ai_reports WHERE id=$1`, [id])).rows[0];
    expect(r.status).toBe("completed");
    expect(r.model).toBe("test-model");
    expect(r.content.sections[0].findings).toHaveLength(1);
    expect(r.content.sections[0].findings[0]).toMatchObject({ provenance: "verified" });
    expect(r.content.evidence.length).toBeGreaterThan(3);
    expect(r.limitations.join(" ")).toMatch(/5000/);
    expect(r.methodology).toMatch(/1 removed/);
    expect(r.period_start).not.toBeNull();
    const recs = (await pool.query(`SELECT * FROM ai_recommendations WHERE report_id=$1`, [id]))
      .rows;
    expect(recs).toEqual([
      expect.objectContaining({ confidence_level: "low", provenance: "ai_generated" }),
    ]);
    const refs = (
      await pool.query(`SELECT * FROM source_references WHERE report_id=$1 ORDER BY sort_order`, [
        id,
      ])
    ).rows;
    expect(refs.length).toBe(2);
    expect(refs.some((x) => x.observation_id !== null && x.data_source_id !== null)).toBe(true);
    const usage = (
      await pool.query(`SELECT quantity FROM usage_records WHERE user_id=$1`, [userId])
    ).rows;
    expect(usage.map((u) => Number(u.quantity))).toEqual([1400]);
    // Re-running a completed report is a no-op.
    expect(await processReport(deps(), job({ reportId: id }))).toEqual({
      skipped: "already completed",
    });
  });

  it("fails honestly without AI, retries transient errors and fails on the last attempt", async () => {
    const a = await newReport();
    await processReport(deps({ llm: null }), job({ reportId: a }));
    expect(
      (await pool.query(`SELECT status, error FROM ai_reports WHERE id=$1`, [a])).rows[0],
    ).toMatchObject({
      status: "failed",
      error: expect.stringMatching(/not configured/),
    });
    const flaky: LlmProvider = {
      provider: "test",
      model: "m",
      generate: async () => {
        throw new AiError("rate_limited", "slow down");
      },
    };
    const b = await newReport();
    await expect(processReport(deps({ llm: flaky }), job({ reportId: b }, 0))).rejects.toThrow(
      "slow down",
    );
    await processReport(deps({ llm: flaky }), job({ reportId: b }, 2));
    expect(
      (await pool.query(`SELECT status FROM ai_reports WHERE id=$1`, [b])).rows[0].status,
    ).toBe("failed");
  });

  it("embeds changed products only and uses them for semantic retrieval", async () => {
    const e = embedder();
    const ids = (await pool.query(`SELECT id FROM products`)).rows.map((r) => r.id as string);
    expect(
      await processEmbeddings(
        deps({ embeddings: e }),
        job({ ownerType: "product" as const, ownerIds: ids }),
      ),
    ).toMatchObject({ embedded: 2 });
    expect(
      await processEmbeddings(
        deps({ embeddings: e }),
        job({ ownerType: "product" as const, ownerIds: ids }),
      ),
    ).toMatchObject({ embedded: 0, unchanged: 2 });
    await pool.query(`UPDATE products SET name_bn='পাওয়ার ব্যাংক' WHERE id=$1`, [productId]);
    expect(
      await processEmbeddings(
        deps({ embeddings: e }),
        job({ ownerType: "product" as const, ownerIds: ids }),
      ),
    ).toMatchObject({ embedded: 1 });
    expect(
      await processEmbeddings(deps(), job({ ownerType: "product" as const, ownerIds: ids })),
    ).toEqual({ skipped: "embeddings disabled" });

    const q = new Array(1024).fill(0);
    q[0] = 1;
    const r = await retrieveEvidence(db, {
      countryId: bd,
      countryCode: "BD",
      userId,
      terms: [],
      intent: "product_lookup",
      queryVector: { model: "test-embed", vector: q },
      maxProducts: 1,
    });
    expect(r.productIds).toEqual([productId]);
  });
});
