import type { ConnectorDescriptor, NormalizedData, RawData } from "../core/types.js";
import { DatasetConnector } from "./dataset-connector.js";

export const LICENSED_DESCRIPTOR: ConnectorDescriptor = {
  key: "licensed_provider",
  name: "Licensed data provider",
  mode: "dataset_only",
  availabilityNote:
    "Generic slot for any provider you hold a license with. Import the provider's export in the licensed_metrics layout; record the provider and license in the source configuration.",
  requiredCredentials: [],
  setupInstructions: [
    "Confirm the license permits storage and redistribution inside reports.",
    "Map the provider's export to the licensed_metrics columns and upload.",
  ],
  importProfile: "licensed_metrics",
  metrics: ["(provider defined)"],
};

export class LicensedProviderConnector extends DatasetConnector {
  readonly source = "licensed_provider";
  readonly descriptor = LICENSED_DESCRIPTOR;

  constructor(private readonly providerName = "Licensed provider") {
    super();
  }

  async normalize(data: RawData[]): Promise<NormalizedData[]> {
    return data.map((raw) => {
      const r = (
        raw.payload as {
          record: {
            metric: string;
            value: number;
            observedAt: string;
            unit?: string;
            methodology?: string;
            dimensions?: Record<string, unknown>;
          };
        }
      ).record;
      return {
        metric: r.metric,
        value: r.value,
        ...(r.unit ? { unit: r.unit } : {}),
        observedAt: new Date(r.observedAt),
        countryCode: raw.countryCode,
        ...(raw.keyword ? { keyword: raw.keyword } : {}),
        provenance: "verified",
        methodology:
          r.methodology ??
          `Supplied by ${this.providerName}; definition per the provider's documentation.`,
        ...(r.dimensions ? { dimensions: r.dimensions } : {}),
        ...(raw.externalId ? { externalId: raw.externalId } : {}),
        attribution: { source: this.providerName },
      };
    });
  }
}
