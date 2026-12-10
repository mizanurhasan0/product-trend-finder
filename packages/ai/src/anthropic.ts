import Anthropic from "@anthropic-ai/sdk";
import { betaZodOutputFormat } from "@anthropic-ai/sdk/helpers/beta/zod";
import type { z } from "zod";
import { AiError, type LlmProvider, type LlmRequest, type LlmResult } from "./types.js";

export interface AnthropicOptions {
  apiKey: string;
  model: string;
  effort: "low" | "medium" | "high" | "xhigh" | "max";
  /** Retry policy-declined requests on the model Anthropic recommends (server-side fallback, beta). */
  fallbacks: boolean;
  timeoutMs: number;
}

/** Claude via the official Anthropic SDK, with structured outputs validated by the given Zod schema. */
export class AnthropicProvider implements LlmProvider {
  readonly provider = "anthropic";
  readonly model: string;
  private readonly client: Anthropic;

  constructor(private readonly opts: AnthropicOptions) {
    this.model = opts.model;
    this.client = new Anthropic({ apiKey: opts.apiKey, timeout: opts.timeoutMs, maxRetries: 2 });
  }

  async generate<S extends z.ZodType>(req: LlmRequest<S>): Promise<LlmResult<z.infer<S>>> {
    let res;
    try {
      res = await this.client.beta.messages.parse({
        model: this.model,
        max_tokens: req.maxTokens ?? 16_000,
        // The system prompt is static per purpose, so it is cached across requests.
        system: [{ type: "text", text: req.system, cache_control: { type: "ephemeral" } }],
        messages: req.messages,
        output_config: { effort: this.opts.effort, format: betaZodOutputFormat(req.schema) },
        ...(this.opts.fallbacks
          ? { betas: ["server-side-fallback-2026-07-01"], fallbacks: "default" as const }
          : {}),
      });
    } catch (err) {
      if (err instanceof Anthropic.RateLimitError)
        throw new AiError(
          "rate_limited",
          "The AI provider is rate limiting requests. Try again shortly.",
          err,
        );
      if (
        err instanceof Anthropic.AuthenticationError ||
        err instanceof Anthropic.PermissionDeniedError
      )
        throw new AiError(
          "not_configured",
          "The AI provider rejected the configured credentials.",
          err,
        );
      if (err instanceof Anthropic.APIError)
        throw new AiError(
          "provider_error",
          `AI provider error${err.status ? ` (${err.status})` : ""}.`,
          err,
        );
      // Output that does not match the schema surfaces as a parse error from the SDK helper.
      throw new AiError(
        "invalid_output",
        "The AI response did not match the required structure.",
        err,
      );
    }
    const usage = { inputTokens: res.usage.input_tokens, outputTokens: res.usage.output_tokens };
    if (res.stop_reason === "refusal")
      throw new AiError("refused", "The AI model declined this request.");
    if (res.stop_reason === "max_tokens")
      throw new AiError("truncated", "The AI response was cut off before it was complete.");
    if (res.parsed_output === null || res.parsed_output === undefined)
      throw new AiError("invalid_output", "The AI response did not match the required structure.");
    // Re-validate with our schema (refinements the JSON schema cannot express still apply).
    const checked = req.schema.safeParse(res.parsed_output);
    if (!checked.success)
      throw new AiError(
        "invalid_output",
        "The AI response did not match the required structure.",
        checked.error,
      );
    return { data: checked.data, usage, model: res.model };
  }
}
