export const TREND_STATUSES = [
  "emerging",
  "trending",
  "viral",
  "seasonal",
  "stable",
  "declining",
  "insufficient_data",
] as const;
export type TrendStatus = (typeof TREND_STATUSES)[number];

export const SCORE_KINDS = [
  "demand",
  "growth",
  "competition",
  "opportunity",
  "confidence",
] as const;
export type ScoreKind = (typeof SCORE_KINDS)[number];
