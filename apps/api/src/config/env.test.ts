import { describe, expect, it } from "vitest";
import { validateEnv } from "./env.js";

const base = {
  DATABASE_URL: "postgres://u:p@localhost:5432/db",
  REDIS_URL: "redis://localhost:6379",
  JWT_ACCESS_SECRET: "x".repeat(32),
};

describe("validateEnv", () => {
  it("applies defaults", () => {
    const env = validateEnv(base);
    expect(env.API_PORT).toBe(4000);
    expect(env.CORS_ORIGINS).toEqual(["http://localhost:3000"]);
    expect(env.SWAGGER_ENABLED).toBe(true);
  });
  it("splits CORS origins", () => {
    expect(
      validateEnv({ ...base, CORS_ORIGINS: "http://a.com, http://b.com" }).CORS_ORIGINS,
    ).toEqual(["http://a.com", "http://b.com"]);
  });
  it("rejects a short JWT secret", () => {
    expect(() => validateEnv({ ...base, JWT_ACCESS_SECRET: "short" })).toThrow(/JWT_ACCESS_SECRET/);
  });
  it("fails loudly when required variables are missing", () => {
    expect(() => validateEnv({})).toThrow(/DATABASE_URL/);
  });
});
