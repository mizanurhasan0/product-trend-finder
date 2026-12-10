import { describe, expect, it } from "vitest";
import { redisConnectionFromUrl } from "./redis.js";

describe("redisConnectionFromUrl", () => {
  it("parses host, port and db", () => {
    expect(redisConnectionFromUrl("redis://localhost:6380/2")).toEqual({
      host: "localhost",
      port: 6380,
      db: 2,
    });
  });
  it("defaults the port and decodes credentials", () => {
    expect(redisConnectionFromUrl("redis://u:p%40ss@cache")).toEqual({
      host: "cache",
      port: 6379,
      username: "u",
      password: "p@ss",
    });
  });
  it("enables TLS for rediss://", () => {
    expect(redisConnectionFromUrl("rediss://cache").tls).toEqual({});
  });
  it("rejects other protocols", () => {
    expect(() => redisConnectionFromUrl("http://x")).toThrow();
  });
});
