import { z } from "zod";
import { dedupeRaw } from "../core/hash.js";
import { HttpClient } from "../core/http.js";
import type { QuotaTracker } from "../core/quota.js";
import {
  ConnectorConfigError,
  noopLogger,
  type ConnectorDescriptor,
  type DataConnector,
  type FetchParams,
  type Logger,
  type NormalizedData,
  type RawData,
} from "../core/types.js";

const BASE = "https://youtube.googleapis.com/youtube/v3";

export const YOUTUBE_DESCRIPTOR: ConnectorDescriptor = {
  key: "youtube",
  name: "YouTube Data API v3",
  mode: "live",
  availabilityNote:
    "Official API; needs an API key. Quota is enforced by Google and tracked here. Views/likes/comments measure video engagement, not purchase demand. Statistics are snapshots at collection time.",
  officialDocsUrl: "https://developers.google.com/youtube/v3/docs",
  requiredCredentials: ["apiKey"],
  setupInstructions: [
    "In Google Cloud Console create a project and enable 'YouTube Data API v3'.",
    "Create an API key, restrict it to that API, and store it under Admin > Data Sources > YouTube > Credentials (field: apiKey).",
    "Check your real daily quota and the per-call cost of search.list in the Cloud Console quota page and set them in the source configuration (searchCost, dailyQuota).",
  ],
  metrics: ["video_views", "video_likes", "video_comments"],
  defaultDailyQuota: 10_000,
};

export interface YouTubeConfig {
  apiKey: string;
  /** Quota units charged by search.list. Defaults to 100 (historical documented cost); verify in Cloud Console. */
  searchCost?: number;
  /** Quota units for videos.list / channels.list. */
  listCost?: number;
  dailyQuota?: number;
  maxResultsPerKeyword?: number; // 1-50
  includeChannels?: boolean;
}

export interface YouTubeDeps {
  http?: HttpClient;
  quota: QuotaTracker;
  logger?: Logger;
}

const searchResponse = z.object({
  items: z.array(z.object({ id: z.object({ videoId: z.string().optional() }) })).default([]),
});
const statNum = z.string().regex(/^\d+$/).transform(Number).optional();
const videoItem = z.object({
  id: z.string(),
  snippet: z.object({
    publishedAt: z.string(),
    channelId: z.string(),
    channelTitle: z.string().optional(),
    title: z.string(),
    description: z.string().optional(),
  }),
  statistics: z
    .object({ viewCount: statNum, likeCount: statNum, commentCount: statNum })
    .default({}),
});
const videosResponse = z.object({ items: z.array(z.unknown()).default([]) });
const channelItem = z.object({
  id: z.string(),
  snippet: z.object({ title: z.string() }).optional(),
  statistics: z
    .object({
      subscriberCount: statNum,
      videoCount: statNum,
      viewCount: statNum,
      hiddenSubscriberCount: z.boolean().optional(),
    })
    .default({}),
});
const channelsResponse = z.object({ items: z.array(z.unknown()).default([]) });

type VideoItem = z.infer<typeof videoItem>;
type ChannelItem = z.infer<typeof channelItem>;

const BENGALI = /[ঀ-৿]/;

export class YouTubeConnector implements DataConnector {
  readonly source = "youtube";
  readonly descriptor = YOUTUBE_DESCRIPTOR;
  private readonly http: HttpClient;
  private readonly logger: Logger;

  constructor(
    private readonly config: YouTubeConfig,
    private readonly deps: YouTubeDeps,
  ) {
    this.logger = deps.logger ?? noopLogger;
    this.http = deps.http ?? new HttpClient({ logger: this.logger, minIntervalMs: 100 });
  }

  async connect(): Promise<void> {
    if (!this.config.apiKey) throw new ConnectorConfigError("YouTube apiKey is not configured");
  }

  private get searchCost() {
    return this.config.searchCost ?? 100;
  }
  private get listCost() {
    return this.config.listCost ?? 1;
  }

  private async call<T>(path: string, params: Record<string, string>, cost: number): Promise<T> {
    const qs = new URLSearchParams({ ...params, key: this.config.apiKey });
    return this.http.getJson<T>(`${BASE}/${path}?${qs}`, {
      quota: {
        tracker: this.deps.quota,
        source: this.source,
        units: cost,
        ...(this.config.dailyQuota !== undefined ? { limit: this.config.dailyQuota } : {}),
      },
      // 403 quotaExceeded is final for the day; rateLimitExceeded is a transient 403 worth retrying.
      classify: (status, body) => {
        const reason = (body as { error?: { errors?: { reason?: string }[] } } | undefined)?.error
          ?.errors?.[0]?.reason;
        if (status === 403 && reason === "quotaExceeded") return "quota";
        if (status === 403 && reason === "rateLimitExceeded") return "retry";
        if (status === 400 || status === 401 || status === 403 || status === 404) return "fatal";
        return undefined;
      },
    });
  }

