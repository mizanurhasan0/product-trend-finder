import { AiError, type EmbeddingProvider, type EmbeddingResult } from "./types.js";

export interface VoyageOptions {
  apiKey: string;
  model: string;
  dimensions: number;
  timeoutMs: number;
  fetch?: typeof fetch;
}

const ENDPOINT = "https://api.voyageai.com/v1/embeddings";
const BATCH = 128;

/** Voyage AI embeddings over its documented REST API (POST /v1/embeddings). */
export class VoyageEmbeddings implements EmbeddingProvider {
  readonly provider = "voyage";
  readonly model: string;
  readonly dimensions: number;
  private readonly fetchImpl: typeof fetch;

  constructor(private readonly opts: VoyageOptions) {
    this.model = opts.model;
    this.dimensions = opts.dimensions;
    this.fetchImpl = opts.fetch ?? ((input, init) => fetch(input, init));
  }

  async embed(texts: string[], inputType: "query" | "document"): Promise<EmbeddingResult> {
    const vectors: number[][] = [];
    let tokens = 0;
    for (let i = 0; i < texts.length; i += BATCH) {
      const input = texts.slice(i, i + BATCH);
      let res: Response;
      try {
        res = await this.fetchImpl(ENDPOINT, {
          method: "POST",
          headers: {
            authorization: `Bearer ${this.opts.apiKey}`,
            "content-type": "application/json",
          },
          body: JSON.stringify({
            input,
            model: this.model,
            input_type: inputType,
            output_dimension: this.dimensions,
          }),
          signal: AbortSignal.timeout(this.opts.timeoutMs),
        });
      } catch (err) {
        throw new AiError("provider_error", "Could not reach the embedding provider.", err);
      }
      if (res.status === 429)
        throw new AiError("rate_limited", "The embedding provider is rate limiting requests.");
      if (res.status === 401 || res.status === 403)
        throw new AiError(
          "not_configured",
          "The embedding provider rejected the configured credentials.",
        );
      if (!res.ok) throw new AiError("provider_error", `Embedding provider error (${res.status}).`);
      const body = (await res.json()) as {
        data?: { embedding: number[]; index: number }[];
        usage?: { total_tokens?: number };
      };
      const data = [...(body.data ?? [])].sort((a, b) => a.index - b.index);
      if (data.length !== input.length || data.some((d) => d.embedding.length !== this.dimensions))
        throw new AiError(
          "invalid_output",
          "The embedding provider returned an unexpected result shape.",
        );
      vectors.push(...data.map((d) => d.embedding));
      tokens += body.usage?.total_tokens ?? 0;
    }
    return { vectors, model: this.model, dimensions: this.dimensions, tokens };
  }
}
