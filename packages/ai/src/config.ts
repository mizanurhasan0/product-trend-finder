import { z } from "zod";
import { AnthropicProvider } from "./anthropic.js";
import type { EmbeddingProvider, LlmProvider } from "./types.js";
import { VoyageEmbeddings } from "./voyage.js";

/** Must equal the `embeddings.embedding` column dimension (migration 0005). */
export const EMBEDDING_DIMENSIONS = 1024;

const bool = z
  .enum(["true", "false"])
  .default("true")
  .transform((v) => v === "true");

/** AI settings shared by the API and the data worker. Providers default to "none": AI stays off until configured. */
export const aiEnvSchema = z
  .object({
    AI_PROVIDER: z.enum(["none", "anthropic"]).default("none"),
    ANTHROPIC_API_KEY: z.string().optional(),
    AI_MODEL: z.string().min(1).default("claude-opus-5-5"),
    AI_EFFORT: z.enum(["low", "medium", "high", "xhigh", "max"]).default("medium"),
    AI_FALLBACKS: bool,
    AI_TIMEOUT_MS: z.coerce.number().int().min(5_000).max(600_000).default(120_000),
    EMBEDDING_PROVIDER: z.enum(["none", "voyage"]).default("none"),
    VOYAGE_API_KEY: z.string().optional(),
    EMBEDDING_MODEL: z.string().min(1).default("voyage-4"),
  })
  .superRefine((v, ctx) => {
    if (v.AI_PROVIDER === "anthropic" && !v.ANTHROPIC_API_KEY)
      ctx.addIssue({
        code: "custom",
        path: ["ANTHROPIC_API_KEY"],
        message: "required when AI_PROVIDER=anthropic",
      });
    if (v.EMBEDDING_PROVIDER === "voyage" && !v.VOYAGE_API_KEY)
      ctx.addIssue({
        code: "custom",
        path: ["VOYAGE_API_KEY"],
        message: "required when EMBEDDING_PROVIDER=voyage",
      });
  });
export type AiEnv = z.infer<typeof aiEnvSchema>;

export function createLlmProvider(env: AiEnv): LlmProvider | null {
  if (env.AI_PROVIDER === "anthropic")
    return new AnthropicProvider({
      apiKey: env.ANTHROPIC_API_KEY!,
      model: env.AI_MODEL,
      effort: env.AI_EFFORT,
      fallbacks: env.AI_FALLBACKS,
      timeoutMs: env.AI_TIMEOUT_MS,
    });
  return null;
}

export function createEmbeddingProvider(env: AiEnv): EmbeddingProvider | null {
  if (env.EMBEDDING_PROVIDER === "voyage")
    return new VoyageEmbeddings({
      apiKey: env.VOYAGE_API_KEY!,
      model: env.EMBEDDING_MODEL,
      dimensions: EMBEDDING_DIMENSIONS,
      timeoutMs: 30_000,
    });
  return null;
}

/** What the UI may show about AI configuration (never keys). */
export function aiStatus(llm: LlmProvider | null, emb: EmbeddingProvider | null) {
  return {
    llm: llm ? { enabled: true, provider: llm.provider, model: llm.model } : { enabled: false },
    embeddings: emb
      ? { enabled: true, provider: emb.provider, model: emb.model, dimensions: emb.dimensions }
      : { enabled: false },
  };
}
