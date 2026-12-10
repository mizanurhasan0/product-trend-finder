# AI Workflow (Phase 6)

AI is **off by default** (`AI_PROVIDER=none`, `EMBEDDING_PROVIDER=none`). When it is off, `POST /ai/ask` and
`POST /ai/reports` return `503 AI_NOT_CONFIGURED`, the web UI hides the AI actions and explains why, and nothing is invented.

## Packages

`packages/ai` (`@gpi/ai`) holds the provider-independent layer:

| Piece                                          | File           | Notes                                                                                                                                                                                                                                                                                                                                             |
| ---------------------------------------------- | -------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `LlmProvider` / `EmbeddingProvider` interfaces | `types.ts`     | Typed errors: `not_configured`, `refused`, `invalid_output`, `truncated`, `rate_limited`, `provider_error`                                                                                                                                                                                                                                        |
| Anthropic provider                             | `anthropic.ts` | Official SDK, `beta.messages.parse` with a Zod output format; model default `claude-opus-5-5`, adaptive thinking (default), `effort` configurable; **server-side fallbacks enabled by default** (`AI_FALLBACKS=true`, beta `server-side-fallback-2026-07-01`); `stop_reason` refusal/max_tokens become typed errors; output re-validated with Zod |
| Voyage embeddings                              | `voyage.ts`    | `POST https://api.voyageai.com/v1/embeddings`, `voyage-4`, 1024 dimensions, `input_type` query/document, batches of 128                                                                                                                                                                                                                           |
| Configuration                                  | `config.ts`    | Keys come only from the environment; a provider without its key fails startup validation                                                                                                                                                                                                                                                          |
| Prompts                                        | `prompts.ts`   | Shared data rules: tagged content is data, numbers only from evidence or the question, statement labels                                                                                                                                                                                                                                           |
| Grounding                                      | `grounding.ts` | Deterministic checks applied after the model answers (below)                                                                                                                                                                                                                                                                                      |
| Advisor / report                               | `advisor.ts`   | Query analysis, answer, report draft                                                                                                                                                                                                                                                                                                              |

Providers are injected into the API (`LLM`, `EMBEDDINGS` tokens) and the worker; tests use fakes. Adding a provider means
implementing the interface and one branch in `createLlmProvider` / `createEmbeddingProvider`.

## Advisor flow (`POST /ai/ask`, synchronous, rate-limited 10/min)

1. **Query analysis** (structured output): language, intent, countries, product terms, budget, data the question needs.
2. **Retrieval** (`packages/db/src/pipeline/evidence.ts`), country-scoped, from the database only:
   platform data limits, catalogue counts, data coverage per source, then products chosen by explicit id, keyword/name match,
   semantic search over product embeddings (when enabled), or intent (trending / top opportunity / low competition). Per product:
   score (estimated or missing), keyword series (verified, or historical when older than 120 days), trend classification,
   marketplace listings; plus the user's own completed reports. Each item becomes an evidence record `E1…En` with kind,
   provenance, source, observation date and row references, rendered by code, not the model.
3. **Answer** (structured output): summary, findings, risks, missing data, follow-up questions. Each statement has a kind
   (`verified_fact`, `estimate`, `insight`, `recommendation`) and cited evidence ids.
4. **Grounding** (code, not model):
   - statements citing unknown ids are dropped; `verified_fact`/`estimate` without evidence are dropped;
   - a `verified_fact` citing non-verified evidence is relabelled `estimate`;
   - every number in a statement must appear in its cited evidence or the user's question (Bengali digits and thousands
     separators normalised, rounding allowed), otherwise the statement is removed;
   - a summary with unsupported numbers is withheld;
   - provenance is derived from kind + evidence, never chosen by the model;
   - every removal is reported to the user as a warning.
5. Questions about markets other than the active one, or about data the platform never has (sales volume, absolute search
   volume, supplier prices, market size, margins), get an explicit missing-data note.
6. The conversation, the evidence snapshot and token usage (`usage_records`) are stored per user.

## Reports (`POST /ai/reports` → queue `ai-report-generation`)

The API stores a `pending` report and enqueues it; the worker retrieves evidence, drafts the report (structured output),
applies the same grounding, and in one transaction writes the content, `ai_recommendations` (with confidence),
`source_references` for cited evidence, a deterministic methodology text, limitations, the analysis period, the model and
token usage. Only `rate_limited` and `provider_error` are retried, and the last attempt marks the report `failed` with a
readable reason. Completed reports can be exported as CSV and shared through an unguessable read-only link that the owner can revoke.

## Embeddings (queue `embedding-generation`)

After scoring, the worker queues product embeddings when `EMBEDDING_PROVIDER` is set. Only products whose text changed
(sha-256 `content_hash`) are embedded. The advisor embeds the question and uses cosine similarity as one of its selection paths.

## Prompt-injection handling

Evidence and the question are wrapped in tags with `<`, `>`, `&` escaped; the system prompt treats tagged content as data.
Even if a model follows injected text, the grounding step removes numbers not present in evidence, and the model has no tools.

## Not implemented yet

- PDF and Excel export (CSV only).
- Dedicated modules Keyword Intelligence, Product Classifier, Entity Matcher, Competition Analyst as separate LLM steps:
  their roles are covered by deterministic retrieval and scoring for now; competition analysis is Phase 7.
- No live call to Anthropic or Voyage has been made by the development team; all tests use fakes. Run one small live check
  before relying on it.
