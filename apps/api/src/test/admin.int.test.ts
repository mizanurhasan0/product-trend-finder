import type { INestApplication } from "@nestjs/common";
import request from "supertest";
import type pg from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { QUEUES, type QueueRegistry } from "../queues/queues.module.js";
import { createTestApp, integrationEnabled } from "./harness.js";

const PASSWORD = "correct horse battery";
const SECRET = "AIzaSyTOPSECRET-do-not-leak";
const email = (t: string) =>
  `${t}-${Date.now()}-${Math.random().toString(36).slice(2, 7)}@example.com`;

describe.skipIf(!integrationEnabled)(
  "admin: sources, credentials, collection, imports, jobs (integration)",
  () => {
    let app: INestApplication;
    let pool: pg.Pool;
    let admin: { Authorization: string };
    let user: { Authorization: string };
    const http = () => request(app.getHttpServer());

    beforeAll(async () => {
      ({ app, pool } = await createTestApp());
      await pool.query(
        `INSERT INTO countries (code, name, currency_code, currency_symbol, timezone, enabled) VALUES ('BD','Bangladesh','BDT','৳','Asia/Dhaka',true) ON CONFLICT (code) DO UPDATE SET enabled = true`,
      );
      await pool.query(`TRUNCATE raw_observations, collection_jobs, source_credentials CASCADE`);
      await pool.query(`UPDATE data_sources SET status = 'disabled'`);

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
      const u = email("usr");
      user = {
        Authorization: `Bearer ${(await http().post("/api/v1/auth/register").send({ email: u, password: PASSWORD, name: "U" }).expect(201)).body.data.accessToken}`,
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

    it("is closed to anonymous and non-admin users", async () => {
      await http().get("/api/v1/admin/sources").expect(401);
      for (const path of ["sources", "jobs", "system-health"])
        await http().get(`/api/v1/admin/${path}`).set(user).expect(403);
      await http()
        .put("/api/v1/admin/sources/youtube/credentials")
        .set(user)
        .send({ values: { apiKey: "x" } })
        .expect(403);
    });

    it("lists every connector with honest availability and no secrets", async () => {
      const res = await http().get("/api/v1/admin/sources").set(admin).expect(200);
      const list = res.body.data as {
        key: string;
        mode: string;
        status: string;
        availabilityNote: string;
        credentialsConfigured: boolean | null;
      }[];
      // Synthetic demo sources are listed too; they are covered in demo.int.test.ts.
      expect(
        list
          .map((s) => s.key)
          .filter((k) => !k.startsWith("demo_"))
          .sort(),
      ).toEqual([
        "bbs",
        "daraz",
        "google_trends",
        "licensed_provider",
        "meta",
        "nbr",
        "public_web",
        "youtube",
      ]);
      expect(list.find((s) => s.key === "youtube")).toMatchObject({
        mode: "live",
        status: "disabled",
        credentialsConfigured: false,
      });
      expect(list.find((s) => s.key === "google_trends")!.mode).toBe("dataset_only");
      expect(list.every((s) => s.availabilityNote.length > 20)).toBe(true);
    });

    it("encrypts credentials, never returns or logs them, and gates enabling on them", async () => {
      await http()
        .post("/api/v1/admin/sources")
        .set(admin)
        .send({ key: "youtube", status: "enabled" })
        .expect(400); // no credentials yet
      await http()
        .put("/api/v1/admin/sources/youtube/credentials")
        .set(admin)
        .send({ values: { wrongField: "x" } })
        .expect(400);

      const set = await http()
        .put("/api/v1/admin/sources/youtube/credentials")
        .set(admin)
        .send({ values: { apiKey: SECRET } })
        .expect(200);
      expect(JSON.stringify(set.body)).not.toContain(SECRET);

      const stored = await pool.query(`SELECT encrypted_payload FROM source_credentials`);
      expect(stored.rows[0].encrypted_payload).not.toContain(SECRET);
      expect(stored.rows[0].encrypted_payload).toMatch(/^v1\./);

      const list = await http().get("/api/v1/admin/sources").set(admin).expect(200);
      expect(JSON.stringify(list.body)).not.toContain(SECRET);
      expect(
        list.body.data.find((s: { key: string }) => s.key === "youtube").credentialsConfigured,
      ).toBe(true);

      const audit = await pool.query(
        `SELECT metadata::text AS m FROM audit_logs WHERE action LIKE 'admin.credentials%'`,
      );
      expect(audit.rows.every((r) => !r.m.includes(SECRET))).toBe(true);
      expect(audit.rows.length).toBeGreaterThan(0);

      await http()
        .post("/api/v1/admin/sources")
        .set(admin)
        .send({ key: "youtube", status: "enabled" })
        .expect(201);
    });

    it("refuses to enable unavailable providers and to run live collection on dataset-only ones", async () => {
      const meta = await http()
        .post("/api/v1/admin/sources")
        .set(admin)
        .send({ key: "meta", status: "enabled" })
        .expect(400);
      expect(meta.body.error.message).toMatch(/App Review/);
      await http()
        .post("/api/v1/admin/sources")
        .set(admin)
        .send({ key: "google_trends", status: "enabled" })
        .expect(201);
      const res = await http()
        .post("/api/v1/admin/sources/google_trends/collect")
        .set(admin)
        .send({ country: "BD", keywords: ["x"] })
        .expect(400);
      expect(res.body.error.message).toMatch(/no live collection/);
      await http().post("/api/v1/admin/sources").set(admin).send({ key: "not_real" }).expect(404);
    });

    it("queues a collection job, deduplicates identical active jobs and validates input", async () => {
      const body = { country: "bd", keywords: ["power bank", "পাওয়ার ব্যাংক"] };
      const res = await http()
        .post("/api/v1/admin/sources/youtube/collect")
        .set(admin)
        .send(body)
        .expect(201);
      expect(res.body.data).toMatchObject({ queue: "youtube-collection", status: "queued" });

      const queues = app.get<QueueRegistry>(QUEUES);
      const queued = await queues
        .get("youtube-collection")!
        .getJob(`collect-${res.body.data.jobId}`);
      expect(queued?.data).toMatchObject({
        sourceKey: "youtube",
        country: "BD",
        collectionJobId: res.body.data.jobId,
      });

      await http()
        .post("/api/v1/admin/sources/youtube/collect")
        .set(admin)
        .send({ ...body, keywords: [...body.keywords].reverse() })
        .expect(409);
      await http()
        .post("/api/v1/admin/sources/youtube/collect")
        .set(admin)
        .send({ country: "BD", keywords: [] })
        .expect(400);
      await http()
        .post("/api/v1/admin/sources/youtube/collect")
        .set(admin)
        .send({ country: "XX", keywords: ["a"] })
        .expect(400);
    });

    it("imports a Google Trends CSV: stores raw rows once, reports bad rows, rejects unreadable files", async () => {
      const csv =
        "Category: All categories\n\nWeek,power bank: (Bangladesh)\n2026-11-01,45\n2026-11-08,150\n2026-11-15,60\n";
      const first = await http()
        .post("/api/v1/admin/sources/google_trends/import")
        .set(admin)
        .send({ country: "BD", format: "csv", content: csv, fileName: "t.csv" })
        .expect(201);
      expect(first.body.data).toMatchObject({ accepted: 2, rejected: 1, duplicates: 0 });
      expect(first.body.data.errors[0].message).toMatch(/invalid interest/);

      const again = await http()
        .post("/api/v1/admin/sources/google_trends/import")
        .set(admin)
        .send({ country: "BD", format: "csv", content: csv })
        .expect(201);
      expect(again.body.data).toMatchObject({ accepted: 0, duplicates: 2 });

      const raw = await pool.query(
        `SELECT count(*)::int AS n FROM raw_observations r JOIN data_sources d ON d.id = r.data_source_id WHERE d.key = 'google_trends'`,
      );
      expect(raw.rows[0].n).toBe(2);
      await http()
        .post("/api/v1/admin/sources/google_trends/import")
        .set(admin)
        .send({ country: "BD", format: "csv", content: "nothing,useful\n1,2\n" })
        .expect(422);
      await http()
        .post("/api/v1/admin/sources/youtube/import")
        .set(admin)
        .send({ country: "BD", format: "csv", content: "a\n1" })
        .expect(400);
    });

    it("lists, filters and retries jobs; system health reports queues and dependencies", async () => {
      const jobs = await http().get("/api/v1/admin/jobs?pageSize=2").set(admin).expect(200);
      expect(jobs.body.data.items.length).toBeLessThanOrEqual(2);
      expect(jobs.body.data.meta.total).toBeGreaterThanOrEqual(3);
      const failedFilter = await http()
        .get("/api/v1/admin/jobs?status=failed&source=youtube")
        .set(admin)
        .expect(200);
      expect(failedFilter.body.data.items).toHaveLength(0);

      const [yt] = (await pool.query(`SELECT id FROM data_sources WHERE key='youtube'`)).rows;
      const failed = await pool.query(
        `INSERT INTO collection_jobs (data_source_id, queue, status, error, params) VALUES ($1,'youtube-collection','failed','boom',$2) RETURNING id`,
        [yt.id, JSON.stringify({ country: "BD", keywords: ["retry me"], fingerprint: "x" })],
      );
      const retried = await http()
        .post(`/api/v1/admin/jobs/${failed.rows[0].id}/retry`)
        .set(admin)
        .expect(201);
      expect(retried.body.data.retryOf).toBe(failed.rows[0].id);
      await http()
        .post(`/api/v1/admin/jobs/${retried.body.data.jobId}/retry`)
        .set(admin)
        .expect(400); // not failed
      await http().post(`/api/v1/admin/jobs/not-a-uuid/retry`).set(admin).expect(400);

      const health = await http().get("/api/v1/admin/system-health").set(admin).expect(200);
      expect(health.body.data.status).toBe("ok");
      expect(health.body.data.queues).toHaveLength(10);
      expect(
        health.body.data.queues.find((q: { name: string }) => q.name === "youtube-collection"),
      ).toHaveProperty("waiting");
    });
  },
);
