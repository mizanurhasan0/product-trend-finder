import type { ConnectorDescriptor, NormalizedData, RawData } from "../core/types.js";
import { DarazConnector } from "./daraz.js";
import { GoogleTrendsConnector } from "./google-trends.js";

/**
 * Demo sources for local development and product demos ONLY.
 *
 * They reuse the listing and trends import formats, but every record is labelled as synthetic:
 * the source name, attribution and methodology all say so, and the web app shows a banner while
 * any demo observation exists. Demo data is never attributed to a real platform (it is not
 * "Daraz" or "Google Trends" data) and must not be enabled in production.
 */
export const DEMO_SOURCE_KEYS = ["demo_marketplace", "demo_trends"] as const;
export const DEMO_LABEL = "DEMO (synthetic)";
const DEMO_NOTE =
  "Synthetic demo data for development and demos only. It is generated, not collected, and says nothing about the real market. Do not enable in production.";
const demoMethodology = (m: string | undefined) =>
  `SYNTHETIC DEMO DATA, not a real observation. ${m ?? ""}`.trim();

export const DEMO_MARKETPLACE_DESCRIPTOR: ConnectorDescriptor = {
  key: "demo_marketplace",
  name: "Demo marketplace (synthetic)",
  mode: "dataset_only",
  availabilityNote: DEMO_NOTE,
  officialDocsUrl: "",
  requiredCredentials: [],
  setupInstructions: [
    "Development only: run `pnpm demo:load` to generate and import a synthetic listing dataset.",
    "Remove it with `pnpm demo:clear`.",
  ],
  importProfile: "daraz_listings",
  metrics: ["listing_price"],
};

export const DEMO_TRENDS_DESCRIPTOR: ConnectorDescriptor = {
  key: "demo_trends",
  name: "Demo search interest (synthetic)",
  mode: "dataset_only",
  availabilityNote: DEMO_NOTE,
  officialDocsUrl: "",
  requiredCredentials: [],
  setupInstructions: DEMO_MARKETPLACE_DESCRIPTOR.setupInstructions,
  importProfile: "google_trends_export",
  metrics: ["search_interest_index"],
};

function relabel(rows: NormalizedData[]): NormalizedData[] {
  return rows.map((r) => ({
    ...r,
    methodology: demoMethodology(r.methodology),
    attribution: { source: DEMO_LABEL },
  }));
}

export class DemoMarketplaceConnector extends DarazConnector {
  override readonly source = "demo_marketplace";
  override readonly descriptor = DEMO_MARKETPLACE_DESCRIPTOR;
  override async normalize(data: RawData[]): Promise<NormalizedData[]> {
    return relabel(await super.normalize(data)).map((r) => {
      const { url: _url, ...listing } = r.listing ?? ({} as NonNullable<NormalizedData["listing"]>);
      // Synthetic listings have no real page to link to.
      return r.listing ? { ...r, listing } : r;
    });
  }
}

export class DemoTrendsConnector extends GoogleTrendsConnector {
  override readonly source = "demo_trends";
  override readonly descriptor = DEMO_TRENDS_DESCRIPTOR;
  override async normalize(data: RawData[]): Promise<NormalizedData[]> {
    return relabel(await super.normalize(data));
  }
}
