import { describe, expect, it } from "vitest";
import { loadEnv } from "./env.js";

describe("loadEnv", () => {
  it("parses required variables and defaults concurrency", () => {
    const env = loadEnv({ DATABASE_URL: "postgres://x/y", REDIS_URL: "redis://x" });
    expect(env.WORKER_CONCURRENCY).toBe(5);
  });
  it("throws when DATABASE_URL is absent", () => {
    expect(() => loadEnv({ REDIS_URL: "redis://x" })).toThrow(/DATABASE_URL/);
  });
});
