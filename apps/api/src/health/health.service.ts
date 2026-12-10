import { Inject, Injectable } from "@nestjs/common";
import type { HealthReport, ServiceStatus } from "@gpi/shared-types";
import { Redis } from "ioredis";
import pg from "pg";
import { PG_POOL } from "../database/database.module.js";
import { REDIS } from "../redis/redis.module.js";

export const SERVICE_VERSION = "0.1.0";

type Check = HealthReport["checks"][string];

async function timed(fn: () => Promise<unknown>): Promise<Check> {
  const start = performance.now();
  try {
    await Promise.race([
      fn(),
      new Promise((_, reject) =>
        setTimeout(() => reject(new Error("timeout after 3s")), 3_000).unref(),
      ),
    ]);
    return { status: "up" as ServiceStatus, latencyMs: Math.round(performance.now() - start) };
  } catch (err) {
    return {
      status: "down" as ServiceStatus,
      error: err instanceof Error ? err.message : String(err),
    };
  }
}

@Injectable()
export class HealthService {
  constructor(
    @Inject(PG_POOL) private readonly pool: pg.Pool,
    @Inject(REDIS) private readonly redis: Redis,
  ) {}

  async check(): Promise<HealthReport> {
    const [postgres, redis] = await Promise.all([
      timed(() => this.pool.query("SELECT 1")),
      timed(() => this.redis.ping()),
    ]);
    return {
      status: postgres.status === "up" && redis.status === "up" ? "ok" : "degraded",
      service: "api",
      version: SERVICE_VERSION,
      timestamp: new Date().toISOString(),
      checks: { postgres, redis },
    };
  }
}
