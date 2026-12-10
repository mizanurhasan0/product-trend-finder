import type { z } from "zod";
import type { EvidenceItem } from "@gpi/shared-types";

export type { EvidenceItem };

export interface ChatTurn {
  role: "user" | "assistant";
  content: string;
}

export interface LlmUsage {
  inputTokens: number;
  outputTokens: number;
}

export interface LlmResult<T> {
  data: T;
  usage: LlmUsage;
  /** Model that produced the answer (may differ from the configured one when a server-side fallback ran). */
  model: string;
}

export interface LlmRequest<S extends z.ZodType> {
  purpose: string; // for logs/usage records, e.g. "query-analysis"
  system: string;
  messages: ChatTurn[];
  schema: S;
  maxTokens?: number;
}

/** Provider-independent structured-generation interface. Implementations must validate output against `schema`. */
export interface LlmProvider {
  readonly provider: string;
  readonly model: string;
  generate<S extends z.ZodType>(req: LlmRequest<S>): Promise<LlmResult<z.infer<S>>>;
}

export interface EmbeddingResult {
  vectors: number[][];
  model: string;
  dimensions: number;
  tokens: number;
}

export interface EmbeddingProvider {
  readonly provider: string;
  readonly model: string;
  readonly dimensions: number;
  embed(texts: string[], inputType: "query" | "document"): Promise<EmbeddingResult>;
}

export type AiErrorCode =
  "not_configured" | "refused" | "invalid_output" | "truncated" | "rate_limited" | "provider_error";

/** Every provider failure is mapped to one of these; callers never see raw SDK errors. */
export class AiError extends Error {
  constructor(
    readonly code: AiErrorCode,
    message: string,
    override readonly cause?: unknown,
  ) {
    super(message);
    this.name = "AiError";
  }
}
