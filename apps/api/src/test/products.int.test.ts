import type { INestApplication } from "@nestjs/common";
import request from "supertest";
import type pg from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { QUEUES, type QueueRegistry } from "../queues/queues.module.js";
import { createTestApp, integrationEnabled } from "./harness.js";

const PASSWORD = "correct horse battery";
const email = (t: string) =>
  `${t}-${Date.now()}-${Math.random().toString(36).slice(2, 7)}@example.com`;

describe.skipIf(!integrationEnabled)("products, trends and scores (integration)", () => {
  let app: INestApplication;
  let pool: pg.Pool;
  let admin: { Authorization: string };
  let user: { Authorization: string };
  let bdId: string;
  const http = () => request(app.getHttpServer());

  beforeAll(async () => {
    ({ app, pool } = await createTestApp());
    await pool.query(
      `INSERT INTO countries (code, name, currency_code, currency_symbol, timezone, enabled) VALUES ('BD','Bangladesh','BDT','৳','Asia/Dhaka',true) ON CONFLICT (code) DO UPDATE SET enabled = true`,
    );
    bdId = (await pool.query(`SELECT id FROM countries WHERE code='BD'`)).rows[0].id;
    await pool.query(
      `TRUNCATE products, keywords, trend_events, trend_metrics, forecasts, product_scores CASCADE`,
    );
    const a = email("adm");
    await http()
      .post("/api/v1/auth/register")
      .send({ email: a, password: PASSWORD, name: "A" })
      .expect(201);
    await pool.query(
      `INSERT INTO user_roles (user_id, role_id) SELECT u.id, r.id FROM users u, roles r WHERE u.email=$1 AND r.name='admin'`,
      [a],
    );
    admin = {
      Authorization: `Bearer ${(await http().post("/api/v1/auth/login").send({ email: a, password: PASSWORD }).expect(200)).body.data.accessToken}`,
    };
    user = {
      Authorization: `Bearer ${
        (
          await http()
            .post("/api/v1/auth/register")
            .send({ email: email("usr"), password: PASSWORD, name: "U" })
            .expect(201)
        ).body.data.accessToken
      }`,
    };
  });
  afterAll(async () => {
    const queues = app.get<QueueRegistry>(QUEUES);
    await Promise.all(
      [...queues.values()].map((q) => q.obliterate({ force: true }).catch(() => undefined)),
    );
    await app?.close();
    await pool?.end();
  });

  it("requires login to read and catalog:manage to write", async () => {
    await http().get("/api/v1/products").expect(401);
    await http().get("/api/v1/trends").expect(401);
    await http().get("/api/v1/products").set(user).expect(200);
    await http().post("/api/v1/products").set(user).send({ canonicalName: "X" }).expect(403);
    await http().post("/api/v1/analysis/run").set(user).send({ country: "BD" }).expect(403);
  });

  let powerBank: string;
  let phoneCase: string;

  it("creates products with country-scoped keywords, rejects bad input and duplicates, and queues analysis", async () => {
    await http()
      .post("/api/v1/products")
      .set(admin)
      .send({ canonicalName: "Bad", keywords: [{ text: "x" }] })
      .expect(400); // no country
    const res = await http()
      .post("/api/v1/products")
      .set(admin)
      .send({
        canonicalName: "Power bank",
        nameBn: "পাওয়ার ব্যাংক",
        countryCode: "bd",
        keywords: [{ text: "Power Bank" }, { text: "পাওয়ার ব্যাংক" }],
      })
      .expect(201);
    powerBank = res.body.data.id;
    await http()
      .post("/api/v1/products")
      .set(admin)
      .send({ canonicalName: "POWER BANK" })
      .expect(409); // case-insensitive duplicate, even without a category
    const other = await http()
      .post("/api/v1/products")
      .set(admin)
      .send({ canonicalName: "Phone case" })
      .expect(201);
    phoneCase = other.body.data.id;

    const kws = await pool.query(`SELECT text, language FROM keywords ORDER BY text`);
    expect(kws.rows).toEqual([
      { text: "power bank", language: "en" },
      { text: "পাওয়ার ব্যাংক", language: "bn" },
    ]);
    const queues = app.get<QueueRegistry>(QUEUES);
    expect(
      await queues.get("trend-detection")!.getJobCounts("waiting", "delayed", "active"),
    ).toMatchObject({});
    const jobs = await queues.get("trend-detection")!.getJobs(["waiting", "delayed", "active"]);
    expect(jobs.some((j) => j.data.country === "BD")).toBe(true);
    await http()
      .post("/api/v1/products")
      .set(admin)
      .send({ canonicalName: "Z", categoryId: "00000000-0000-4000-8000-000000000000" })
      .expect(400);
  });

  it("lists unscored products as 'not analysed' (null), never as zeros", async () => {
    const res = await http().get("/api/v1/products?country=BD").set(user).expect(200);
    const items = res.body.data.items as { id: string; score: unknown }[];
    expect(items.find((i) => i.id === powerBank)!.score).toBeNull();
    expect(res.body.data.note).toMatch(/never zero/);
    await http().get("/api/v1/products?country=ZZ").set(user).expect(400);
  });

  it("shows scores with provenance, orders by opportunity with unscored last, and exposes the explanation", async () => {
    const sv = await pool.query(
      `INSERT INTO score_versions (version, config, methodology, is_active) VALUES ('t-1','{}','m',true) ON CONFLICT (version) DO UPDATE SET is_active = true RETURNING id`,
    );
    await pool.query(
      `INSERT INTO product_scores (product_id, country_id, score_version_id, status, demand_score, growth_score, competition_score, opportunity_score, confidence_score, evidence, methodology)
       VALUES ($1,$2,$3,'scored',70,70,40,72.5,80,'{"keywords":["power bank"]}','{"missing":["unit_cost"],"components":[]}')`,
      [powerBank, bdId, sv.rows[0].id],
    );
    const kw = (await pool.query(`SELECT id FROM keywords WHERE text='power bank'`)).rows[0].id;
    await pool.query(
      `INSERT INTO trend_events (product_id, keyword_id, country_id, metric, rules_version, status, explanation, statistics, supporting_observation_ids)
       VALUES ($1,$2,$3,'search_interest_index','r1','emerging','older',$4,'[]'),
              ($1,$2,$3,'search_interest_index','r1','trending','Recent mean grew 40%.',$4,'[]')`,
      [powerBank, kw, bdId, JSON.stringify({ metrics: { growth_pct: 40 } })],
    );
    await pool.query(
      `UPDATE trend_events SET detected_at = now() - interval '1 day' WHERE explanation = 'older'`,
    );
    await pool.query(
      `INSERT INTO forecasts (product_id, keyword_id, country_id, metric, model, horizon_days, points, training_observations)
       VALUES ($1,$2,$3,'search_interest_index','ETS(A,Ad,N)',14,'[{"date":"2026-12-06","value":70,"lower":60,"upper":80}]',40)`,
      [powerBank, kw, bdId],
    );

    const list = await http()
      .get("/api/v1/products?country=BD&sort=opportunity")
      .set(user)
      .expect(200);
    const items = list.body.data.items as {
      id: string;
      score: { opportunity: number; provenance: string } | null;
    }[];
    expect(items[0]).toMatchObject({
      id: powerBank,
      score: { opportunity: 72.5, provenance: "estimated" },
    });
    expect(items.at(-1)!.score).toBeNull();

    const detail = (
      await http().get(`/api/v1/products/${powerBank}?country=BD`).set(user).expect(200)
    ).body.data;
    expect(detail.score).toMatchObject({ opportunity: 72.5, scoreVersion: "t-1" });
    expect(detail.score.methodology.missing).toEqual(["unit_cost"]);
    expect(detail.trends).toHaveLength(1); // latest event only
    expect(detail.trends[0]).toMatchObject({
      status: "trending",
      explanation: "Recent mean grew 40%.",
    });
    expect(detail.forecasts[0].note).toMatch(/Not a sales forecast/);
    expect(detail.keywords.map((k: { text: string }) => k.text).sort()).toEqual([
      "power bank",
      "পাওয়ার ব্যাংক",
    ]);
    await http()
      .get(`/api/v1/products/${phoneCase}`)
      .set(user)
      .expect(200)
      .then((r) => expect(r.body.data.score).toBeNull());
    await http().get("/api/v1/products/not-a-uuid").set(user).expect(400);
    await http().get("/api/v1/products/00000000-0000-4000-8000-000000000000").set(user).expect(404);
  });

  it("filters trends by the LATEST status, not by any historical one", async () => {
    const trending = await http()
      .get("/api/v1/trends?country=BD&status=trending")
      .set(user)
      .expect(200);
    expect(trending.body.data.items).toHaveLength(1);
    const emerging = await http()
      .get("/api/v1/trends?country=BD&status=emerging")
      .set(user)
      .expect(200);
    expect(emerging.body.data.items).toHaveLength(0); // it was emerging yesterday, but the latest is trending
    await http().get("/api/v1/trends?status=bogus").set(user).expect(400);
  });

  it("manages keywords, updates and deactivates products, and queues manual analysis", async () => {
    const add = await http()
      .put(`/api/v1/products/${phoneCase}/keywords`)
      .set(admin)
      .send({ countryCode: "BD", keywords: [{ text: "Phone Case" }] })
      .expect(200);
    expect(add.body.data.keywordIds).toHaveLength(1);
    await http()
      .delete(`/api/v1/products/${phoneCase}/keywords/${add.body.data.keywordIds[0]}`)
      .set(admin)
      .expect(204);
    await http()
      .delete(`/api/v1/products/${phoneCase}/keywords/${add.body.data.keywordIds[0]}`)
      .set(admin)
      .expect(404);

    await http().patch(`/api/v1/products/${phoneCase}`).set(admin).send({}).expect(400);
    await http()
      .patch(`/api/v1/products/${phoneCase}`)
      .set(admin)
      .send({ brand: "Acme" })
      .expect(200);
    await http()
      .patch(`/api/v1/products/${phoneCase}`)
      .set(admin)
      .send({ isActive: false })
      .expect(200);
    const list = await http().get("/api/v1/products?country=BD").set(user).expect(200);
    expect(list.body.data.items.some((i: { id: string }) => i.id === phoneCase)).toBe(false);

    await http().post("/api/v1/analysis/run").set(admin).send({ country: "BD" }).expect(202);
    await http().post("/api/v1/analysis/run").set(admin).send({ country: "B" }).expect(400);
    const audit = await pool.query(
      `SELECT count(*)::int AS n FROM audit_logs WHERE action LIKE 'catalog.product%'`,
    );
    expect(audit.rows[0].n).toBeGreaterThanOrEqual(4);
  });
});
