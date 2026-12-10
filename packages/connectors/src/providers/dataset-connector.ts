import {
  ConnectorUnsupportedError,
  type ConnectorDescriptor,
  type DataConnector,
  type FetchParams,
  type NormalizedData,
  type RawData,
} from "../core/types.js";

interface ImportedMeta {
  meta?: { origin?: string; profile?: string; fileName?: string | null };
}

/**
 * Base for sources that have no usable programmatic access: data arrives through the admin
 * import (CSV/JSON) and is normalized here. `fetchData` refuses instead of pretending.
 */
export abstract class DatasetConnector implements DataConnector {
  abstract readonly source: string;
  abstract readonly descriptor: ConnectorDescriptor;

  async connect(): Promise<void> {
    /* nothing to connect to */
  }

  async fetchData(_params: FetchParams): Promise<RawData[]> {
    throw new ConnectorUnsupportedError(
      `${this.source} has no live collection; upload a dataset via the admin import (profile: ${this.descriptor.importProfile ?? "n/a"}). ${this.descriptor.availabilityNote}`,
    );
  }

  /** Dataset connectors are healthy when they can parse; there is no remote service to probe. */
  async healthCheck(): Promise<boolean> {
    return true;
  }

  abstract normalize(data: RawData[]): Promise<NormalizedData[]>;

  protected origin(raw: RawData): { source: string; fileName: string | null } {
    const meta = (raw.payload as ImportedMeta).meta;
    return { source: this.source, fileName: meta?.fileName ?? null };
  }
}
