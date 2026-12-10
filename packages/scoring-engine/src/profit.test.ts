import { describe, expect, it } from "vitest";
import { calculateProfit, type ProfitInputs } from "./profit.js";

const base: ProfitInputs = {
  currency: "BDT",
  sellingPrice: 1000,
  purchasePrice: 400,
  shippingCost: 50,
  customsCost: 30,
  packagingCost: 20,
  deliveryCost: 60,
  marketingCost: 10000,
  paymentFeePct: 2,
  returnAllowancePct: 3,
  quantity: 100,
};

describe("calculateProfit", () => {
  it("computes per-unit, totals and break-even exactly", () => {
    const r = calculateProfit(base);
    expect(r.landedCostPerUnit).toBe(500);
    expect(r.variableCostPerUnit).toBe(610); // 500 + 60 + 5% of 1000
    expect(r.grossProfitPerUnit).toBe(500);
    expect(r.contributionPerUnit).toBe(390);
    expect(r.marketingPerUnit).toBe(100);
    expect(r.netProfitPerUnit).toBe(290);
    expect(r.profitMarginPct).toBe(29);
    expect(r.breakEvenPrice).toBe(694.74); // (500+60+100)/0.95
    expect(r.breakEvenQuantity).toBe(26); // ceil(10000/390)
    expect(r.totals).toEqual({
      quantity: 100,
      revenue: 100000,
      totalCost: 71000,
      netProfit: 29000,
    });
    expect(r.warnings).toEqual([]);
  });

  it("needs a quantity before spreading a marketing budget", () => {
    const r = calculateProfit({ ...base, quantity: null });
    expect(r.netProfitPerUnit).toBeNull();
    expect(r.breakEvenPrice).toBeNull();
    expect(r.breakEvenQuantity).toBe(26);
    expect(r.warnings[0]).toMatch(/quantity/);
  });

  it("flags loss-making prices and estimated inputs", () => {
    const r = calculateProfit({
      ...base,
      sellingPrice: 550,
      estimatedFields: ["customsCost", "customsCost"],
    });
    expect(r.contributionPerUnit).toBeLessThan(0);
    expect(r.breakEvenQuantity).toBeNull();
    expect(r.estimatedFields).toEqual(["customsCost"]);
    expect(r.warnings.join(" ")).toMatch(/loses money/);
    expect(r.warnings.join(" ")).toMatch(/estimated inputs/);
  });

  it("reports wholesale margin on landed cost", () => {
    const r = calculateProfit({ ...base, wholesalePrice: 625 });
    expect(r.wholesale).toEqual({ profitPerUnit: 125, marginPct: 20 });
  });

  it("refuses break-even when fees reach 100%", () => {
    const r = calculateProfit({ ...base, paymentFeePct: 60, returnAllowancePct: 40 });
    expect(r.breakEvenPrice).toBeNull();
  });
});
