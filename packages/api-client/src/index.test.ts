import { describe, expect, it } from "vitest";
import { ApiClient, ApiError } from "./index.js";

const report = {
  status: "ok",
  service: "api",
  version: "0.1.0",
  timestamp: new Date().toISOString(),
  checks: { postgres: { status: "up", latencyMs: 2 } },
};

describe("ApiClient", () => {
  it("parses a health report from the response envelope", async () => {
    const fetchStub = (async () =>
      new Response(JSON.stringify({ success: true, data: report }))) as typeof fetch;
    const client = new ApiClient({ baseUrl: "http://x/api/v1/", fetch: fetchStub });
    expect((await client.health()).service).toBe("api");
  });
  it("throws ApiError on non-health failures", async () => {
    const fetchStub = (async () => new Response("nope", { status: 500 })) as typeof fetch;
    await expect(
      new ApiClient({ baseUrl: "http://x", fetch: fetchStub }).health(),
    ).rejects.toBeInstanceOf(ApiError);
  });
});

describe("ApiClient.request", () => {
  const json = (status: number, body: unknown) =>
    new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

  it("unwraps the envelope, sends cookies and drops empty query values", async () => {
    const calls: { url: string; init: RequestInit }[] = [];
    const client = new ApiClient({
      baseUrl: "http://x/api/v1/",
      fetch: (async (url: string, init: RequestInit) => {
        calls.push({ url, init });
        return json(200, { success: true, data: { ok: 1 } });
      }) as unknown as typeof fetch,
    });
    expect(
      await client.request("GET", "/products", {
        query: { q: "a b", page: 2, empty: "", none: undefined },
      }),
    ).toEqual({ ok: 1 });
    expect(calls[0]!.url).toBe("http://x/api/v1/products?q=a+b&page=2");
    expect(calls[0]!.init.credentials).toBe("include");
  });

  it("refreshes once on 401 then retries, and surfaces server errors", async () => {
    const seen: string[] = [];
    let first = true;
    const client = new ApiClient({
      baseUrl: "http://x",
      fetch: (async (url: string) => {
        seen.push(url);
        if (url.endsWith("/auth/refresh")) return json(200, { success: true, data: {} });
        if (url.endsWith("/boom")) return json(400, { success: false, error: { message: "nope" } });
        if (first) {
          first = false;
          return json(401, { success: false, error: { message: "expired" } });
        }
        return json(200, { success: true, data: 7 });
      }) as unknown as typeof fetch,
    });
    expect(await client.request("GET", "/me")).toBe(7);
    expect(seen).toEqual(["http://x/me", "http://x/auth/refresh", "http://x/me"]);
    await expect(client.request("GET", "/boom")).rejects.toMatchObject({
      status: 400,
      message: "nope",
    });
  });
});

describe("default fetch", () => {
  it("is not invoked with the client as `this` (browser Illegal invocation)", async () => {
    const original = globalThis.fetch;
    let calledOnClient: boolean | undefined;
    globalThis.fetch = function (this: unknown) {
      calledOnClient = this instanceof ApiClient;
      return Promise.resolve(
        new Response(JSON.stringify({ success: true, data: 1 }), { status: 200 }),
      );
    } as typeof fetch;
    try {
      await new ApiClient({ baseUrl: "http://x" }).request("GET", "/a");
      expect(calledOnClient).toBe(false);
    } finally {
      globalThis.fetch = original;
    }
  });
});
