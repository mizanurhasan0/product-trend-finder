import type { ConnectorDescriptor, NormalizedData, RawData } from "../core/types.js";
import { DatasetConnector } from "./dataset-connector.js";

export const DARAZ_DESCRIPTOR: ConnectorDescriptor = {
  key: "daraz",
  name: "Daraz",
  mode: "dataset_only",
  availabilityNote:
    "The Daraz Open Platform documentation could not be verified from this environment (pages are client-rendered), and open-platform APIs of this kind are generally scoped to a seller's own shop rather than marketplace-wide search. No live calls are made. Import listing snapshots you are permitted to use. Marketplace data never includes sales volume.",
  officialDocsUrl: "https://open.daraz.com/",
  requiredCredentials: [],
  setupInstructions: [
    "Read the Daraz Open Platform docs at https://open.daraz.com/ and confirm which listing/price endpoints your app type may call and whether competitor listings are permitted.",
    "Until a live connector is verified against those docs, upload listing snapshots (CSV/JSON) with the daraz_listings profile.",
  ],
  importProfile: "daraz_listings",
  metrics: ["listing_price"],
};

interface DarazRecord {
  listingId: string;
  title: string;
  price: number;
  currency: string;
  observedAt: string;
  sellerId?: string;
  sellerName?: string;
  category?: string;
  url?: string;
  rating?: number;
  reviewCount?: number;
}

export class DarazConnector extends DatasetConnector {
  readonly source: string = "daraz";
  readonly descriptor: ConnectorDescriptor = DARAZ_DESCRIPTOR;

  async normalize(data: RawData[]): Promise<NormalizedData[]> {
    return data.map((raw) => {
      const r = (raw.payload as { record: DarazRecord }).record;
      return {
        metric: "listing_price",
        value: r.price,
        unit: r.currency,
        observedAt: new Date(r.observedAt),
        countryCode: raw.countryCode,
        provenance: "verified",
        methodology:
          "Observed asking price of one marketplace listing at the observation time. Not a transaction price and not an indicator of sales volume.",
        externalId: r.listingId,
        dimensions: { listingId: r.listingId },
        attribution: { source: "Daraz", ...(r.url ? { url: r.url } : {}) },
        listing: {
          externalId: r.listingId,
          title: r.title,
          price: r.price,
          currency: r.currency,
          ...(r.url ? { url: r.url } : {}),
          ...(r.category ? { categoryName: r.category } : {}),
          ...(r.rating !== undefined ? { ratingAvg: r.rating } : {}),
          ...(r.reviewCount !== undefined ? { reviewCount: r.reviewCount } : {}),
          ...(r.sellerId || r.sellerName
            ? {
                seller: {
                  externalId: r.sellerId ?? r.sellerName!,
                  name: r.sellerName ?? r.sellerId!,
                },
              }
            : {}),
        },
      };
    });
  }
}
