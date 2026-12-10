import { describe, expect, it, vi } from "vitest";
import { dedupeRaw, hashPayload, stableStringify } from "./hash.js";
import { HttpClient, redactUrl } from "./http.js";
import { InMemoryQuotaTracker } from "./quota.js";
import { HttpError, QuotaExceededError } from "./types.js";

const json = (status: number, body: unknown, headers: Record<string, string> = {}) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json", ...headers },
  });

describe("hashing and dedup", () => {
  it("is independent of key order", () => {
    expect(hashPayload({ a: 1, b: { c: 2, d: 3 } })).toBe(hashPayload({ b: { d: 3, c: 2 }, a: 1 }));
    expect(stableStringify({ a: undefined, b: 1 })).toBe('{"b":1}');
  });
  it("removes duplicates within a batch only when external id, keyword and payload all match", () => {
    const a = { externalId: "1", keyword: "k", payload: { v: 1 } };
    expect(
      dedupeRaw([a, { ...a }, { ...a, keyword: "other" }, { ...a, payload: { v: 2 } }]),
    ).toHaveLength(3);
  });
});

describe("HttpClient", () => {
  const sleeps: number[] = [];
  const mk = (responses: (() => Response | Promise<Response>)[], extra = {}) => {
    const fetchMock = vi.fn(async () => responses.shift()!());
    sleeps.length = 0;
    const client = new HttpClient({
      fetch: fetchMock as unknown as typeof fetch,
      sleep: async (ms) => void sleeps.push(ms),
      random: () => 1,
      baseDelayMs: 100,
      maxRetries: 3,
      ...extra,
    });
    return { client, fetchMock };
  };

  it("retries 503 with exponential backoff and then succeeds", async () => {
    const { client, fetchMock } = mk([
      () => json(503, {}),
      () => json(503, {}),
      () => json(200, { ok: true }),
    ]);
    await expect(client.getJson("http://x/a")).resolves.toEqual({ ok: true });
    expect(fetchMock).toHaveBeenCalledTimes(3);
    expect(sleeps).toEqual([100, 200]); // 100*2^attempt, jitter pinned to max
  });
  it("honours Retry-After", async () => {
    const { client } = mk([() => json(429, {}, { "retry-after": "7" }), () => json(200, {})]);
    await client.getJson("http://x/a");
    expect(sleeps[0]).toBe(7000);
  });
  it("does not retry client errors", async () => {
    const { client, fetchMock } = mk([() => json(404, { e: 1 })]);
    await expect(client.getJson("http://x/a")).rejects.toBeInstanceOf(HttpError);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
  it("gives up after maxRetries on network errors", async () => {
    const { client, fetchMock } = mk(
      [
        () => Promise.reject(new Error("ECONNRESET")),
        () => Promise.reject(new Error("ECONNRESET")),
      ],
      { maxRetries: 1 },
    );
    await expect(client.getJson("http://x/a")).rejects.toThrow("ECONNRESET");
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });
  it("times out slow requests", async () => {
    const slow = (_u: unknown, init?: RequestInit) =>
      new Promise<Response>((_, rej) =>
        init?.signal?.addEventListener("abort", () =>
          rej(new DOMException("aborted", "TimeoutError")),
        ),
      );
    const client = new HttpClient({
      fetch: slow as unknown as typeof fetch,
      timeoutMs: 20,
      maxRetries: 0,
    });
    await expect(client.getJson("http://x/a")).rejects.toBeDefined();
  });
  it("treats provider-classified quota errors as terminal", async () => {
    const { client, fetchMock } = mk([() => json(403, { reason: "q" })]);
    await expect(client.getJson("http://x/a", { classify: () => "quota" })).rejects.toBeInstanceOf(
      QuotaExceededError,
    );
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
  it("redacts API keys in logged URLs", () => {
    expect(redactUrl("https://a/b?q=shoes&key=SECRET123")).not.toContain("SECRET123");
  });
});

describe("quota tracking", () => {
  it("blocks calls that would exceed the daily limit without consuming", async () => {
    const q = new InMemoryQuotaTracker();
    await q.consume("yt", 600, 1000);
    await expect(q.consume("yt", 500, 1000)).rejects.toBeInstanceOf(QuotaExceededError);
    expect(await q.used("yt")).toBe(600);
  });
  it("resets at the provider's day boundary (Pacific time)", async () => {
    let now = new Date("2026-03-10T06:59:00Z"); // 23:59 PDT on the 9th
    const q = new InMemoryQuotaTracker("America/Los_Angeles", () => now);
    await q.consume("yt", 10);
    now = new Date("2026-03-10T07:01:00Z"); // 00:01 PDT on the 10th
    expect(await q.used("yt")).toBe(0);
  });
});
