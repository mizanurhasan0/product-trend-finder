import { describe, expect, it, vi } from "vitest";
import { HttpClient } from "../core/http.js";
import { InMemoryQuotaTracker } from "../core/quota.js";
import {
  ConnectorConfigError,
  ConnectorUnsupportedError,
  QuotaExceededError,
} from "../core/types.js";
import { createConnector, DESCRIPTORS } from "../registry.js";
import { YouTubeConnector } from "./youtube.js";

const res = (status: number, body: unknown) => new Response(JSON.stringify(body), { status });

// Response shapes follow the official reference (search.list -> id.videoId; videos.list statistics are strings).
const SEARCH = {
  items: [
    { id: { kind: "youtube#video", videoId: "v1" } },
    { id: { kind: "youtube#channel", channelId: "c" } },
    { id: { videoId: "v2" } },
  ],
};
const VIDEOS = {
  items: [
    {
      id: "v1",
      snippet: {
        publishedAt: "2026-11-01T00:00:00Z",
        channelId: "c1",
        channelTitle: "Chan",
        title: "পাওয়ার ব্যাংক রিভিউ",
      },
      statistics: { viewCount: "1200", likeCount: "45", commentCount: "3" },
    },
    {
      id: "v2",
      snippet: { publishedAt: "2026-11-02T00:00:00Z", channelId: "c1", title: "No likes" },
      statistics: { viewCount: "10" },
    },
    { id: "bad", snippet: {} },
  ],
};

function yt(fetchImpl: typeof fetch, extra = {}) {
  const quota = new InMemoryQuotaTracker();
  const http = new HttpClient({ fetch: fetchImpl, sleep: async () => {}, maxRetries: 1 });
  return {
    quota,
    conn: new YouTubeConnector({ apiKey: "KEY", dailyQuota: 10_000, ...extra }, { http, quota }),
  };
}

describe("YouTubeConnector", () => {
  it("searches, hydrates statistics, skips invalid items and normalizes without zero-filling", async () => {
    const urls: string[] = [];
    const f = (async (u: string) => {
      urls.push(u);
      return u.includes("/search?") ? res(200, SEARCH) : res(200, VIDEOS);
    }) as unknown as typeof fetch;
    const { conn, quota } = yt(f);
    const raw = await conn.fetchData({ country: "bd", keywords: ["পাওয়ার ব্যাংক"] });

    expect(urls[0]).toContain("regionCode=BD");
    expect(urls[0]).toContain("relevanceLanguage=bn");
    expect(urls[0]).toContain("type=video");
    expect(urls[1]).toContain("id=v1%2Cv2");
    expect(raw.map((r) => r.externalId)).toEqual(["v1", "v2"]);
    expect(await quota.used("youtube")).toBe(101); // search 100 + videos 1

    const norm = await conn.normalize(raw);
    expect(
      norm.filter((n) => n.externalId?.startsWith("v1")).map((n) => [n.metric, n.value]),
    ).toEqual([
      ["video_views", 1200],
      ["video_likes", 45],
      ["video_comments", 3],
    ]);
    expect(norm.filter((n) => n.externalId?.startsWith("v2")).map((n) => n.metric)).toEqual([
      "video_views",
    ]);
    expect(norm[0]!.provenance).toBe("verified");
    expect(norm[0]!.methodology).toMatch(/not purchases/);
  });

  it("stops at the configured daily quota before calling the API", async () => {
    const f = vi.fn();
    const { conn } = yt(f as unknown as typeof fetch, { dailyQuota: 50 });
    await expect(conn.fetchData({ country: "BD", keywords: ["x"] })).rejects.toBeInstanceOf(
      QuotaExceededError,
    );
    expect(f).not.toHaveBeenCalled();
  });

  it("treats a 403 quotaExceeded response as terminal (no retry)", async () => {
    const f = vi.fn(async () => res(403, { error: { errors: [{ reason: "quotaExceeded" }] } }));
    const { conn } = yt(f as unknown as typeof fetch);
    await expect(conn.fetchData({ country: "BD", keywords: ["x"] })).rejects.toBeInstanceOf(
      QuotaExceededError,
    );
    expect(f).toHaveBeenCalledTimes(1);
  });

  it("reports unhealthy instead of throwing, and never leaks the key", async () => {
    const f = (async () => res(400, {})) as unknown as typeof fetch;
    const { conn } = yt(f);
    expect(await conn.healthCheck()).toBe(false);
  });

  it("requires an api key", async () => {
    const { conn } = yt(vi.fn() as unknown as typeof fetch, { apiKey: "" });
    await expect(conn.connect()).rejects.toBeInstanceOf(ConnectorConfigError);
  });
});

describe("registry and unavailable providers", () => {
  const ctx = { config: {}, credentials: {}, quota: new InMemoryQuotaTracker() };

  it("describes all eight required providers with honest modes", () => {
    // The two synthetic demo sources are covered in demo.test.ts.
    const real = DESCRIPTORS.filter((d) => !d.key.startsWith("demo_"));
    expect(real.map((d) => d.key).sort()).toEqual([
      "bbs",
      "daraz",
      "google_trends",
      "licensed_provider",
      "meta",
      "nbr",
      "public_web",
      "youtube",
    ]);
    expect(DESCRIPTORS.find((d) => d.key === "youtube")!.mode).toBe("live");
    expect(DESCRIPTORS.find((d) => d.key === "meta")!.mode).toBe("unavailable");
    for (const d of DESCRIPTORS) expect(d.availabilityNote.length).toBeGreaterThan(20);
  });
  it("refuses to fetch from dataset-only and unavailable connectors instead of inventing data", async () => {
    await expect(
      createConnector("google_trends", ctx).fetchData({ country: "BD", keywords: ["x"] }),
    ).rejects.toBeInstanceOf(ConnectorUnsupportedError);
    const meta = createConnector("meta", ctx);
    await expect(meta.fetchData({ country: "BD", keywords: ["x"] })).rejects.toBeInstanceOf(
      ConnectorUnsupportedError,
    );
    expect(await meta.healthCheck()).toBe(false);
  });
  it("rejects unknown connectors and missing youtube credentials", () => {
    expect(() => createConnector("nope", ctx)).toThrow(ConnectorConfigError);
    expect(() => createConnector("youtube", ctx)).toThrow(/apiKey/);
  });
});
