import { describe, expect, it } from "vitest";
import { createConnector } from "../registry.js";
import { InMemoryQuotaTracker } from "../core/quota.js";
import { parsePeriod } from "./common.js";
import { getProfile } from "./profiles.js";

const ctx = { config: {}, credentials: {}, quota: new InMemoryQuotaTracker() };
const run = (profile: string, content: string, format: "csv" | "json" = "csv") =>
  getProfile(profile)!.parse({ content, format, countryCode: "BD", fileName: "t" });

describe("period parsing", () => {
  it("handles years, months, dates and Bangladesh fiscal years", () => {
    expect(parsePeriod("2023")!.date.toISOString()).toBe("2023-01-01T00:00:00.000Z");
    expect(parsePeriod("2023-04")!.date.toISOString()).toBe("2023-04-01T00:00:00.000Z");
    expect(parsePeriod("2022-23")!.date.toISOString()).toBe("2022-07-01T00:00:00.000Z");
    expect(parsePeriod("FY2022-23")!.label).toBe("FY2022-23");
    expect(parsePeriod("2022-25")).toBeUndefined(); // not consecutive years
    expect(parsePeriod("garbage")).toBeUndefined();
  });
});

describe("Google Trends export", () => {
  const csv = `Category: All categories\n\nWeek,power bank: (Bangladesh),পাওয়ার ব্যাংক: (Bangladesh)\n2026-11-01,45,<1\n2026-11-08,60,\n`;
  it("finds the header, expands one record per term, skips blanks and never invents values", async () => {
    const r = run("google_trends_export", csv);
    expect(r.errors).toEqual([]);
    expect(
      r.records.map((x) => [x.keyword, (x.payload as { record: { value: number } }).record.value]),
    ).toEqual([
      ["power bank", 45],
      ["পাওয়ার ব্যাংক", 0],
      ["power bank", 60],
    ]);
    const norm = await createConnector("google_trends", ctx).normalize(r.records);
    expect(norm[0]).toMatchObject({
      metric: "search_interest_index",
      unit: "relative_index_0_100",
      provenance: "verified",
    });
    expect(norm[0]!.methodology).toMatch(/NOT absolute search volume/);
    expect(norm[1]!.dimensions).toEqual({ reportedAs: "<1" });
  });
  it("rejects files with no recognisable date rows and out-of-range values", () => {
    expect(() => run("google_trends_export", "a,b\nx,y\n")).toThrow();
    const r = run("google_trends_export", "Week,x: (BD)\n2026-11-01,150\n");
    expect(r.records).toHaveLength(0);
    expect(r.errors[0]!.message).toMatch(/invalid interest/);
  });
});

describe("Daraz listings", () => {
  const csv =
    'listing_id,title,price,observed_at,seller_name,rating\nL1,Power bank 10000mAh,"1,250",2026-11-01,Shop A,4.5\nL2,Bad,abc,2026-11-01,,\nL3,Rated,10,2026-11-01,,9\n';
  it("validates rows, reports errors per row, and normalizes into listing + price metric", async () => {
    const r = run("daraz_listings", csv);
    expect(r.records).toHaveLength(1);
    expect(r.errors.map((e) => e.row)).toEqual([2, 3]);
    const [n] = await createConnector("daraz", ctx).normalize(r.records);
    expect(n).toMatchObject({ metric: "listing_price", value: 1250, unit: "BDT" });
    expect(n!.listing!.seller).toEqual({ externalId: "Shop A", name: "Shop A" });
    expect(n!.methodology).toMatch(/not a transaction price/i);
  });
});

describe("BBS and NBR datasets", () => {
  it("normalizes BBS indicators with fiscal-year periods", async () => {
    const r = run(
      "bbs_statistics",
      "indicator,period,value,unit,region,table\nhousehold_monthly_income,2022-23,32422,BDT,National,HIES 2022\n",
    );
    const [n] = await createConnector("bbs", ctx).normalize(r.records);
    expect(n).toMatchObject({ metric: "bbs:household_monthly_income", value: 32422, unit: "BDT" });
    expect(n!.observedAt.toISOString()).toBe("2022-07-01T00:00:00.000Z");
  });
  it("splits NBR rows into quantity and value observations and validates HS codes", async () => {
    const r = run(
      "nbr_imports",
      "hs_code,period,quantity,quantity_unit,value,origin_country\n8507.60,2023,1000,pcs,50000,cn\n85,2023,,,,\nABC,2023,1,,,\n",
    );
    expect(r.records).toHaveLength(1);
    expect(r.errors).toHaveLength(2);
    const norm = await createConnector("nbr", ctx).normalize(r.records);
    expect(norm.map((n) => n.metric)).toEqual(["import_quantity", "import_value"]);
    expect(norm[0]!.dimensions).toMatchObject({ hsCode: "850760", originCountry: "CN" });
    expect(norm[0]!.methodology).toMatch(/not consumer demand/);
  });
});

describe("licensed metrics (JSON)", () => {
  it("accepts well-formed rows and rejects bad metric names", async () => {
    const r = run(
      "licensed_metrics",
      JSON.stringify([
        { metric: "category_search_volume", value: 1200, observed_at: "2026-11-01", keyword: "x" },
        { metric: "Bad Name", value: 1, observed_at: "2026-11-01" },
      ]),
      "json",
    );
    expect(r.records).toHaveLength(1);
    expect(r.errors).toHaveLength(1);
  });
  it("rejects non-array JSON and oversized input", () => {
    expect(() => run("licensed_metrics", "{}", "json")).toThrow(/array/);
  });
});
