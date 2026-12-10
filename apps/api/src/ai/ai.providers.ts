import { ConfigService } from "@nestjs/config";
import { createEmbeddingProvider, createLlmProvider, type AiEnv } from "@gpi/ai";
import type { Env } from "../config/env.js";

export const LLM = Symbol("LLM");
export const EMBEDDINGS = Symbol("EMBEDDINGS");

const KEYS = [
  "AI_PROVIDER",
  "ANTHROPIC_API_KEY",
  "AI_MODEL",
  "AI_EFFORT",
  "AI_FALLBACKS",
  "AI_TIMEOUT_MS",
  "EMBEDDING_PROVIDER",
  "VOYAGE_API_KEY",
  "EMBEDDING_MODEL",
] as const satisfies readonly (keyof AiEnv)[];

const aiEnv = (config: ConfigService<Env, true>) =>
  Object.fromEntries(KEYS.map((k) => [k, config.get(k, { infer: true })])) as AiEnv;

/** null when the provider is "none": AI features then answer 503 AI_NOT_CONFIGURED instead of pretending to work. */
export const aiProviders = [
  {
    provide: LLM,
    inject: [ConfigService],
    useFactory: (c: ConfigService<Env, true>) => createLlmProvider(aiEnv(c)),
  },
  {
    provide: EMBEDDINGS,
    inject: [ConfigService],
    useFactory: (c: ConfigService<Env, true>) => createEmbeddingProvider(aiEnv(c)),
  },
];
