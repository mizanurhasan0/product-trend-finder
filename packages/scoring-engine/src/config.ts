import type { ScoreKind } from "@gpi/shared-types";

/** Bump when any weight, threshold or formula changes. Stored with every score and in `score_versions`. */
export const SCORING_CONFIG_VERSION = "2026.1";

export const OPPORTUNITY_WEIGHTS = {
  demand: 0.3,
  growth: 0.2,
  profitPotential: 0.2,
  supplyOpportunity: 0.15, // 100 - competition
  trendReliability: 0.15, // the confidence score
} as const;

export const SCORING_CONFIG = {
  version: SCORING_CONFIG_VERSION,
  weights: OPPORTUNITY_WEIGHTS,
  /** Growth 0% maps to 50; +/-100% maps to 100 / 0. */
  growthScale: { neutral: 50, pctPerPoint: 2 },
  /** A viral spike is not sustained growth: the growth sub-score is capped. */
  viralGrowthCap: 85,
  competition: {
    minListings: 5, // fewer listings than this is too thin to call
    listingsAtMax: 500, // log scale saturates here
    sellersAtMax: 100,
    listingWeight: 0.6,
    sellerWeight: 0.4,
  },
  profit: { marginAtMaxPct: 40 }, // 40% gross margin or better scores 100
  confidence: {
    fullSampleSize: 52, // observations per series for full sample credit
    freshDays: 14, // no freshness penalty up to this age
    staleDays: 90, // freshness factor floor reached here
    freshnessFloor: 0.5,
    parts: { sample: 0.35, coverage: 0.25, corroboration: 0.2, completeness: 0.2 },
    sourceKindsMax: 3, // search, marketplace, video
  },
  minimumKeywordsForTrend: 1,
} as const;

export const SCORE_KIND_RANGE: Record<ScoreKind, readonly [number, number]> = {
  demand: [0, 100],
  growth: [0, 100],
  competition: [0, 100],
  opportunity: [0, 100],
  confidence: [0, 100],
};