  async healthCheck(): Promise<boolean> {
    try {
      await this.connect();
      await this.call(
        "videos",
        { part: "id", chart: "mostPopular", regionCode: "US", maxResults: "1" },
        this.listCost,
      );
      return true;
    } catch (err) {
      this.logger.warn("YouTube health check failed", {
        error: err instanceof Error ? err.message : String(err),
      });
      return false;
    }
  }

  async fetchData(params: FetchParams): Promise<RawData[]> {
    await this.connect();
    const maxResults = String(Math.min(50, Math.max(1, this.config.maxResultsPerKeyword ?? 25)));
    const collectedAt = new Date();
    const out: RawData[] = [];
    const channelIds = new Set<string>();
    const pending: { video: VideoItem; keyword: string }[] = [];

    for (const keyword of params.keywords) {
      const search = searchResponse.parse(
        await this.call(
          "search",
          {
            part: "snippet",
            type: "video",
            q: keyword,
            regionCode: params.country.toUpperCase(),
            relevanceLanguage: BENGALI.test(keyword) ? "bn" : "en",
            maxResults,
            ...(params.startDate ? { publishedAfter: params.startDate.toISOString() } : {}),
            ...(params.endDate ? { publishedBefore: params.endDate.toISOString() } : {}),
          },
          this.searchCost,
        ),
      );
      const ids = [
        ...new Set(search.items.map((i) => i.id.videoId).filter((x): x is string => !!x)),
      ];
      if (ids.length === 0) continue;

      const videos = videosResponse.parse(
        await this.call("videos", { part: "snippet,statistics", id: ids.join(",") }, this.listCost),
      );
      for (const item of videos.items) {
        const parsed = videoItem.safeParse(item);
        if (!parsed.success) {
          this.logger.warn("dropping invalid video item", {
            keyword,
            issue: parsed.error.issues[0]?.message,
          });
          continue;
        }
        channelIds.add(parsed.data.snippet.channelId);
        pending.push({ video: parsed.data, keyword });
      }
    }

    const channels = new Map<string, ChannelItem>();
    if (this.config.includeChannels && channelIds.size > 0) {
      const all = [...channelIds];
      for (let i = 0; i < all.length; i += 50) {
        const res = channelsResponse.parse(
          await this.call(
            "channels",
            { part: "snippet,statistics", id: all.slice(i, i + 50).join(",") },
            this.listCost,
          ),
        );
        for (const c of res.items) {
          const parsed = channelItem.safeParse(c);
          if (parsed.success) channels.set(parsed.data.id, parsed.data);
        }
      }
    }

    for (const { video, keyword } of pending) {
      out.push({
        externalId: video.id,
        keyword,
        countryCode: params.country.toUpperCase(),
        collectedAt,
        payload: {
          video,
          channel: channels.get(video.snippet.channelId) ?? null,
          query: { keyword, country: params.country },
        },
      });
    }
    return dedupeRaw(out);
  }

  async normalize(data: RawData[]): Promise<NormalizedData[]> {
    const out: NormalizedData[] = [];
    for (const raw of data) {
      const payload = raw.payload as { video: VideoItem; channel: ChannelItem | null };
      const v = payload.video;
      const stats = v.statistics;
      const base = {
        observedAt: raw.collectedAt,
        countryCode: raw.countryCode,
        ...(raw.keyword ? { keyword: raw.keyword } : {}),
        provenance: "verified" as const,
        dimensions: {
          videoId: v.id,
          title: v.snippet.title,
          channelId: v.snippet.channelId,
          channelTitle: v.snippet.channelTitle ?? null,
          publishedAt: v.snippet.publishedAt,
          ...(payload.channel?.statistics.subscriberCount !== undefined &&
          !payload.channel.statistics.hiddenSubscriberCount
            ? { channelSubscribers: payload.channel.statistics.subscriberCount }
            : {}),
        },
        attribution: {
          source: "YouTube Data API v3",
          url: `https://www.youtube.com/watch?v=${v.id}`,
        },
      };
      const methodology = (what: string) =>
        `Public ${what} count of one YouTube video returned by search for the keyword, as a snapshot at collection time. Measures engagement with video content, not purchases or product demand.`;
      // Absent counts (hidden likes, disabled comments) are skipped, never zero-filled.
      if (stats.viewCount !== undefined)
        out.push({
          ...base,
          metric: "video_views",
          value: stats.viewCount,
          unit: "views",
          externalId: `${v.id}|views`,
          methodology: methodology("view"),
        });
      if (stats.likeCount !== undefined)
        out.push({
          ...base,
          metric: "video_likes",
          value: stats.likeCount,
          unit: "likes",
          externalId: `${v.id}|likes`,
          methodology: methodology("like"),
        });
      if (stats.commentCount !== undefined)
        out.push({
          ...base,
          metric: "video_comments",
          value: stats.commentCount,
          unit: "comments",
          externalId: `${v.id}|comments`,
          methodology: methodology("comment"),
        });
    }
    return out;
  }
}
