import type { ConnectorDescriptor, NormalizedData, RawData } from "../core/types.js";
import { DatasetConnector } from "./dataset-connector.js";

export const BBS_DESCRIPTOR: ConnectorDescriptor = {
  key: "bbs",
  name: "Bangladesh Bureau of Statistics (BBS)",
  mode: "dataset_only",
  availabilityNote:
    "BBS publishes reports and tables, not a data API. Transcribe the tables you use (household spending, ICT/e-commerce, consumer statistics) to CSV/JSON and import them.",
  officialDocsUrl: "https://bbs.gov.bd/",
  requiredCredentials: [],
  setupInstructions: [
    "Download the relevant BBS publication.",
    "Copy the indicator/period/value rows into the bbs_statistics CSV layout and keep the table reference in the 'table' column.",
    "Upload via the admin import.",
  ],
  importProfile: "bbs_statistics",
  metrics: ["statistic"],
};

export const NBR_DESCRIPTOR: ConnectorDescriptor = {
  key: "nbr",
  name: "National Board of Revenue (NBR) import data",
  mode: "dataset_only",
  availabilityNote:
    "No public NBR import-data API was verified. Import HS-code level quantity/value tables from publications or licensed extracts you are permitted to use.",
  officialDocsUrl: "https://nbr.gov.bd/",
  requiredCredentials: [],
  setupInstructions: [
    "Obtain import statistics by HS code from an official publication or licensed provider.",
    "Format as the nbr_imports CSV layout and upload via the admin import.",
  ],
  importProfile: "nbr_imports",
  metrics: ["import_quantity", "import_value"],
};

export class BbsConnector extends DatasetConnector {
  readonly source = "bbs";
  readonly descriptor = BBS_DESCRIPTOR;

  async normalize(data: RawData[]): Promise<NormalizedData[]> {
    return data.map((raw) => {
      const r = (
        raw.payload as {
          record: {
            indicator: string;
            periodStart: string;
            periodLabel: string;
            value: number;
            unit?: string;
            region?: string;
            table?: string;
          };
        }
      ).record;
      return {
        metric: `bbs:${r.indicator.toLowerCase().replace(/[^a-z0-9]+/g, "_")}`,
        value: r.value,
        ...(r.unit ? { unit: r.unit } : {}),
        observedAt: new Date(r.periodStart),
        countryCode: raw.countryCode,
        provenance: "verified",
        methodology: `Official BBS statistic for period ${r.periodLabel}${r.table ? ` (${r.table})` : ""}, transcribed by an operator; check against the publication.`,
        dimensions: {
          indicator: r.indicator,
          periodLabel: r.periodLabel,
          ...(r.region ? { region: r.region } : {}),
        },
        ...(raw.externalId ? { externalId: raw.externalId } : {}),
        attribution: {
          source: "Bangladesh Bureau of Statistics",
          ...(r.table ? { url: r.table } : {}),
        },
      };
    });
  }
}

interface NbrRecord {
  hsCode: string;
  periodStart: string;
  periodLabel: string;
  quantity?: number;
  quantityUnit?: string;
  value?: number;
  currency: string;
  originCountry?: string;
  description?: string;
}

export class NbrConnector extends DatasetConnector {
  readonly source = "nbr";
  readonly descriptor = NBR_DESCRIPTOR;

  async normalize(data: RawData[]): Promise<NormalizedData[]> {
    const out: NormalizedData[] = [];
    for (const raw of data) {
      const r = (raw.payload as { record: NbrRecord }).record;
      const base = {
        observedAt: new Date(r.periodStart),
        countryCode: raw.countryCode,
        provenance: "verified" as const,
        dimensions: {
          hsCode: r.hsCode,
          periodLabel: r.periodLabel,
          ...(r.originCountry ? { originCountry: r.originCountry } : {}),
          ...(r.description ? { description: r.description } : {}),
        },
        attribution: { source: "National Board of Revenue (import statistics)" },
      };
      const ext = raw.externalId ?? `${r.hsCode}|${r.periodLabel}`;
      if (r.quantity !== undefined) {
        out.push({
          ...base,
          metric: "import_quantity",
          value: r.quantity,
          unit: r.quantityUnit ?? "unit",
          externalId: `${ext}|q`,
          methodology: `Imported quantity for HS ${r.hsCode}, period ${r.periodLabel}. Import volume is supply into the country, not consumer demand.`,
        });
      }
      if (r.value !== undefined) {
        out.push({
          ...base,
          metric: "import_value",
          value: r.value,
          unit: r.currency,
          externalId: `${ext}|v`,
          methodology: `Declared import value for HS ${r.hsCode}, period ${r.periodLabel}. Customs value, not retail price.`,
        });
      }
    }
    return out;
  }
}
