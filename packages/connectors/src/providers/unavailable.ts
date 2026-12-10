import {
  ConnectorUnsupportedError,
  type ConnectorDescriptor,
  type DataConnector,
  type FetchParams,
  type NormalizedData,
  type RawData,
} from "../core/types.js";

/** A registered provider that is intentionally not wired up. It reports itself as disabled; it never returns data. */
export class UnavailableConnector implements DataConnector {
  constructor(
    readonly source: string,
    readonly descriptor: ConnectorDescriptor,
  ) {}
  async connect(): Promise<void> {
    throw new ConnectorUnsupportedError(
      `${this.descriptor.name} is not available: ${this.descriptor.availabilityNote}`,
    );
  }
  async fetchData(_p: FetchParams): Promise<RawData[]> {
    return this.connect().then(() => []);
  }
  async normalize(): Promise<NormalizedData[]> {
    return [];
  }
  async healthCheck(): Promise<boolean> {
    return false;
  }
}

export const META_DESCRIPTOR: ConnectorDescriptor = {
  key: "meta",
  name: "Meta Graph API (Facebook / Instagram)",
  mode: "unavailable",
  availabilityNote:
    "Reading public Page content needs the 'Page Public Content Access' feature and Instagram hashtag search needs 'Instagram Public Content Access'; both require Meta App Review and business verification. Public groups and personal profiles are not accessible. No call is implemented until approval exists and the field list is verified against the current Graph API reference.",
  officialDocsUrl: "https://developers.facebook.com/docs/graph-api/",
  requiredCredentials: ["system user access token", "app id", "app secret"],
  setupInstructions: [
    "Create a Meta app and complete business verification.",
    "Request Page Public Content Access and/or Instagram Public Content Access through App Review.",
    "Use a system-user token (avoids user-token rate limits). Instagram hashtag search is limited to 30 unique hashtags per 7 days.",
    "After approval, a connector will be added against the then-current Graph API version.",
  ],
  metrics: ["social_post_engagement"],
};

export const PUBLIC_WEB_DESCRIPTOR: ConnectorDescriptor = {
  key: "public_web",
  name: "Public web research",
  mode: "unavailable",
  availabilityNote:
    "Planned with the RAG document pipeline (Phase 6): operator-curated public pages and reports stored as source documents with attribution. No crawling is performed.",
  requiredCredentials: [],
  setupInstructions: [
    "Provide permitted URLs/documents manually once the document store exists (Phase 6).",
  ],
  metrics: [],
};
