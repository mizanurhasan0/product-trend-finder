import { OPPORTUNITY_WEIGHTS, SCORING_CONFIG, SCORING_CONFIG_VERSION } from "./config.js";
import type {
  ComponentName,
  OpportunityBreakdown,
  ScoreComponent,
  ScoreInput,
  ScoreResult,
  TrendEvidence,
} from "./types.js";

const clamp = (v: number, lo = 0, hi = 100) => Math.min(hi, Math.max(lo, v));
const round2 = (v: number) => Math.round(v * 100) / 100;
const mean = (xs: number[]) => xs.reduce((a, b) => a + b, 0) / xs.length;
const logScale = (value: number, atMax: number) =>
  clamp((100 * Math.log10(1 + value)) / Math.log10(1 + atMax));
const ageDays = (iso: string, now: Date) => (now.getTime() - Date.parse(iso)) / 86_400_000;

function usableTrends(trends: TrendEvidence[]): TrendEvidence[] {
  return trends.filter(
    (t) =>
      t.status !== "insufficient_data" &&
      Number.isFinite(t.recentMean) &&
      Number.isFinite(t.growthPct),
  );
}

/**
 * Deterministic, explainable scoring. Nothing is computed from missing data:
 *  - demand/growth come only from analysed search-interest series (a RELATIVE index, so demand here means
 *    "relative search interest strength", never sales volume);
 *  - competition needs a real listing snapshot (a count of imported listings, never a measure of sales);
 *  - profit potential needs a user/licensed unit cost;
 *  - opportunity needs demand, growth AND competition; missing optional terms are dropped and the remaining weights
 *    renormalised, with the lost weight reported as `weightCoverage`.
 */
