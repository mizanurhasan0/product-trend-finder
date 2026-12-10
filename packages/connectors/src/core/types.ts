import type { DataProvenance } from "@gpi/shared-types";

export interface RawData {
  /** Stable identifier in the source system (video id, listing id, ...). */
  externalId?: string;
  /** Source payload, stored as-is in `raw_observations.payload`. */
  payload: unknown;
  collectedAt: Date;
  countryCode: string;
  keyword?: string;
}

export interface NormalizedListing {
  externalId: string;
  title: string;
  url?: string;
  price: number;
  currency: string;
  categoryName?: string;
  ratingAvg?: number;
  reviewCount?: number;
  seller?: { externalId: string; name: string };
}

export interface NormalizedData {
  metric: string;
  value: number;
  unit?: string;
  observedAt: Date;
  countryCode: string;
  keyword?: string;
  provenance: DataProvenance;
  /** What the number means and what it must NOT be used for. Stored with every observation. */
  methodology: string;
  dimensions?: Record<string, unknown>;
  externalId?: string;
  attribution: { source: string; url?: string };
  /** Present for marketplace listing observations; also written to listing/price tables. */
  listing?: NormalizedListing;
}

export interface FetchParams {
  country: string;
  keywords: string[];
  startDate?: Date;
  endDate?: Date;
}

export interface DataConnector {
  readonly source: string;
  connect(): Promise<void>;
  fetchData(params: FetchParams): Promise<RawData[]>;
  normalize(data: RawData[]): Promise<NormalizedData[]>;
  healthCheck(): Promise<boolean>;
}

/**
 * - `live`: calls an official API (needs credentials)
 * - `dataset_only`: no programmatic access is used; data arrives via CSV/JSON import
 * - `unavailable`: neither API nor import is implemented yet
 */
export type ConnectorMode = "live" | "dataset_only" | "unavailable";

export interface ConnectorDescriptor {
  key: string;
  name: string;
  mode: ConnectorMode;
  /** Why this mode, in plain words; shown in the admin UI as a data-availability warning. */
  availabilityNote: string;
  officialDocsUrl?: string;
  requiredCredentials: string[];
  setupInstructions: string[];
  /** Import profile accepted by `POST /admin/sources/:id/import`, when applicable. */
  importProfile?: string;
  metrics: string[];
  /** Daily quota units this connector accounts for, when it has an API quota. */
  defaultDailyQuota?: number;
}

export interface Logger {
  debug(msg: string, meta?: Record<string, unknown>): void;
  info(msg: string, meta?: Record<string, unknown>): void;
  warn(msg: string, meta?: Record<string, unknown>): void;
  error(msg: string, meta?: Record<string, unknown>): void;
}

export const noopLogger: Logger = { debug() {}, info() {}, warn() {}, error() {} };

export class ConnectorConfigError extends Error {
  override name = "ConnectorConfigError";
}
export class ConnectorUnsupportedError extends Error {
  override name = "ConnectorUnsupportedError";
}
export class QuotaExceededError extends Error {
  override name = "QuotaExceededError";
}
export class HttpError extends Error {
  override name = "HttpError";
  constructor(
    message: string,
    readonly status: number,
    readonly body?: unknown,
  ) {
    super(message);
  }
}
