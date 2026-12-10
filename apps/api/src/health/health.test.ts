import { Test } from "@nestjs/testing";
import type { INestApplication } from "@nestjs/common";
import { ConfigModule } from "@nestjs/config";
import { APP_FILTER, APP_INTERCEPTOR } from "@nestjs/core";
import request from "supertest";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { configureApp } from "../bootstrap.js";
import { AllExceptionsFilter } from "../common/http-exception.filter.js";
import { ResponseEnvelopeInterceptor } from "../common/response.interceptor.js";
import { validateEnv } from "../config/env.js";
import { PG_POOL } from "../database/database.module.js";
import { REDIS } from "../redis/redis.module.js";
import { HealthModule } from "./health.module.js";

async function bootstrap(pgOk: boolean, redisOk: boolean) {
  const mod = await Test.createTestingModule({
    imports: [
      ConfigModule.forRoot({
        isGlobal: true,
        ignoreEnvFile: true,
        validate: () =>
          validateEnv({
            DATABASE_URL: "postgres://x/y",
            REDIS_URL: "redis://x",
            JWT_ACCESS_SECRET: "x".repeat(32),
          }),
      }),
      HealthModule,
    ],
    providers: [
      { provide: APP_INTERCEPTOR, useClass: ResponseEnvelopeInterceptor },
      { provide: APP_FILTER, useClass: AllExceptionsFilter },
    ],
  })
    .useMocker((token) => {
      if (token === PG_POOL)
        return { query: async () => (pgOk ? {} : Promise.reject(new Error("pg down"))) };
      if (token === REDIS)
        return { ping: async () => (redisOk ? "PONG" : Promise.reject(new Error("redis down"))) };
      return undefined;
    })
    .compile();
  const app = mod.createNestApplication();
  configureApp(app);
  await app.init();
  return app;
}

describe("GET /api/v1/health", () => {
  let healthy: INestApplication;
  let degraded: INestApplication;
  beforeAll(async () => {
    healthy = await bootstrap(true, true);
    degraded = await bootstrap(true, false);
  });
  afterAll(async () => {
    await healthy.close();
    await degraded.close();
  });

  it("returns 200 with the envelope when dependencies are up", async () => {
    const res = await request(healthy.getHttpServer()).get("/api/v1/health").expect(200);
    expect(res.body.success).toBe(true);
    expect(res.body.data.status).toBe("ok");
    expect(res.body.data.checks.postgres.status).toBe("up");
  });

  it("returns 503 (still enveloped) when a dependency is down", async () => {
    const res = await request(degraded.getHttpServer()).get("/api/v1/health").expect(503);
    expect(res.body.data.status).toBe("degraded");
    expect(res.body.data.checks.redis.status).toBe("down");
  });

  it("liveness never checks dependencies", async () => {
    await request(degraded.getHttpServer()).get("/api/v1/health/live").expect(200);
  });

  it("wraps unknown routes in the failure envelope", async () => {
    const res = await request(healthy.getHttpServer()).get("/api/v1/nope").expect(404);
    expect(res.body.success).toBe(false);
  });
});
