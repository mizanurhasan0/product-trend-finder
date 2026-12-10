/**
 * Every metric shown to a user carries one of these labels. The platform never presents an
 * estimate or an AI-generated statement as a verified fact.
 */
export const DATA_PROVENANCE = [
  "verified", // observed directly from an official API, licensed provider or user-provided dataset
  "estimated", // derived from verified inputs by a documented formula
  "ai_generated", // produced by an LLM from retrieved evidence; always a recommendation/insight
  "historical", // an observation older than the freshness window for its source
  "missing", // no data available
] as const;
export type DataProvenance = (typeof DATA_PROVENANCE)[number];

/** Metadata that must accompany every metric (source, date, methodology, availability). */
export interface MetricMeta {
  provenance: DataProvenance;
  source: string;
  observedAt: string | null; // ISO-8601
  methodology: string;
  availability: "available" | "partial" | "unavailable";
}
