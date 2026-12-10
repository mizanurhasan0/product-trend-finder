import type { INestApplication } from "@nestjs/common";
import request from "supertest";
import type pg from "pg";
import type { z } from "zod";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { LlmProvider, LlmRequest } from "@gpi/ai";
import { QUEUES, type QueueRegistry } from "../queues/queues.module.js";
import { createTestApp, integrationEnabled } from "./harness.js";

const PASSWORD = "correct horse battery";
const email = () => `ai-${Date.now()}-${Math.random().toString(36).slice(2, 7)}@example.com`;

async function register(app: INestApplication) {
  const res = await request(app.getHttpServer())
    .post("/api/v1/auth/register")
    .send({ email: email(), password: PASSWORD, name: "A" })
    .expect(201);
  return { Authorization: `Bearer ${res.body.data.accessToken}` };
}

async function close(app: INestApplication, pool: pg.Pool) {
  const queues = app.get<QueueRegistry>(QUEUES);
  await Promise.all(
    [...queues.values()].map((q) => q.obliterate({ force: true }).catch(() => undefined)),
  );
  await app.close();
  await pool.end();
}

describe.skipIf(!integrationEnabled)("AI routes without a configured provider", () => {
  let app: INestApplication;
  let pool: pg.Pool;
  beforeAll(async () => ({ app, pool } = await createTestApp()));
  afterAll(() => close(app, pool));

  it("reports AI as disabled and refuses AI work with 503 instead of faking it", async () => {
    const auth = await register(app);
    const http = () => request(app.getHttpServer());
    await http().get("/api/v1/ai/status").expect(401);
    const s = await http().get("/api/v1/ai/status").set(auth).expect(200);
    expect(s.body.data).toEqual({ llm: { enabled: false }, embeddings: { enabled: false } });
    const ask = await http()
      .post("/api/v1/ai/ask")
      .set(auth)
      .send({ question: "What is trending?" })
      .expect(503);
    expect(JSON.stringify(ask.body)).toContain("AI_NOT_CONFIGURED");
    await http().post("/api/v1/ai/reports").set(auth).send({ kind: "market" }).expect(503);
  });
});

/** Test double that answers from whatever evidence the service retrieved. Test code only. */
function fakeLlm() {
  const calls: LlmRequest<z.ZodType>[] = [];
  const llm: LlmProvider = {
    provider: "test",
    model: "test-model",
    async generate(req) {
      calls.push(req);
      const user = req.messages.at(-1)!.content;
      const idOf = (kind: string) =>
        new RegExp(`<evidence id="(E\\d+)" kind="${kind}"`).exec(user)?.[1];
      const out =
        req.purpose === "query-analysis"
          ? {
              language: "bn",
              intent: "product_lookup",
              countryCodes: ["BD", "US"],
              productTerms: ["power bank"],
              budgetBdt: null,
              needsData: ["sales_volume"],
            }
          : {
              summary: "Power bank has the strongest stored signals.",
              findings: [
                {
                  statement: "Its opportunity score is 75.",
                  kind: "verified_fact",
                  evidenceIds: [idOf("product_score")],
                },
                {
                  statement: "It sells 9999 units a month.",
                  kind: "verified_fact",
                  evidenceIds: [idOf("product_score")],
                },
              ],
              risks: [
                { statement: "Only one data source covers it.", kind: "insight", evidenceIds: [] },
              ],
              missingData: [],
              followUpQuestions: ["Do you know your unit cost?"],
            };
      return {
        data: req.schema.parse(out),
        usage: { inputTokens: 100, outputTokens: 50 },
        model: "test-model",
      };
    },
  };
  return { llm, calls };
}

