import type { INestApplication } from "@nestjs/common";
import { createDb, runAlerts } from "@gpi/db";
import request from "supertest";
import type pg from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { QUEUES, type QueueRegistry } from "../queues/queues.module.js";
import { createTestApp, integrationEnabled } from "./harness.js";

const PASSWORD = "correct horse battery";
const email = (p: string) =>
  `${p}-${Date.now()}-${Math.random().toString(36).slice(2, 7)}@example.com`;

describe.skipIf(!integrationEnabled)(
  "Phase 7: competition, pricing, niches, profit, saved, alerts, admin",
  () => {
    let app: INestApplication;
    let pool: pg.Pool;
    let user: { Authorization: string };
    let other: { Authorization: string };
    let admin: { Authorization: string };
    let adminId: string;
    let otherEmail: string;
    let productId: string;
    let emptyProductId: string;
    let categoryId: string;
    let trendId: string;
    const http = () => request(app.getHttpServer());

    async function register(prefix: string) {
      const e = email(prefix);
      const res = await http()
        .post("/api/v1/auth/register")
        .send({ email: e, password: PASSWORD, name: prefix })
        .expect(201);
      return {
        e,
        auth: { Authorization: `Bearer ${res.body.data.accessToken}` },
        id: res.body.data.user.id as string,
      };
    }

    beforeAll(async () => {
      ({ app, pool } = await createTestApp());
      await pool.query(
        `INSERT INTO countries (code, name, currency_code, currency_symbol, timezone, enabled) VALUES ('BD','Bangladesh','BDT','৳','Asia/Dhaka',true) ON CONFLICT (code) DO UPDATE SET enabled = true`,
      );
      await pool.query(
        `TRUNCATE products, keywords, trend_events, product_scores, marketplace_listings, seller_profiles, alerts, notifications, saved_products, profit_estimates, ai_reports CASCADE`,
      );
      const bd = (await pool.query(`SELECT id FROM countries WHERE code='BD'`)).rows[0].id;
      categoryId = (await pool.query(`SELECT id FROM categories ORDER BY sort_order LIMIT 1`))
        .rows[0]?.id;
      if (!categoryId)
        categoryId = (
          await pool.query(
            `INSERT INTO categories (slug, name_en) VALUES ('electronics','Electronics') RETURNING id`,
          )
        ).rows[0].id;
      productId = (
        await pool.query(
          `INSERT INTO products (canonical_name, name_bn, category_id) VALUES ('Power bank','পাওয়ার ব্যাংক',$1) RETURNING id`,
          [categoryId],
        )
      ).rows[0].id;
      emptyProductId = (
        await pool.query(`INSERT INTO products (canonical_name) VALUES ('Solar lamp') RETURNING id`)
      ).rows[0].id;
      const sv = (
        await pool.query(
          `INSERT INTO score_versions (version, config, methodology, is_active) VALUES ('p7-1','{"weights":{}}','m',true) ON CONFLICT (version) DO UPDATE SET is_active=true RETURNING id`,
        )
      ).rows[0].id;
      await pool.query(
        `INSERT INTO product_scores (product_id, country_id, score_version_id, status, demand_score, growth_score, competition_score, opportunity_score, confidence_score, methodology) VALUES ($1,$2,$3,'scored',60,70,30,75,80,'{}')`,
        [productId, bd, sv],
      );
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
      trendId = (
        await pool.query(
          `INSERT INTO trend_events (product_id, keyword_id, country_id, metric, status, explanation, statistics) VALUES ($1,$2,$3,'search_interest_index','emerging','Rising from a low base','{"metrics":{"growth_pct":40}}') RETURNING id`,
          [productId, kw, bd],
        )
      ).rows[0].id;
      // Synthetic test listings: two sellers, three listings, prices on two days.
      const ds = (await pool.query(`SELECT id FROM data_sources ORDER BY key LIMIT 1`)).rows[0].id;
      const s1 = (
        await pool.query(
          `INSERT INTO seller_profiles (data_source_id, external_id, name, rating_avg, rating_count) VALUES ($1,'s1','Shop One',4.5,120) RETURNING id`,
          [ds],
        )
      ).rows[0].id;
      const s2 = (
        await pool.query(
          `INSERT INTO seller_profiles (data_source_id, external_id, name) VALUES ($1,'s2','Shop Two') RETURNING id`,
          [ds],
        )
      ).rows[0].id;
      const listing = async (
        ext: string,
        seller: string,
        prices: [string, number][],
        rating: number | null,
        reviews: number | null,
      ) => {
        const id = (
          await pool.query(
            `INSERT INTO marketplace_listings (data_source_id, seller_id, product_id, category_id, external_id, title, rating_avg, review_count) VALUES ($1,$2,$3,$4,$5,$6,$7,$8) RETURNING id`,
            [ds, seller, productId, categoryId, ext, `Power bank ${ext}`, rating, reviews],
          )
        ).rows[0].id;
        for (const [at, price] of prices)
          await pool.query(
            `INSERT INTO price_observations (listing_id, price, currency, observed_at) VALUES ($1,$2,'BDT',$3)`,
            [id, price, at],
          );
      };
      await listing(
        "l1",
        s1,
        [
          ["2026-10-01", 1000],
          ["2026-11-01", 1200],
        ],
        4.0,
        10,
      );
      await listing(
        "l2",
        s1,
        [
          ["2026-10-01", 1000],
          ["2026-11-01", 1300],
        ],
        null,
        null,
      );
      await listing(
        "l3",
        s2,
        [
          ["2026-10-01", 1000],
          ["2026-11-01", 1500],
        ],
        5.0,
        30,
      );

      const u = await register("biz");
      user = u.auth;
      const o = await register("other");
      other = o.auth;
      otherEmail = o.e;
      const a = await register("admin");
      adminId = a.id;
      await pool.query(
        `INSERT INTO user_roles (user_id, role_id) SELECT $1, r.id FROM roles r WHERE r.name='admin'`,
        [a.id],
      );
      admin = {
        Authorization: `Bearer ${(await http().post("/api/v1/auth/login").send({ email: a.e, password: PASSWORD }).expect(200)).body.data.accessToken}`,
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

    it("calculates profit, saves it privately and validates input", async () => {
      await http()
        .post("/api/v1/profit/calculate")
        .send({ sellingPrice: 1, purchasePrice: 1 })
        .expect(401);
      await http()
        .post("/api/v1/profit/calculate")
        .set(user)
        .send({ sellingPrice: -5, purchasePrice: 1 })
        .expect(400);
      const res = await http()
        .post("/api/v1/profit/calculate")
        .set(user)
        .send({
          sellingPrice: 1000,
          purchasePrice: 400,
          shippingCost: 50,
          customsCost: 30,
          packagingCost: 20,
          deliveryCost: 60,
          marketingCost: 10000,
          paymentFeePct: 2,
          returnAllowancePct: 3,
          quantity: 100,
          estimatedFields: ["customsCost"],
          productId,
          save: true,
          label: "First batch",
        })
        .expect(200);
      expect(res.body.data).toMatchObject({
        currency: "BDT",
        netProfitPerUnit: 290,
        breakEvenQuantity: 26,
        estimatedFields: ["customsCost"],
      });
      const id = res.body.data.id as string;
      const hist = await http().get("/api/v1/profit/history").set(user).expect(200);
      expect(hist.body.data.items).toHaveLength(1);
      expect(hist.body.data.items[0].productName).toBe("Power bank");
      expect(
        (await http().get("/api/v1/profit/history").set(other).expect(200)).body.data.items,
      ).toHaveLength(0);
      await http().delete(`/api/v1/profit/${id}`).set(other).expect(404);
      await http().delete(`/api/v1/profit/${id}`).set(user).expect(204);
    });

    it("compares competitors from listings only, never inventing sales", async () => {
      const res = await http()
        .post("/api/v1/competitors/analyze")
        .set(user)
        .send({ productId })
        .expect(200);
      const d = res.body.data;
      expect(d.summary).toMatchObject({ listings: 3, sellers: 2, marketplaces: 1 });
      expect(d.sellers[0]).toMatchObject({
        name: "Shop One",
        listings: 2,
        minPrice: 1200,
        maxPrice: 1300,
      });
      expect(d.reviews).toMatchObject({ ratedListings: 2, averageRating: 4.5, totalReviews: 40 });
      expect(d.competitionScore).toMatchObject({ value: 30, provenance: "estimated" });
      expect(d.priceHistory.map((h: { month: string }) => h.month)).toEqual(["2026-10", "2026-11"]);
      expect(JSON.stringify(d)).not.toMatch(/"(sales|revenue)"/);
      const empty = await http()
        .post("/api/v1/competitors/analyze")
        .set(user)
        .send({ productId: emptyProductId })
        .expect(200);
      expect(empty.body.data).toMatchObject({ provenance: "missing", summary: { listings: 0 } });
      await http()
        .post("/api/v1/competitors/analyze")
        .set(user)
        .send({ productId: "00000000-0000-4000-8000-000000000000" })
        .expect(404);
    });

    it("analyses prices and places a target price", async () => {
      const res = await http()
        .post("/api/v1/pricing/analyze")
        .set(user)
        .send({ productId, targetPrice: 1250 })
        .expect(200);
      const d = res.body.data;
      expect(d.stats).toMatchObject({ min: 1200, median: 1300, max: 1500 });
      expect(d.target).toMatchObject({
        listingsBelow: 1,
        listingsAbove: 2,
        percentile: 33,
        position: "within_typical",
      });
      expect(d.buckets.reduce((s: number, b: { listings: number }) => s + b.listings, 0)).toBe(3);
      const none = await http()
        .post("/api/v1/pricing/analyze")
        .set(user)
        .send({ productId: emptyProductId })
        .expect(200);
      expect(none.body.data).toMatchObject({ provenance: "missing", stats: null });
    });

    it("lists niches as categories with averages over scored products only", async () => {
      const res = await http().get("/api/v1/niches").set(user).expect(200);
      const n = res.body.data.items.find((i: { id: string }) => i.id === categoryId);
      expect(n).toMatchObject({
        products: 1,
        scoredProducts: 1,
        risingKeywords: 1,
        listings: 3,
        averages: { opportunity: 75 },
      });
      const one = await http().get(`/api/v1/niches/${categoryId}`).set(user).expect(200);
      expect(one.body.data.productList[0]).toMatchObject({ name: "Power bank", opportunity: 75 });
    });

    it("serves the spec's trend, search, research and dashboard routes", async () => {
      const em = await http().get("/api/v1/trends/emerging").set(user).expect(200);
      expect(em.body.data.items[0]).toMatchObject({ id: trendId, status: "emerging" });
      const t = await http().get(`/api/v1/trends/${trendId}`).set(user).expect(200);
      expect(t.body.data).toMatchObject({ keyword: "power bank", history: [{ id: trendId }] });
      const s = await http()
        .post("/api/v1/products/search")
        .set(user)
        .send({ q: "পাওয়ার" })
        .expect(200);
      expect(s.body.data.items.map((p: { id: string }) => p.id)).toContain(productId);
      await http().get("/api/v1/dashboard/overview").set(user).expect(200);
      await http().post("/api/v1/research/market").set(user).send({}).expect(503); // no AI provider in tests
    });

    it("keeps saved products private and unique", async () => {
      await http()
        .post("/api/v1/saved-products")
        .set(user)
        .send({ productId, note: "check supplier" })
        .expect(201);
      await http().post("/api/v1/saved-products").set(user).send({ productId }).expect(409);
      const list = await http().get("/api/v1/saved-products").set(user).expect(200);
      expect(list.body.data.items[0]).toMatchObject({
        productId,
        note: "check supplier",
        score: { opportunity: 75 },
      });
      expect(
        (await http().get("/api/v1/saved-products/ids").set(user).expect(200)).body.data,
      ).toEqual([productId]);
      expect(
        (await http().get("/api/v1/saved-products").set(other).expect(200)).body.data.items,
      ).toHaveLength(0);
      await http().delete(`/api/v1/saved-products/${productId}`).set(other).expect(404);
      await http().delete(`/api/v1/saved-products/${productId}`).set(user).expect(204);
    });

    it("notifies once when an alert becomes true and never on missing data", async () => {
      await http()
        .post("/api/v1/alerts")
        .set(user)
        .send({
          name: "Bad",
          productId,
          condition: { kind: "score_threshold", score: "x", op: "gte", value: 1 },
        })
        .expect(400);
      const a = await http()
        .post("/api/v1/alerts")
        .set(user)
        .send({
          name: "Opportunity high",
          productId,
          condition: { kind: "score_threshold", score: "opportunity", op: "gte", value: 70 },
        })
        .expect(201);
      await http()
        .post("/api/v1/alerts")
        .set(user)
        .send({
          name: "Lamp price",
          productId: emptyProductId,
          condition: { kind: "price_change", direction: "any", pct: 5 },
        })
        .expect(201);
      await http()
        .post("/api/v1/alerts")
        .set(user)
        .send({
          name: "Price up",
          productId,
          condition: { kind: "price_change", direction: "rise", pct: 10 },
        })
        .expect(201);
      const db = createDb(pool);
      expect(await runAlerts(db)).toEqual({ evaluated: 3, triggered: 2, noData: 1 });
      expect(await runAlerts(db)).toMatchObject({ triggered: 0 }); // still true: no repeat notification
      const n = await http().get("/api/v1/notifications").set(user).expect(200);
      expect(n.body.data.unread).toBe(2);
      expect(n.body.data.items.map((x: { body: string }) => x.body).join(" ")).toMatch(
        /opportunity score is 75/,
      );
      expect(n.body.data.items.map((x: { body: string }) => x.body).join(" ")).toMatch(
        /1000\.00 → 1300\.00 BDT/,
      );
      expect(
        (await http().get("/api/v1/notifications").set(other).expect(200)).body.data.items,
      ).toHaveLength(0);
      await http()
        .post(`/api/v1/notifications/${n.body.data.items[0].id}/read`)
        .set(other)
        .expect(404);
      await http()
        .post(`/api/v1/notifications/${n.body.data.items[0].id}/read`)
        .set(user)
        .expect(204);
      expect(
        (await http().post("/api/v1/notifications/read-all").set(user).expect(200)).body.data,
      ).toEqual({ updated: 1 });
      const list = await http().get("/api/v1/alerts").set(user).expect(200);
      expect(list.body.data.find((x: { id: string }) => x.id === a.body.data.id)).toMatchObject({
        lastState: "met",
      });
      await http()
        .patch(`/api/v1/alerts/${a.body.data.id}`)
        .set(other)
        .send({ isActive: false })
        .expect(404);
      await http()
        .patch(`/api/v1/alerts/${a.body.data.id}`)
        .set(user)
        .send({ isActive: false })
        .expect(200);
      await http().delete(`/api/v1/alerts/${a.body.data.id}`).set(user).expect(204);
    });

    it("admin: overview, users, suspension, roles, audit, AI usage, scoring, events (RBAC)", async () => {
      for (const p of [
        "overview",
        "users",
        "roles",
        "audit-logs",
        "ai-usage",
        "scoring",
        "system-events",
      ])
        await http().get(`/api/v1/admin/${p}`).set(user).expect(403);
      const o = await http().get("/api/v1/admin/overview").set(admin).expect(200);
      expect(o.body.data.users.total).toBeGreaterThanOrEqual(3);
      expect(o.body.data.ai.llm.enabled).toBe(false);
      const found = await http()
        .get("/api/v1/admin/users")
        .query({ q: otherEmail })
        .set(admin)
        .expect(200);
      expect(found.body.data.items).toHaveLength(1);
      const target = found.body.data.items[0];
      expect(target.roles).toEqual(["user"]);
      await http()
        .patch(`/api/v1/admin/users/${adminId}`)
        .set(admin)
        .send({ status: "suspended" })
        .expect(400);
      await http()
        .patch(`/api/v1/admin/users/${target.id}`)
        .set(admin)
        .send({ status: "suspended" })
        .expect(200);
      await http()
        .post("/api/v1/auth/login")
        .send({ email: otherEmail, password: PASSWORD })
        .expect(401);
      await http()
        .patch(`/api/v1/admin/users/${target.id}`)
        .set(admin)
        .send({ status: "active", roles: ["analyst"] })
        .expect(200);
      await http()
        .post("/api/v1/auth/login")
        .send({ email: otherEmail, password: PASSWORD })
        .expect(200);
      const roles = await http().get("/api/v1/admin/roles").set(admin).expect(200);
      expect(
        roles.body.data.find((r: { name: string }) => r.name === "analyst").users,
      ).toBeGreaterThanOrEqual(1);
      const audit = await http()
        .get("/api/v1/admin/audit-logs")
        .query({ action: "admin.user", userId: adminId })
        .set(admin)
        .expect(200);
      // Scoped to this suite's admin: other suites share the test database.
      expect(audit.body.data.items.length).toBe(2);
      expect(
        (await http().get("/api/v1/admin/ai-usage").set(admin).expect(200)).body.data.status.llm
          .enabled,
      ).toBe(false);
      const sc = await http().get("/api/v1/admin/scoring").set(admin).expect(200);
      expect(
        sc.body.data.versions.find((v: { version: string }) => v.version === "p7-1"),
      ).toMatchObject({ isActive: true, scores: 1 });
      await http()
        .get("/api/v1/admin/system-events")
        .query({ level: "error" })
        .set(admin)
        .expect(200);
    });

    it("exports a completed report as an Excel workbook", async () => {
      const owner = (await http().get("/api/v1/auth/me").set(user).expect(200)).body.data.id;
      const content = {
        title: "T",
        executiveSummary: "=cmd() summary",
        sections: [],
        opportunities: [],
        risks: [],
        recommendations: [
          {
            body: "Start small",
            kind: "action",
            confidence: "low",
            evidenceIds: ["E1"],
            provenance: "ai_generated",
          },
        ],
        missingData: [],
        warnings: [],
        evidence: [
          {
            id: "E1",
            kind: "series",
            title: "S",
            text: "x",
            provenance: "verified",
            source: null,
            observedAt: null,
            refs: {},
          },
        ],
      };
      const id = (
        await pool.query(
          `INSERT INTO ai_reports (user_id, country_id, kind, title, status, content, limitations, completed_at) SELECT $1, c.id, 'market','T','completed',$2,'[]',now() FROM countries c WHERE c.code='BD' RETURNING id`,
          [owner, JSON.stringify(content)],
        )
      ).rows[0].id;
      const res = await http()
        .get(`/api/v1/ai/reports/${id}/export.xlsx`)
        .set(user)
        .buffer(true)
        .parse((r, cb) => {
          const chunks: Buffer[] = [];
          r.on("data", (c: Buffer) => chunks.push(c));
          r.on("end", () => cb(null, Buffer.concat(chunks)));
        })
        .expect(200);
      expect(res.headers["content-type"]).toContain("spreadsheetml");
      expect((res.body as Buffer).subarray(0, 2).toString()).toBe("PK");
      await http().get(`/api/v1/ai/reports/${id}/export.xlsx`).set(other).expect(404);
    });
  },
);
