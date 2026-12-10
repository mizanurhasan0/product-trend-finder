import type { DataProvenance, TrendStatus } from "@gpi/shared-types";
import type { OPPORTUNITY_WEIGHTS } from "./config.js";

/** One analysed series (output of the analytics engine) for a keyword linked to the product. */
export interface TrendEvidence {
  keywordId: string;
  keywordText: string;
  metric: string; // e.g. search_interest_index
  status: TrendStatus;
  n: number;
  coverage: number; // 0..1
  recentMean: number;
  growthPct: number;
  lastDate: string; // ISO date of the latest observation
  /** normalized_observation ids that support this analysis */
  observationIds: string[];
}

export interface ListingEvidence {
  listingCount: number;
  sellerCount: number;
  priceMedian: number | null;
  currency: string | null;
  asOf: string | null;
}

export interface EngagementEvidence {
  metric: string; // video_views | video_likes | video_comments
  observationCount: number;
  lastDate: string | null;
}

/** User/licensed supplied unit cost. Never guessed. */
export interface CostEvidence {
  unitCostLanded: number;
  currency: string;
  provenance: DataProvenance;
}

export interface ScoreInput {
  now: Date;
  /** Only the search-interest series participate in demand/growth. Other trend metrics are not demand. */
  searchTrends: TrendEvidence[];
  listings: ListingEvidence | null;
  engagement: EngagementEvidence[];
  cost: CostEvidence | null;
}

export type ComponentName = "demand" | "growth" | "competition" | "profitPotential" | "confidence";

export interface ScoreComponent {
  name: ComponentName;
  score: number | null;
  provenance: DataProvenance;
  /** Plain-language formula/inputs, or the reason the score is missing. */
  explanation: string;
}

export interface OpportunityBreakdown {
  term: keyof typeof OPPORTUNITY_WEIGHTS;
  weight: number;
  effectiveWeight: number; // after renormalising over available terms
  value: number | null;
  used: boolean;
}

export interface ScoreResult {
  configVersion: string;
  status: "scored" | "insufficient_data";
  demand: number | null;
  growth: number | null;
  competition: number | null;
  opportunity: number | null;
  confidence: number | null;
  components: ScoreComponent[];
  opportunityBreakdown: OpportunityBreakdown[];
  /** Share of the full opportunity weight that had real data (1 = every term present). */
  weightCoverage: number;
  missing: string[];
  warnings: string[];
  evidenceSummary: { trendObservationIds: string[]; keywords: string[] };
}
