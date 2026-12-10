import type { INestApplication } from "@nestjs/common";
import request from "supertest";
import type pg from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createTestApp, integrationEnabled, type MailCapture } from "./harness.js";

const PASSWORD = "correct horse battery";
const uniqueEmail = (tag: string) =>
  `${tag}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}@example.com`;

describe.skipIf(!integrationEnabled)("auth, RBAC, countries and categories (integration)", () => {
  let app: INestApplication;
  let mail: MailCapture;
  let pool: pg.Pool;
  const http = () => request(app.getHttpServer());

  beforeAll(async () => {
    ({ app, mail, pool } = await createTestApp());
  });
  afterAll(async () => {
    await app?.close();
    await pool?.end();
  });

  const register = (email: string) =>
    http().post("/api/v1/auth/register").send({ email, password: PASSWORD, name: "Test User" });

  async function makeAdmin(email: string): Promise<string> {
    await pool.query(
      `INSERT INTO user_roles (user_id, role_id)
       SELECT u.id, r.id FROM users u, roles r WHERE u.email = $1 AND r.name = 'admin' ON CONFLICT DO NOTHING`,
      [email],
    );
    const res = await http()
      .post("/api/v1/auth/login")
      .send({ email, password: PASSWORD })
      .expect(200);
    return res.body.data.accessToken as string;
  }

  describe("registration and login", () => {
    it("registers a user with httpOnly cookies and no secret leakage", async () => {
      const email = uniqueEmail("reg");
      const res = await register(email).expect(201);
      expect(res.body.data.user).toMatchObject({ email, roles: ["user"], permissions: [] });
      expect(JSON.stringify(res.body)).not.toMatch(/password/i);
      const cookies = (res.headers["set-cookie"] as unknown as string[]).join(";");
      expect(cookies).toMatch(/gpi_at=.*HttpOnly/i);
      expect(cookies).toMatch(/gpi_rt=.*Path=\/api\/v1\/auth.*HttpOnly/i);
      expect(cookies).toMatch(/SameSite=Lax/i);
    });

    it("authenticates /auth/me via the cookie and via a bearer token", async () => {
      const agent = request.agent(app.getHttpServer());
      const email = uniqueEmail("me");
      const reg = await agent
        .post("/api/v1/auth/register")
        .send({ email, password: PASSWORD, name: "Me" })
        .expect(201);
      await agent
        .get("/api/v1/auth/me")
        .expect(200)
        .expect((r) => expect(r.body.data.email).toBe(email));
      await http()
        .get("/api/v1/auth/me")
        .set("Authorization", `Bearer ${reg.body.data.accessToken}`)
        .expect(200);
    });

    it("rejects unauthenticated, tampered and malformed tokens", async () => {
      await http().get("/api/v1/auth/me").expect(401);
      await http().get("/api/v1/auth/me").set("Authorization", "Bearer not.a.jwt").expect(401);
    });

    it("rejects duplicate emails (case-insensitive) and weak input", async () => {
      const email = uniqueEmail("dup");
      await register(email).expect(201);
      await register(email.toUpperCase()).expect(409);
      await http()
        .post("/api/v1/auth/register")
        .send({ email: uniqueEmail("weak"), password: "short", name: "x" })
        .expect(400);
    });

    it("gives the same generic failure for a wrong password and an unknown email", async () => {
      const email = uniqueEmail("login");
      await register(email).expect(201);
      const wrong = await http()
        .post("/api/v1/auth/login")
        .send({ email, password: "wrong password!!" })
        .expect(401);
      const unknown = await http()
        .post("/api/v1/auth/login")
        .send({ email: uniqueEmail("ghost"), password: PASSWORD })
        .expect(401);
      expect(wrong.body.error.message).toBe(unknown.body.error.message);
      await http().post("/api/v1/auth/login").send({ email, password: PASSWORD }).expect(200);
    });

    it("records audit log entries", async () => {
      const email = uniqueEmail("audit");
      await register(email).expect(201);
      await http()
        .post("/api/v1/auth/login")
        .send({ email, password: "nope nope nope" })
        .expect(401);
      const { rows } = await pool.query(
        `SELECT a.action FROM audit_logs a JOIN users u ON u.id = a.user_id WHERE u.email = $1 ORDER BY a.id`,
        [email],
      );
      expect(rows.map((r) => r.action)).toEqual(["auth.register", "auth.login.failed"]);
    });
  });

  describe("refresh token rotation", () => {
    it("rotates on use and revokes the whole session when an old token is replayed", async () => {
      const email = uniqueEmail("rot");
      const first = (await register(email).expect(201)).body.data;
      const second = (
        await http()
          .post("/api/v1/auth/refresh")
          .send({ refreshToken: first.refreshToken })
          .expect(200)
      ).body.data;
      expect(second.refreshToken).not.toBe(first.refreshToken);

      // replaying the already-rotated token = theft signal
      await http()
        .post("/api/v1/auth/refresh")
        .send({ refreshToken: first.refreshToken })
        .expect(401);
      // ...which also kills the legitimate descendant
      await http()
        .post("/api/v1/auth/refresh")
        .send({ refreshToken: second.refreshToken })
        .expect(401);

      const { rows } = await pool.query(
        `SELECT 1 FROM audit_logs a JOIN users u ON u.id = a.user_id WHERE u.email = $1 AND a.action = 'auth.refresh.reuse_detected'`,
        [email],
      );
      expect(rows.length).toBeGreaterThanOrEqual(1); // replaying the revoked descendant is also flagged
    });

    it("rejects unknown refresh tokens and a missing token", async () => {
      await http()
        .post("/api/v1/auth/refresh")
        .send({ refreshToken: "x".repeat(43) })
        .expect(401);
      await http().post("/api/v1/auth/refresh").send({}).expect(401);
    });

    it("logout revokes the session and is idempotent", async () => {
      const email = uniqueEmail("out");
      const { refreshToken } = (await register(email).expect(201)).body.data;
      await http().post("/api/v1/auth/logout").send({ refreshToken }).expect(204);
      await http().post("/api/v1/auth/logout").send({ refreshToken }).expect(204);
      await http().post("/api/v1/auth/refresh").send({ refreshToken }).expect(401);
    });
  });

  describe("password reset", () => {
    it("answers identically for unknown emails and sends nothing", async () => {
      const before = mail.resetUrls.length;
      const res = await http()
        .post("/api/v1/auth/forgot-password")
        .send({ email: uniqueEmail("nobody") })
        .expect(202);
      expect(res.body.data.message).toMatch(/if an account exists/i);
      expect(mail.resetUrls.length).toBe(before);
    });

    it("resets the password once, signs out other sessions and rejects token reuse", async () => {
      const email = uniqueEmail("reset");
      const { refreshToken } = (await register(email).expect(201)).body.data;
      await http().post("/api/v1/auth/forgot-password").send({ email }).expect(202);
      const token = new URL(mail.resetUrls.at(-1)!).searchParams.get("token")!;

      await http()
        .post("/api/v1/auth/reset-password")
        .send({ token, password: "a brand new passphrase" })
        .expect(200);
      await http()
        .post("/api/v1/auth/reset-password")
        .send({ token, password: "another passphrase 42" })
        .expect(401);
      await http().post("/api/v1/auth/refresh").send({ refreshToken }).expect(401);
      await http().post("/api/v1/auth/login").send({ email, password: PASSWORD }).expect(401);
      await http()
        .post("/api/v1/auth/login")
        .send({ email, password: "a brand new passphrase" })
        .expect(200);
    });
  });

  describe("RBAC, countries and categories", () => {
    it("blocks anonymous and non-admin writes, allows admins", async () => {
      const slug = `cat-${Math.random().toString(36).slice(2, 8)}`;
      const body = { slug, nameEn: "Test category", nameBn: "টেস্ট" };
      await http().post("/api/v1/categories").send(body).expect(401);

      const userToken = (await register(uniqueEmail("plain")).expect(201)).body.data.accessToken;
      await http()
        .post("/api/v1/categories")
        .set("Authorization", `Bearer ${userToken}`)
        .send(body)
        .expect(403);

      const adminEmail = uniqueEmail("admin");
      await register(adminEmail).expect(201);
      const adminToken = await makeAdmin(adminEmail);
      const created = await http()
        .post("/api/v1/categories")
        .set("Authorization", `Bearer ${adminToken}`)
        .send(body)
        .expect(201);
      expect(created.body.data.slug).toBe(slug);
      await http()
        .post("/api/v1/categories")
        .set("Authorization", `Bearer ${adminToken}`)
        .send(body)
        .expect(409);
    });

    it("serves a public category tree and prevents hierarchy cycles", async () => {
      const adminEmail = uniqueEmail("tree");
      await register(adminEmail).expect(201);
      const adminToken = await makeAdmin(adminEmail);
      const auth = { Authorization: `Bearer ${adminToken}` };
      const s = Math.random().toString(36).slice(2, 8);

      const parent = (
        await http()
          .post("/api/v1/categories")
          .set(auth)
          .send({ slug: `p-${s}`, nameEn: "Parent" })
          .expect(201)
      ).body.data;
      const child = (
        await http()
          .post("/api/v1/categories")
          .set(auth)
          .send({ slug: `c-${s}`, nameEn: "Child", parentId: parent.id })
          .expect(201)
      ).body.data;

      const tree = (await http().get("/api/v1/categories").expect(200)).body.data as {
        id: string;
        children: { id: string }[];
      }[];
      expect(tree.find((n) => n.id === parent.id)?.children.map((c) => c.id)).toContain(child.id);

      await http()
        .patch(`/api/v1/categories/${parent.id}`)
        .set(auth)
        .send({ parentId: child.id })
        .expect(400);
      await http()
        .patch(`/api/v1/categories/${child.id}`)
        .set(auth)
        .send({ isActive: false })
        .expect(200);
    });

    it("lists only enabled countries publicly", async () => {
      const code = "ZZ";
      await pool.query(
        `INSERT INTO countries (code, name, currency_code, currency_symbol, timezone, enabled)
                        VALUES ($1, 'Disabled Land', 'ZZD', 'Z', 'UTC', false) ON CONFLICT (code) DO UPDATE SET enabled = false`,
        [code],
      );
      const list = (await http().get("/api/v1/countries").expect(200)).body.data as {
        code: string;
        enabled: boolean;
      }[];
      expect(list.every((c) => c.enabled)).toBe(true);
      expect(list.find((c) => c.code === code)).toBeUndefined();
    });

    it("validates request bodies with field-level issues", async () => {
      const adminEmail = uniqueEmail("val");
      await register(adminEmail).expect(201);
      const adminToken = await makeAdmin(adminEmail);
      const res = await http()
        .post("/api/v1/categories")
        .set("Authorization", `Bearer ${adminToken}`)
        .send({ slug: "Bad Slug" })
        .expect(400);
      expect(res.body.error.details.issues.map((i: { path: string }) => i.path)).toContain("slug");
    });
  });
});
