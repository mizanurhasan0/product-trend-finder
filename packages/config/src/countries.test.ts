import { describe, expect, it } from "vitest";
import { COUNTRIES, DEFAULT_COUNTRY_CODE, getCountry } from "./countries.js";

describe("country config", () => {
  it("ships Bangladesh as the enabled default market in BDT", () => {
    const bd = getCountry(DEFAULT_COUNTRY_CODE);
    expect(bd?.enabled).toBe(true);
    expect(bd?.currency.code).toBe("BDT");
    expect(bd?.locales).toEqual(["en", "bn"]);
  });
  it("has unique country codes", () => {
    const codes = COUNTRIES.map((c) => c.code);
    expect(new Set(codes).size).toBe(codes.length);
  });
  it("lookups are case-insensitive", () => {
    expect(getCountry("bd")?.code).toBe("BD");
  });
});
