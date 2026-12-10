import { type HttpClient } from "./core/http.js";
import type { QuotaTracker } from "./core/quota.js";
import {
  ConnectorConfigError,
  type ConnectorDescriptor,
  type DataConnector,
  type Logger,
} from "./core/types.js";
import {
  BBS_DESCRIPTOR,
  BbsConnector,
  NBR_DESCRIPTOR,
  NbrConnector,
} from "./providers/gov-datasets.js";
import { DARAZ_DESCRIPTOR, DarazConnector } from "./providers/daraz.js";
import {
  DEMO_MARKETPLACE_DESCRIPTOR,
  DEMO_TRENDS_DESCRIPTOR,
  DemoMarketplaceConnector,
  DemoTrendsConnector,
} from "./providers/demo.js";
import { GOOGLE_TRENDS_DESCRIPTOR, GoogleTrendsConnector } from "./providers/google-trends.js";
import { LICENSED_DESCRIPTOR, LicensedProviderConnector } from "./providers/licensed.js";
import {
  META_DESCRIPTOR,
  PUBLIC_WEB_DESCRIPTOR,
  UnavailableConnector,
} from "./providers/unavailable.js";
import { YOUTUBE_DESCRIPTOR, YouTubeConnector, type YouTubeConfig } from "./providers/youtube.js";

export const DESCRIPTORS: ConnectorDescriptor[] = [
  GOOGLE_TRENDS_DESCRIPTOR,
  YOUTUBE_DESCRIPTOR,
  DARAZ_DESCRIPTOR,
  META_DESCRIPTOR,
  BBS_DESCRIPTOR,
  NBR_DESCRIPTOR,
  PUBLIC_WEB_DESCRIPTOR,
  LICENSED_DESCRIPTOR,
  DEMO_MARKETPLACE_DESCRIPTOR,
  DEMO_TRENDS_DESCRIPTOR,
];

export function getDescriptor(key: string): ConnectorDescriptor | undefined {
  return DESCRIPTORS.find((d) => d.key === key);
}

export interface ConnectorContext {
  /** Non-secret source configuration (data_sources.config). */
  config: Record<string, unknown>;
  /** Decrypted credentials (source_credentials). Never logged or returned by the API. */
  credentials: Record<string, string>;
  quota: QuotaTracker;
  logger?: Logger;
  http?: HttpClient;
}

export function createConnector(key: string, ctx: ConnectorContext): DataConnector {
  switch (key) {
    case "youtube": {
      const apiKey = ctx.credentials.apiKey;
      if (!apiKey) throw new ConnectorConfigError("YouTube apiKey credential is missing");
      const c = ctx.config;
      const cfg: YouTubeConfig = {
        apiKey,
        ...(typeof c.searchCost === "number" ? { searchCost: c.searchCost } : {}),
        ...(typeof c.listCost === "number" ? { listCost: c.listCost } : {}),
        ...(typeof c.dailyQuota === "number" ? { dailyQuota: c.dailyQuota } : {}),
        ...(typeof c.maxResultsPerKeyword === "number"
          ? { maxResultsPerKeyword: c.maxResultsPerKeyword }
          : {}),
        ...(typeof c.includeChannels === "boolean" ? { includeChannels: c.includeChannels } : {}),
      };
      return new YouTubeConnector(cfg, {
        quota: ctx.quota,
        ...(ctx.logger ? { logger: ctx.logger } : {}),
        ...(ctx.http ? { http: ctx.http } : {}),
      });
    }
    case "google_trends":
      return new GoogleTrendsConnector();
    case "daraz":
      return new DarazConnector();
    case "bbs":
      return new BbsConnector();
    case "nbr":
      return new NbrConnector();
    case "licensed_provider":
      return new LicensedProviderConnector(
        typeof ctx.config.providerName === "string" ? ctx.config.providerName : undefined,
      );
    case "meta":
      return new UnavailableConnector("meta", META_DESCRIPTOR);
    case "demo_marketplace":
      return new DemoMarketplaceConnector();
    case "demo_trends":
      return new DemoTrendsConnector();
    case "public_web":
      return new UnavailableConnector("public_web", PUBLIC_WEB_DESCRIPTOR);
    default:
      throw new ConnectorConfigError(`Unknown connector "${key}"`);
  }
}

/**
 * Connector for the normalization step: needs no credentials because normalize() never touches the
 * network. (YouTube is given a placeholder key that is never sent anywhere.)
 */
export function createNormalizer(key: string, quota: QuotaTracker): DataConnector {
  if (key === "youtube") return new YouTubeConnector({ apiKey: "normalize-only" }, { quota });
  return createConnector(key, { config: {}, credentials: {}, quota });
}
