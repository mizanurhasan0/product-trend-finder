import { describe, expect, it } from "vitest";
import { createConnector, DEMO_SOURCE_KEYS, DESCRIPTORS } from "../index.js";

// normalize() never touches quota or the network.
const ctx = { config: {}, credentials: {}, quota: {} as never };

describe("demo connectors", () => {
  it("are registered with names that say they are synthetic", () => {
    for (const key of DEMO_SOURCE_KEYS) {
      const d = DESCRIPTORS.find((x) => x.key === key)!;
      expect(d.name).toMatch(/synthetic/i);
      expect(d.availabilityNote).toMatch(/not real|synthetic/i);
    }
  });

  it("label every listing observation as demo data and drop URLs", async () => {
    const c = createConnector("demo_marketplace", ctx);
    const [n] = await c.normalize([
      {
        payload: {
          record: {
            listingId: "demo-1",
            title: "Power Bank",
            price: 1200,
            currency: "BDT",
            observedAt: "2026-12-01T00:00:00.000Z",
            url: "https://example.com/should-not-be-kept",
            sellerId: "s1",
            sellerName: "Demo Seller A1",
          },
        },
        collectedAt: new Date(),
        countryCode: "BD",
      },
    ]);
    expect(c.source).toBe("demo_marketplace");
    expect(n!.attribution.source).toBe("DEMO (synthetic)");
    expect(n!.methodology).toMatch(/^SYNTHETIC DEMO DATA/);
    expect(n!.listing!.url).toBeUndefined();
  });

  it("label search-interest observations as demo data", async () => {
    const c = createConnector("demo_trends", ctx);
    const [n] = await c.normalize([
      {
        payload: { record: { keyword: "power bank", date: "2026-11-29T00:00:00.000Z", value: 40 } },
        collectedAt: new Date(),
        countryCode: "BD",
        keyword: "power bank",
      },
    ]);
    expect(n!.attribution.source).toBe("DEMO (synthetic)");
    expect(n!.attribution).not.toHaveProperty("url");
    expect(n!.unit).toBe("relative_index_0_100");
  });
});
