import type { ConnectorDescriptor, NormalizedData, RawData } from "../core/types.js";
import { DatasetConnector } from "./dataset-connector.js";

export const GOOGLE_TRENDS_DESCRIPTOR: ConnectorDescriptor = {
  key: "google_trends",
  name: "Google Trends",
  mode: "dataset_only",
  availabilityNote:
    "Google's official Trends API is an alpha available only to approved testers; its endpoints are not publicly documented, so no live calls are made. Import CSV exports you download from trends.google.com (Interest over time, geography Bangladesh). Scraping is not used.",
  officialDocsUrl: "https://developers.google.com/search/apis/trends",
  requiredCredentials: [],
  setupInstructions: [
    "Optional: apply for the Google Trends API alpha at https://developers.google.com/search/apis/trends. A live connector will be added once access and the official reference are available.",
    "Meanwhile: on trends.google.com choose country Bangladesh, enter one or more Bengali/English terms, download 'Interest over time' as CSV, then upload it with the google_trends_export profile.",
    "Attribute results as 'Data source: Google Trends'.",
  ],
  importProfile: "google_trends_export",
  metrics: ["search_interest_index"],
};

export class GoogleTrendsConnector extends DatasetConnector {
  readonly source: string = "google_trends";
  readonly descriptor: ConnectorDescriptor = GOOGLE_TRENDS_DESCRIPTOR;

  async normalize(data: RawData[]): Promise<NormalizedData[]> {
    return data.map((raw) => {
      const r = (
        raw.payload as {
          record: { keyword: string; date: string; value: number; belowOne?: boolean };
        }
      ).record;
      return {
        metric: "search_interest_index",
        value: r.value,
        unit: "relative_index_0_100",
        observedAt: new Date(r.date),
        countryCode: raw.countryCode,
        keyword: r.keyword,
        provenance: "verified",
        methodology:
          "Google Trends relative search interest (0-100, scaled within the downloaded query window). It is NOT absolute search volume and is not comparable across separate downloads.",
        dimensions: { ...(r.belowOne ? { reportedAs: "<1" } : {}) },
        ...(raw.externalId ? { externalId: raw.externalId } : {}),
        attribution: { source: "Google Trends", url: "https://trends.google.com" },
      };
    });
  }
}
