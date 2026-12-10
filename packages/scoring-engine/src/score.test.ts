import { describe, expect, it } from "vitest";
import { OPPORTUNITY_WEIGHTS, scoreProduct, type ScoreInput, type TrendEvidence } from "./index.js";

const now = new Date("2026-12-01T00:00:00Z");
const trend = (o: Partial<TrendEvidence> = {}): TrendEvidence => ({
  keywordId: "k1",
  keywordText: "power bank",
  metric: "search_interest_index",
  status: "trending",
  n: 52,
  coverage: 1,
  recentMean: 70,
  growthPct: 40,
  lastDate: "2026-11-29",
  observationIds: ["o1", "o2"],
  ...o,
});
const base = (o: Partial<ScoreInput> = {}): ScoreInput => ({
  now,
  searchTrends: [trend()],
  listings: {
    listingCount: 60,
    sellerCount: 20,
    priceMedian: 1000,
    currency: "BDT",
    asOf: "2026-11-28",
  },
  engagement: [{ metric: "video_views", observationCount: 5, lastDate: "2026-11-20" }],
  cost: null,
  ...o,
});

describe("opportunity weights", () => {
  it("sum to exactly 1", () => {
    expect(Object.values(OPPORTUNITY_WEIGHTS).reduce((a, b) => a + b, 0)).toBeCloseTo(1, 10);
  });
});

describe("scoreProduct", () => {
  it("scores with full evidence and records what was missing", () => {
    const r = scoreProduct(base());
    expect(r.status).toBe("scored");
    expect(r.demand).toBe(70);
    expect(r.growth).toBe(70); // 50 + 40/2
    expect(r.missing).toEqual(["unit_cost"]);
    expect(r.weightCoverage).toBeCloseTo(0.8, 5);
    const w = r.opportunityBreakdown.reduce((a, b) => a + b.effectiveWeight, 0);
    expect(w).toBeCloseTo(1, 10);
    expect(r.components.find((c) => c.name === "profitPotential")?.provenance).toBe("missing");
  });

  it("never invents scores from missing data", () => {
    const r = scoreProduct(base({ searchTrends: [], listings: null, engagement: [] }));
    expect(r).toMatchObject({
      status: "insufficient_data",
      demand: null,
      growth: null,
      competition: null,
      opportunity: null,
      confidence: null,
    });
  });

  it("does not compute opportunity without competition evidence but keeps valid sub-scores", () => {
    const r = scoreProduct(base({ listings: null }));
    expect(r.status).toBe("insufficient_data");
    expect(r.opportunity).toBeNull();
    expect(r.demand).toBe(70);
    expect(r.missing).toContain("marketplace_listings");
  });

  it("excludes insufficient-data series instead of treating them as zero", () => {
    const r = scoreProduct(
      base({
        searchTrends: [
          trend(),
          trend({ keywordId: "k2", status: "insufficient_data", recentMean: 0, growthPct: 0 }),
        ],
      }),
    );
    expect(r.demand).toBe(70);
    expect(r.warnings.join(" ")).toMatch(/excluded/);
  });

  it("caps growth for viral spikes", () => {
    const r = scoreProduct(base({ searchTrends: [trend({ status: "viral", growthPct: 400 })] }));
    expect(r.growth).toBe(85);
    expect(r.warnings.join(" ")).toMatch(/viral/);
  });

  it("treats too few listings as missing, not as zero competition", () => {
    const r = scoreProduct(
      base({
        listings: { listingCount: 2, sellerCount: 2, priceMedian: 10, currency: "BDT", asOf: null },
      }),
    );
    expect(r.competition).toBeNull();
  });

  it("more competition lowers opportunity", () => {
    const few = scoreProduct(
      base({
        listings: {
          listingCount: 10,
          sellerCount: 4,
          priceMedian: 1,
          currency: "BDT",
          asOf: "2026-11-28",
        },
      }),
    );
    const many = scoreProduct(
      base({
        listings: {
          listingCount: 800,
          sellerCount: 150,
          priceMedian: 1,
          currency: "BDT",
          asOf: "2026-11-28",
        },
      }),
    );
    expect(few.opportunity!).toBeGreaterThan(many.opportunity!);
  });

  it("uses a supplied cost for profit and shifts opportunity", () => {
    const r = scoreProduct(
      base({ cost: { unitCostLanded: 600, currency: "BDT", provenance: "verified" } }),
    );
    expect(r.missing).toEqual([]);
    expect(r.weightCoverage).toBe(1);
    expect(r.components.find((c) => c.name === "profitPotential")?.score).toBe(100);
    const mismatch = scoreProduct(
      base({ cost: { unitCostLanded: 6, currency: "USD", provenance: "verified" } }),
    );
    expect(mismatch.missing).toContain("unit_cost");
  });

  it("penalises stale evidence in confidence and is deterministic", () => {
    const fresh = scoreProduct(base());
    const stale = scoreProduct(base({ now: new Date("2027-04-01T00:00:00Z") }));
    expect(stale.confidence!).toBeLessThan(fresh.confidence!);
    expect(scoreProduct(base())).toEqual(scoreProduct(base()));
  });

  it("keeps every score within 0..100", () => {
    const r = scoreProduct(base({ searchTrends: [trend({ recentMean: 500, growthPct: 9999 })] }));
    for (const v of [r.demand, r.growth, r.competition, r.opportunity, r.confidence]) {
      expect(v).toBeGreaterThanOrEqual(0);
      expect(v).toBeLessThanOrEqual(100);
    }
  });
});