export function scoreProduct(input: ScoreInput): ScoreResult {
  const C = SCORING_CONFIG;
  const missing: string[] = [];
  const warnings: string[] = [];
  const trends = usableTrends(input.searchTrends);
  const skipped = input.searchTrends.length - trends.length;
  if (skipped > 0)
    warnings.push(`${skipped} keyword series were excluded (insufficient or stale data).`);

  let demand: number | null = null;
  let growth: number | null = null;
  if (trends.length >= C.minimumKeywordsForTrend) {
    demand = round2(clamp(mean(trends.map((t) => t.recentMean))));
    let g = clamp(
      mean(trends.map((t) => C.growthScale.neutral + t.growthPct / C.growthScale.pctPerPoint)),
    );
    if (trends.some((t) => t.status === "viral")) {
      g = Math.min(g, C.viralGrowthCap);
      warnings.push(
        "A keyword is in a viral spike; growth is capped because a spike is not sustained growth.",
      );
    }
    growth = round2(g);
  } else {
    missing.push("search_interest_trend");
  }

  let competition: number | null = null;
  const L = input.listings;
  if (L && L.listingCount >= C.competition.minListings) {
    competition = round2(
      C.competition.listingWeight * logScale(L.listingCount, C.competition.listingsAtMax) +
        C.competition.sellerWeight * logScale(L.sellerCount, C.competition.sellersAtMax),
    );
  } else {
    missing.push("marketplace_listings");
  }

  let profit: number | null = null;
  if (input.cost && L?.priceMedian && L.currency === input.cost.currency && L.priceMedian > 0) {
    const margin = ((L.priceMedian - input.cost.unitCostLanded) / L.priceMedian) * 100;
    profit = round2(clamp((margin / C.profit.marginAtMaxPct) * 100));
  } else {
    missing.push("unit_cost");
  }

  // ---- confidence (always computable when any evidence exists)
  let confidence: number | null = null;
  const hasAnyEvidence = trends.length > 0 || competition !== null;
  if (hasAnyEvidence) {
    const cf = C.confidence;
    const sample = trends.length
      ? mean(trends.map((t) => Math.min(1, t.n / cf.fullSampleSize)))
      : 0;
    const coverage = trends.length ? mean(trends.map((t) => t.coverage)) : 0;
    const kinds =
      (trends.length ? 1 : 0) +
      (L && L.listingCount >= C.competition.minListings ? 1 : 0) +
      (input.engagement.some((e) => e.observationCount > 0) ? 1 : 0);
    const corroboration = Math.min(1, kinds / cf.sourceKindsMax);
    const present = [demand, growth, competition, profit].filter((v) => v !== null).length;
    const completeness = present / 4;
    const latest = [...trends.map((t) => t.lastDate), ...(L?.asOf ? [L.asOf] : [])]
      .map((d) => ageDays(d, input.now))
      .reduce((a, b) => Math.min(a, b), Infinity);
    const freshness = Number.isFinite(latest)
      ? clamp(
          1 - ((latest - cf.freshDays) / (cf.staleDays - cf.freshDays)) * (1 - cf.freshnessFloor),
          cf.freshnessFloor,
          1,
        )
      : cf.freshnessFloor;
    if (freshness < 1)
      warnings.push(`Newest evidence is ${Math.round(latest)} days old; confidence reduced.`);
    const base =
      cf.parts.sample * sample +
      cf.parts.coverage * coverage +
      cf.parts.corroboration * corroboration +
      cf.parts.completeness * completeness;
    confidence = round2(clamp(base * freshness * 100));
  }

  // ---- opportunity
  const terms: { term: OpportunityBreakdown["term"]; value: number | null }[] = [
    { term: "demand", value: demand },
    { term: "growth", value: growth },
    { term: "profitPotential", value: profit },
    { term: "supplyOpportunity", value: competition === null ? null : 100 - competition },
    { term: "trendReliability", value: confidence },
  ];
  const availableWeight = terms.reduce(
    (a, t) => a + (t.value === null ? 0 : OPPORTUNITY_WEIGHTS[t.term]),
    0,
  );
  const breakdown: OpportunityBreakdown[] = terms.map((t) => ({
    term: t.term,
    weight: OPPORTUNITY_WEIGHTS[t.term],
    effectiveWeight:
      t.value === null || availableWeight === 0 ? 0 : OPPORTUNITY_WEIGHTS[t.term] / availableWeight,
    value: t.value,
    used: t.value !== null,
  }));
  const required = demand !== null && growth !== null && competition !== null;
  const opportunity = required
    ? round2(breakdown.reduce((a, b) => a + (b.value ?? 0) * b.effectiveWeight, 0))
    : null;
  if (!required) {
    warnings.push(
      "Opportunity needs demand, growth and competition evidence; it was not computed from partial inputs.",
    );
  } else if (profit === null) {
    warnings.push(
      "Profit potential is missing (no unit cost supplied); its weight was redistributed.",
    );
  }

  const comp = (
    name: ComponentName,
    score: number | null,
    explanation: string,
  ): ScoreComponent => ({
    name,
    score,
    provenance: score === null ? "missing" : "estimated",
    explanation,
  });
  const components: ScoreComponent[] = [
    comp(
      "demand",
      demand,
      demand === null
        ? "No usable search-interest series. Missing, not zero."
        : `Mean recent search-interest index across ${trends.length} keyword series. A relative 0-100 index, not search or sales volume.`,
    ),
    comp(
      "growth",
      growth,
      growth === null
        ? "No usable search-interest series. Missing, not zero."
        : `50 + growth%/${C.growthScale.pctPerPoint} per series (0% change = 50), averaged; viral spikes capped at ${C.viralGrowthCap}.`,
    ),
    comp(
      "competition",
      competition,
      competition === null
        ? `Needs at least ${C.competition.minListings} listings from an imported marketplace snapshot.`
        : `Log-scaled listing count (${L?.listingCount}) and seller count (${L?.sellerCount}) in the imported snapshot. Listing count is not sales.`,
    ),
    comp(
      "profitPotential",
      profit,
      profit === null
        ? "Needs a user-supplied landed unit cost and a marketplace price in the same currency."
        : "Gross margin of the median listed price over the supplied landed cost.",
    ),
    comp(
      "confidence",
      confidence,
      confidence === null
        ? "No evidence."
        : "Sample size, coverage, source corroboration, completeness, with a freshness penalty.",
    ),
  ];

  return {
    configVersion: SCORING_CONFIG_VERSION,
    status: opportunity === null ? "insufficient_data" : "scored",
    demand,
    growth,
    competition,
    opportunity,
    confidence,
    components,
    opportunityBreakdown: breakdown,
    weightCoverage: round2(availableWeight),
    missing,
    warnings,
    evidenceSummary: {
      trendObservationIds: trends.flatMap((t) => t.observationIds),
      keywords: trends.map((t) => t.keywordText),
    },
  };
}
