/** BullMQ queue names, shared by the API (producers) and the data worker (consumers). */
export const QUEUE_NAMES = {
  trendCollection: "trend-collection",
  marketplaceCollection: "marketplace-collection",
  youtubeCollection: "youtube-collection",
  governmentDataImport: "government-data-import",
  productNormalization: "product-normalization",
  embeddingGeneration: "embedding-generation",
  trendDetection: "trend-detection",
  scoring: "scoring",
  aiReportGeneration: "ai-report-generation",
  alerts: "alerts",
} as const;
export type QueueName = (typeof QUEUE_NAMES)[keyof typeof QUEUE_NAMES];
export const ALL_QUEUE_NAMES: readonly QueueName[] = Object.values(QUEUE_NAMES);

/** Retry/backoff/retention policy applied to every queue unless a job overrides it. */
export const DEFAULT_JOB_OPTIONS = {
  attempts: 5,
  backoff: { type: "exponential", delay: 5_000 },
  removeOnComplete: { age: 24 * 3600, count: 1_000 },
  removeOnFail: { age: 14 * 24 * 3600 }, // keep failures for inspection/retry in the admin UI
} as const;

/** Which collection queue serves a data source. */
export function collectionQueueFor(sourceKey: string): QueueName {
  switch (sourceKey) {
    case "youtube":
      return QUEUE_NAMES.youtubeCollection;
    case "daraz":
      return QUEUE_NAMES.marketplaceCollection;
    case "bbs":
    case "nbr":
      return QUEUE_NAMES.governmentDataImport;
    default:
      return QUEUE_NAMES.trendCollection;
  }
}

/** Which queue normalizes a data source's raw observations. */
export function normalizationQueueFor(sourceKey: string): QueueName {
  return sourceKey === "bbs" || sourceKey === "nbr"
    ? QUEUE_NAMES.governmentDataImport
    : QUEUE_NAMES.productNormalization;
}

export interface CollectionJobData {
  collectionJobId?: string; // absent for scheduler-created jobs; the processor creates the row
  sourceKey: string;
  country: string;
  keywords: string[];
  startDate?: string;
  endDate?: string;
}

export interface NormalizationJobData {
  sourceKey: string;
  rawObservationIds: string[];
}

/** Re-analyse trends for a country (all keywords, or a subset), then optionally re-score affected products. */
export interface TrendDetectionJobData {
  country: string;
  keywordIds?: string[];
  /** Score products whose keywords were analysed once detection finishes. Default true. */
  thenScore?: boolean;
}

export interface ScoringJobData {
  country: string;
  productIds?: string[];
}

/**
 * Trend detection requests are coalesced: bursts (many normalization batches, several keyword edits) within a short
 * window share one job id and run once, shortly after the last burst. Completed jobs are removed so that data arriving
 * later is analysed by a new job (a retained completed job would block its id for the retention period).
 */
export const TREND_DETECTION_COALESCE_MS = 20_000;
export function trendDetectionRequest(country: string, now: number = Date.now()) {
  return {
    jobId: `trend-${country}-${Math.floor(now / TREND_DETECTION_COALESCE_MS)}`,
    opts: {
      delay: TREND_DETECTION_COALESCE_MS / 2,
      removeOnComplete: true,
      removeOnFail: { age: 24 * 3600 },
    },
  } as const;
}

export interface AiReportJobData {
  reportId: string;
}

export interface EmbeddingJobData {
  ownerType: "product";
  ownerIds: string[];
}

/** Evaluate alerts; omit ids to evaluate every active alert. */
export interface AlertsJobData {
  alertIds?: string[];
}
