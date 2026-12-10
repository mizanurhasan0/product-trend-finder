import { describe, expect, it } from "vitest";
import { countryCodeSchema, paginationQuerySchema, scoreSchema } from "./common.js";

describe("validation schemas", () => {
  it("applies pagination defaults and coerces strings", () => {
    expect(paginationQuerySchema.parse({})).toEqual({ page: 1, pageSize: 20 });
    expect(paginationQuerySchema.parse({ page: "2", pageSize: "50" })).toEqual({
      page: 2,
      pageSize: 50,
    });
  });
  it("rejects oversized pages", () => {
    expect(() => paginationQuerySchema.parse({ pageSize: 500 })).toThrow();
  });
  it("normalises country codes", () => {
    expect(countryCodeSchema.parse("bd")).toBe("BD");
  });
  it("allows null (insufficient data) but not out-of-range scores", () => {
    expect(scoreSchema.parse(null)).toBeNull();
    expect(() => scoreSchema.parse(101)).toThrow();
  });
});
