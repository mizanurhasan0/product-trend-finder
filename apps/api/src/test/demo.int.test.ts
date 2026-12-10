import type { INestApplication } from "@nestjs/common";
import request from "supertest";
import type pg from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { QUEUES, type QueueRegistry } from "../queues/queues.module.js";
import { createTestApp, integrationEnabled } from "./harness.js";

describe.skipIf(!integrationEnabled)("Demo data marking (integration)", () => {
  let app: INestApplication;
  let pool: pg.Pool;
  let admin: { Authorization: string };
  const http = () => request(app.getHttpServer());

  beforeAll(async () => {
    ({ app, pool } = await createTestApp());
    await pool.query(
      `INSERT INTO countries (code, name, currency_code, currency_symbol, timezone, enabled) VALUES ('BD','Bangladesh','BDT','৳','Asia/Dhaka',true) ON CONFLICT (code) DO UPDATE SET enabled = true`,
    );
    await pool.query(
      `DELETE FROM raw_observations WHERE data_source_id IN (SELECT id FROM data_sources WHERE key LIKE 'demo_%')`,
    );
    const e = `demo-admin-${Date.now()}@example.com`;
    const reg = await http()
      .post("/api/v1/auth/register")
      .send({ email: e, password: "correct horse battery", name: "Demo admin" })
      .expect(201);
    await pool.query(
      `INSERT INTO user_roles (user_id, role_id) SELECT $1, r.id FROM roles r WHERE r.name='admin'`,
      [reg.body.data.user.id],
    );
    const login = await http()
      .post("/api/v1/auth/login")
      .send({ email: e, password: "correct horse battery" })
      .expect(200);
    admin = { Authorization: `Bearer ${login.body.data.accessToken}` };
  });

  afterAll(async () => {
    await pool?.query(
      `DELETE FROM raw_observations WHERE data_source_id IN (SELECT id FROM data_sources WHERE key LIKE 'demo_%')`,
    );
    const queues = app.get<QueueRegistry>(QUEUES);
    await Promise.all(
      [...queues.values()].map((q) => q.obliterate({ force: true }).catch(() => undefined)),
    );
    await app?.close();
    await pool?.end();
  });

  it("lists demo sources as synthetic, flags their imports and reports demo data", async () => {
    let status = await http().get("/api/v1/meta/data-status").set(admin).expect(200);
    expect(status.body.data).toEqual({ demoData: false, demoSources: [] });

    const sources = await http().get("/api/v1/admin/sources").set(admin).expect(200);
    const demo = (sources.body.data.items ?? sources.body.data).filter((s: { key: string }) =>
      s.key.startsWith("demo_"),
    );
    expect(demo.map((s: { name: string }) => s.name)).toEqual([
      "Demo marketplace (synthetic)",
      "Demo search interest (synthetic)",
    ]);

    await http()
      .post("/api/v1/admin/sources")
      .set(admin)
      .send({ key: "demo_trends", status: "enabled" })
      .expect((r) => expect(r.status).toBeLessThan(300));
    const imp = await http()
      .post("/api/v1/admin/sources/demo_trends/import")
      .set(admin)
      .send({
        country: "BD",
        format: "json",
        content: JSON.stringify([
          { keyword: "power bank", date: "2026-11-22", value: 40 },
          { keyword: "power bank", date: "2026-11-29", value: 44 },
        ]),
      })
      .expect((r) => expect(r.status).toBeLessThan(300));
    expect(imp.body.data.accepted).toBe(2);

    const flags = await pool.query<{ is_demo: boolean }>(
      `SELECT r.is_demo FROM raw_observations r JOIN data_sources d ON d.id = r.data_source_id WHERE d.key = 'demo_trends'`,
    );
    expect(flags.rows.map((r) => r.is_demo)).toEqual([true, true]);

    status = await http().get("/api/v1/meta/data-status").set(admin).expect(200);
    expect(status.body.data).toEqual({ demoData: true, demoSources: ["demo_trends"] });
  });
});
