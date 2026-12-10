import type { INestApplication } from "@nestjs/common";
import request from "supertest";
import type pg from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { QUEUES, type QueueRegistry } from "../queues/queues.module.js";
import { createTestApp, integrationEnabled } from "./harness.js";

const PASSWORD = "correct horse battery";
const email = () => `an-${Date.now()}-${Math.random().toString(36).slice(2, 7)}@example.com`;

describe.skipIf(!integrationEnabled)("dashboard and market analytics (integration)", () => {
  let app: INestApplication;
  let pool: pg.Pool;
  let auth: { Authorization: string };
  let bd: string;
  const http = () => request(app.getHttpServer());

  beforeAll(async () => {
    ({ app, pool } = await createTestApp());
    await pool.query(
      `INSERT INTO countries (code, name, currency_code, currency_symbol, timezone, enabled) VALUES ('BD','Bangladesh','BDT','৳','Asia/Dhaka',true) ON CONFLICT (code) DO UPDATE SET enabled = true`,
    );
    bd = (await pool.query(`SELECT id FROM countries WHERE code='BD'`)).rows[0].id;
    await pool.query(
      `TRUNCATE products, keywords, trend_events, trend_metrics, forecasts, product_scores, marketplace_listings, seller_profiles, normalized_observations, raw_observations CASCADE`,
    );
    const res = await http()
      .post("/api/v1/auth/register")
      .send({ email: email(), password: PASSWORD, name: "A" })
      .expect(201);
    auth = { Authorization: `Bearer ${res.body.data.accessToken}` };
  });
  afterAll(async () => {
    const queues = app.get<QueueRegistry>(QUEUES);
    await Promise.all(
      [...queues.values()].map((q) => q.obliterate({ force: true }).catch(() => undefined)),
    );
    await app?.close();
    await pool?.end();
  });

  it("requires login", async () => {
    await http().get("/api/v1/dashboard/summary").expect(401);
    await http().get("/api/v1/keywords/00000000-0000-4000-8000-000000000000/series").expect(401);
  });

  it("returns an honest empty dashboard: counts of zero and empty lists, nothing invented", async () => {
    const d = (await http().get("/api/v1/dashboard/summary").set(auth).expect(200)).body.data;
    expect(d.products).toEqual({ tracked: 0, scored: 0, insufficientData: 0, notAnalysed: 0 });
    expect(d).toMatchObject({
      trendDistribution: {},
      spotlight: [],
      topOpportunities: [],
      currency: { code: "BDT" },
    });
    expect(d.listings.count).toBe(0);
    await http().get("/api/v1/dashboard/summary?country=ZZ").set(auth).expect(400);
  });

  let productId: string;
  let keywordId: string;
  it("aggregates stored analysis into the dashboard, series and market views", async () => {
    const p = await pool.query(
      `INSERT INTO products (canonical_name) VALUES ('Power bank'), ('Unscored thing') RETURNING id, canonical_name`,
    );
    productId = p.rows.find((r) => r.canonical_name === "Power bank").id;
    keywordId = (
      await pool.query(
        `INSERT INTO keywords (text, language, country_id) VALUES ('power bank','en',$1) RETURNING id`,
        [bd],
      )
    ).rows[0].id;
    await pool.query(`INSERT INTO product_keywords (product_id, keyword_id) VALUES ($1,$2)`, [
      productId,
      keywordId,
    ]);
    const src = (
      await pool.query(
        `INSERT INTO data_sources (key, name, kind, status) VALUES ('google_trends','Google Trends','dataset_import','enabled') ON CONFLICT (key) DO UPDATE SET status='enabled' RETURNING id`,
      )
    ).rows[0].id;
    for (let i = 0; i < 5; i++) {
      await pool.query(
        `INSERT INTO normalized_observations (data_source_id, country_id, keyword_id, product_id, metric, value, unit, observed_at, provenance, methodology, external_id) VALUES ($1,$2,$3,$4,'search_interest_index',$5,'relative_index_0_100',$6,'verified','relative index',$7)`,
        [
          src,
          bd,
          keywordId,
          productId,
          40 + i * 5,
          `2026-11-${String(1 + i * 7).padStart(2, "0")}`,
          `e${i}`,
        ],
      );
    }
    const sv = (
      await pool.query(
        `INSERT INTO score_versions (version, config, methodology, is_active) VALUES ('an-1','{}','m',true) ON CONFLICT (version) DO UPDATE SET is_active=true RETURNING id`,
      )
    ).rows[0].id;
    await pool.query(
      `INSERT INTO product_scores (product_id, country_id, score_version_id, status, demand_score, growth_score, competition_score, opportunity_score, confidence_score) VALUES ($1,$2,$3,'scored',60,70,30,75,80)`,
      [productId, bd, sv],
    );
    await pool.query(
      `INSERT INTO trend_events (product_id, keyword_id, country_id, metric, status, explanation, statistics, supporting_observation_ids) VALUES ($1,$2,$3,'search_interest_index','trending','grew',$4,'[]')`,
      [productId, keywordId, bd, JSON.stringify({ metrics: { growth_pct: 33 } })],
    );
    await pool.query(
      `INSERT INTO forecasts (product_id, keyword_id, country_id, metric, model, horizon_days, points, training_observations) VALUES ($1,$2,$3,'search_interest_index','ETS',7,'[{"date":"2026-12-10","value":70,"lower":60,"upper":80}]',5)`,
      [productId, keywordId, bd],
    );

    const d = (await http().get("/api/v1/dashboard/summary").set(auth).expect(200)).body.data;
    expect(d.products).toEqual({ tracked: 2, scored: 1, insufficientData: 0, notAnalysed: 1 });
    expect(d.trendDistribution).toEqual({ trending: 1 });
    expect(d.spotlight[0]).toMatchObject({
      keyword: "power bank",
      status: "trending",
      growthPct: 33,
    });
    expect(d.topOpportunities[0]).toMatchObject({
      name: "Power bank",
      opportunity: 75,
      provenance: "estimated",
    });
    expect(d.dataCoverage.find((s: { key: string }) => s.key === "google_trends")).toMatchObject({
      observations: 5,
    });

    const s = (await http().get(`/api/v1/keywords/${keywordId}/series`).set(auth).expect(200)).body
      .data;
    expect(s.points).toHaveLength(5);
    expect(s.points[0]).toMatchObject({
      date: "2026-11-01",
      value: 40,
      provenance: "verified",
      source: "google_trends",
    });
    expect(s).toMatchObject({
      unit: "relative_index_0_100",
      sources: ["google_trends"],
      trend: { status: "trending" },
    });
    expect(s.forecast.note).toMatch(/Not a sales forecast/);
    await http()
      .get(`/api/v1/keywords/${keywordId}/series?metric=Bad Metric`)
      .set(auth)
      .expect(400);
    await http()
      .get("/api/v1/keywords/00000000-0000-4000-8000-000000000000/series")
      .set(auth)
      .expect(404);
    const none = (
      await http()
        .get(`/api/v1/keywords/${keywordId}/series?metric=video_views`)
        .set(auth)
        .expect(200)
    ).body.data;
    expect(none.points).toEqual([]);
  });

  it("market view: no listings = missing; listings give price stats; mixed currencies are not combined", async () => {
    const empty = (await http().get(`/api/v1/products/${productId}/market`).set(auth).expect(200))
      .body.data;
    expect(empty).toMatchObject({ listingCount: 0, price: null, provenance: "missing" });

    const src = (
      await pool.query(
        `INSERT INTO data_sources (key, name, kind, status) VALUES ('daraz','Daraz','dataset_import','enabled') ON CONFLICT (key) DO UPDATE SET status='enabled' RETURNING id`,
      )
    ).rows[0].id;
    for (const [i, price] of [100, 200, 300].entries()) {
      const l = (
        await pool.query(
          `INSERT INTO marketplace_listings (data_source_id, product_id, external_id, title) VALUES ($1,$2,$3,'x') RETURNING id`,
          [src, productId, `L${i}`],
        )
      ).rows[0].id;
      await pool.query(
        `INSERT INTO price_observations (listing_id, price, currency, observed_at) VALUES ($1,$2,'BDT','2026-11-28')`,
        [l, price],
      );
    }
    const m = (await http().get(`/api/v1/products/${productId}/market`).set(auth).expect(200)).body
      .data;
    expect(m).toMatchObject({
      listingCount: 3,
      mixedCurrencies: false,
      provenance: "verified",
      price: { currency: "BDT", min: 100, median: 200, max: 300 },
    });
    expect(m.priceHistory).toEqual([
      { date: "2026-11-28", currency: "BDT", median: 200, listings: 3 },
    ]);

    const l = (
      await pool.query(
        `INSERT INTO marketplace_listings (data_source_id, product_id, external_id, title) VALUES ($1,$2,'L-usd','x') RETURNING id`,
        [src, productId],
      )
    ).rows[0].id;
    await pool.query(
      `INSERT INTO price_observations (listing_id, price, currency, observed_at) VALUES ($1,5,'USD','2026-11-28')`,
      [l],
    );
    const mixed = (await http().get(`/api/v1/products/${productId}/market`).set(auth).expect(200))
      .body.data;
    expect(mixed).toMatchObject({ mixedCurrencies: true, price: null });
    await http()
      .get("/api/v1/products/00000000-0000-4000-8000-000000000000/market")
      .set(auth)
      .expect(404);
  });

  it("filters the product list by scoring state and latest trend status", async () => {
    const ids = async (qs: string) =>
      (
        (await http().get(`/api/v1/products?country=BD&${qs}`).set(auth).expect(200)).body.data
          .items as { id: string }[]
      ).map((i) => i.id);
    expect(await ids("scored=true")).toEqual([productId]);
    expect(await ids("scored=false")).toHaveLength(1);
    expect(await ids("trend=trending")).toEqual([productId]);
    expect(await ids("trend=declining")).toEqual([]);
    // "rising" groups emerging, trending and viral; each item carries its strongest latest status.
    expect(await ids("trend=rising")).toEqual([productId]);
    const items = (await http().get("/api/v1/products?country=BD").set(auth).expect(200)).body.data
      .items as { id: string; trendStatus: string | null }[];
    expect(items.find((i) => i.id === productId)!.trendStatus).toBe("trending");
    expect(items.filter((i) => i.id !== productId).every((i) => i.trendStatus === null)).toBe(true);
    await http().get("/api/v1/products?country=BD&trend=hot").set(auth).expect(400);
    const page = (
      await http().get("/api/v1/products?country=BD&scored=false").set(auth).expect(200)
    ).body.data.meta;
    expect(page.total).toBe(1);
  });
});