describe.skipIf(!integrationEnabled)("AI advisor and reports (integration)", () => {
  let app: INestApplication;
  let pool: pg.Pool;
  let auth: { Authorization: string };
  let productId: string;
  const fake = fakeLlm();
  const http = () => request(app.getHttpServer());

  beforeAll(async () => {
    ({ app, pool } = await createTestApp({ llm: fake.llm }));
    await pool.query(
      `INSERT INTO countries (code, name, currency_code, currency_symbol, timezone, enabled) VALUES ('BD','Bangladesh','BDT','৳','Asia/Dhaka',true) ON CONFLICT (code) DO UPDATE SET enabled = true`,
    );
    await pool.query(
      `TRUNCATE products, keywords, trend_events, product_scores, marketplace_listings, normalized_observations, raw_observations, ai_reports, ai_conversations, usage_records CASCADE`,
    );
    const bd = (await pool.query(`SELECT id FROM countries WHERE code='BD'`)).rows[0].id;
    productId = (
      await pool.query(
        `INSERT INTO products (canonical_name, name_bn) VALUES ('Power bank','পাওয়ার ব্যাংক') RETURNING id`,
      )
    ).rows[0].id;
    const sv = (
      await pool.query(
        `INSERT INTO score_versions (version, config, methodology, is_active) VALUES ('ai-1','{}','m',true) ON CONFLICT (version) DO UPDATE SET is_active=true RETURNING id`,
      )
    ).rows[0].id;
    await pool.query(
      `INSERT INTO product_scores (product_id, country_id, score_version_id, status, demand_score, growth_score, competition_score, opportunity_score, confidence_score, methodology) VALUES ($1,$2,$3,'scored',60,70,30,75,80,$4)`,
      [
        productId,
        bd,
        sv,
        JSON.stringify({ missing: ["unit_cost"], weightCoverage: 0.8, components: [] }),
      ],
    );
    auth = await register(app);
  });
  afterAll(() => close(app, pool));

  let conversationId: string;
  it("answers from retrieved evidence, removes unsupported statements and stores the turn", async () => {
    const res = await http()
      .post("/api/v1/ai/ask")
      .set(auth)
      .send({ question: "পাওয়ার ব্যাংক কি ভালো ব্যবসা?" })
      .expect(200);
    const m = res.body.data.message;
    conversationId = res.body.data.conversationId;
    expect(m.answer.findings).toEqual([
      expect.objectContaining({
        statement: "Its opportunity score is 75.",
        kind: "estimate",
        provenance: "estimated",
      }),
    ]);
    expect(m.answer.warnings.join(" ")).toMatch(/9999/);
    expect(m.answer.risks[0]).toMatchObject({ kind: "insight", provenance: "ai_generated" });
    expect(m.answer.missingData.join(" ")).toMatch(/No data is collected for US.*Sales volume/s);
    expect(m.evidence.map((e: { kind: string }) => e.kind)).toEqual(
      expect.arrayContaining(["platform_limit", "catalog", "product_score", "market"]),
    );
    const prompt = fake.calls[1]!.messages.at(-1)!.content;
    expect(prompt).toContain("Opportunity 75");
    expect(prompt).toContain("পাওয়ার ব্যাংক কি ভালো ব্যবসা?");
    const usage = await pool.query(`SELECT quantity FROM usage_records WHERE metric='ai_tokens'`);
    expect(usage.rows.map((r) => Number(r.quantity))).toEqual([300]);
  });

  it("continues a conversation and keeps conversations private", async () => {
    await http()
      .post("/api/v1/ai/ask")
      .set(auth)
      .send({ question: "And the risks?", conversationId })
      .expect(200);
    expect(fake.calls.at(-1)!.messages.length).toBeGreaterThan(1); // earlier turns sent as context
    const c = await http().get(`/api/v1/ai/conversations/${conversationId}`).set(auth).expect(200);
    expect(c.body.data.messages).toHaveLength(4);
    const list = await http().get("/api/v1/ai/conversations").set(auth).expect(200);
    expect(list.body.data.meta.total).toBe(1);
    const other = await register(app);
    await http().get(`/api/v1/ai/conversations/${conversationId}`).set(other).expect(404);
    await http()
      .post("/api/v1/ai/ask")
      .set(other)
      .send({ question: "x?y", conversationId })
      .expect(404);
    await http().post("/api/v1/ai/ask").set(auth).send({ question: "?" }).expect(400);
  });

  let reportId: string;
  it("queues reports, validates input and scopes them to the owner", async () => {
    await http().post("/api/v1/ai/reports").set(auth).send({ kind: "product" }).expect(400);
    await http()
      .post("/api/v1/ai/reports")
      .set(auth)
      .send({ kind: "product", productId: "00000000-0000-4000-8000-000000000000" })
      .expect(404);
    const res = await http()
      .post("/api/v1/ai/reports")
      .set(auth)
      .send({ kind: "product", productId, language: "bn" })
      .expect(202);
    reportId = res.body.data.id;
    expect(res.body.data).toMatchObject({
      status: "pending",
      language: "bn",
      title: "Product report: Power bank",
    });
    expect(res.body.data.userId).toBeUndefined();
    const job = await app
      .get<QueueRegistry>(QUEUES)
      .get("ai-report-generation")!
      .getJob(`report-${reportId}`);
    expect(job?.data).toEqual({ reportId });
    const other = await register(app);
    await http().get(`/api/v1/ai/reports/${reportId}`).set(other).expect(404);
    await http()
      .put(`/api/v1/ai/reports/${reportId}/share`)
      .set(auth)
      .send({ shared: true })
      .expect(400); // not completed
  });

  it("shares completed reports by private link, exports CSV and revokes links", async () => {
    const content = {
      title: "Power bank",
      executiveSummary: "=cmd summary",
      sections: [
        {
          heading: "Demand",
          findings: [
            {
              statement: "Score 75.",
              kind: "estimate",
              provenance: "estimated",
              evidenceIds: ["E1"],
            },
          ],
        },
      ],
      opportunities: [],
      risks: [],
      recommendations: [
        {
          body: "Start small.",
          kind: "action",
          confidence: "low",
          provenance: "ai_generated",
          evidenceIds: [],
        },
      ],
      missingData: [],
      warnings: [],
      evidence: [
        {
          id: "E1",
          kind: "product_score",
          title: "Scores",
          text: "Opportunity 75",
          provenance: "estimated",
          source: null,
          observedAt: "2026-12-01",
          refs: {},
        },
      ],
    };
    await pool.query(
      `UPDATE ai_reports SET status='completed', content=$2, completed_at=now() WHERE id=$1`,
      [reportId, JSON.stringify(content)],
    );
    const shared = await http()
      .put(`/api/v1/ai/reports/${reportId}/share`)
      .set(auth)
      .send({ shared: true })
      .expect(200);
    const token = shared.body.data.shareToken as string;
    expect(token).toMatch(/^[A-Za-z0-9_-]{32}$/);
    const pub = await http().get(`/api/v1/ai/shared/${token}`).expect(200);
    expect(pub.body.data).toMatchObject({ id: reportId, status: "completed" });
    expect(pub.body.data.userId).toBeUndefined();
    expect(pub.body.data.shareToken).toBeUndefined();

    const csv = await http().get(`/api/v1/ai/reports/${reportId}/export.csv`).set(auth).expect(200);
    expect(csv.headers["content-type"]).toMatch(/text\/csv/);
    expect(csv.text).toContain(`"'=cmd summary"`); // formula neutralised
    expect(csv.text).toContain("E1: Scores (platform, 2026-12-01)");

    await http()
      .put(`/api/v1/ai/reports/${reportId}/share`)
      .set(auth)
      .send({ shared: false })
      .expect(200);
    await http().get(`/api/v1/ai/shared/${token}`).expect(404);
    const list = await http().get("/api/v1/ai/reports").set(auth).expect(200);
    expect(list.body.data.items).toHaveLength(1);
    await http().delete(`/api/v1/ai/reports/${reportId}`).set(auth).expect(204);
    await http().get(`/api/v1/ai/reports/${reportId}`).set(auth).expect(404);
  });
});
