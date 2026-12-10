# Architecture

## Principles

1. **Modular monolith first.** One NestJS API with strict module boundaries; no microservices beyond
   the two that have a different runtime (the Python analytics engine and the BullMQ worker).
2. **Evidence over inference.** Trends and scores come from stored observations and documented
   statistics. LLMs explain and recommend; they never produce statistics.
3. **Provenance everywhere.** Each metric is `verified`, `estimated`, `ai_generated`, `historical` or
   `missing`, with source, observation date and methodology (`@gpi/shared-types` `MetricMeta`).
4. **Countries are configuration.** `@gpi/config` owns country/currency/locale data.
5. **Official sources only.** Connectors use official APIs, licensed providers, or user-supplied
   datasets. No scraping behind authentication, CAPTCHAs or paywalls.

## System context

```
Browser ──► nginx ──► web (Next.js)           REST /api/v1
                 └──► api (NestJS) ◄──────────────┘
                        │  │   └── enqueue ──► Redis (BullMQ) ──► data-worker
                        │  └────── HTTP ─────► analytics-engine (FastAPI)
                        └───────── SQL ──────► PostgreSQL + pgvector
                                      S3-compatible storage (reports, imports)
```

| Component          | Responsibility                                                                                 |
| ------------------ | ---------------------------------------------------------------------------------------------- |
| `web`              | UI, i18n (en/bn), charts. Talks only to the API via `@gpi/api-client`.                         |
| `api`              | Auth, RBAC, REST, orchestration, scoring persistence, AI orchestration.                        |
| `data-worker`      | Connector collection, normalization, embeddings, alerts (BullMQ processors).                   |
| `analytics-engine` | Pure statistical computation (growth, z-score, seasonality, forecasts).                        |
| PostgreSQL         | System of record. Raw observations stored apart from normalized data. pgvector for embeddings. |
| Redis              | BullMQ queues, rate-limit counters, short-lived cache.                                         |

## Repository

- `packages/shared-types` – enums/interfaces shared by all TS apps (provenance, trend status, queue names, API envelope).
- `packages/validation` – Zod schemas shared by API and web (one source of truth for validation).
- `packages/config` – country/locale config, Redis URL parsing.
- `packages/api-client` – typed fetch client; endpoint methods are added with each API module.
- `packages/db` – Drizzle schema, migrations, seed, and the shared raw-storage/normalization pipeline (used by API and worker).
- `packages/connectors` – connector framework (HTTP client, quota, hashing), dataset import profiles, provider connectors. No database or framework dependencies.
- `packages/scoring-engine` – pure, deterministic scoring (demand, growth, competition, confidence, opportunity) with explanations; no I/O. See `docs/analytics/TRENDS_AND_SCORING.md`.
- `packages/ui` – design-system primitives (`cn`, `Button`, `ProvenanceBadge`).

Internal packages compile to `dist/` (ESM + `.d.ts`); Turborepo builds them before dependents
(`dependsOn: ["^build"]`). Apps are ESM (`"type": "module"`) because NestJS 12 is ESM-only, so
relative imports in TS use `.js` extensions.

## API conventions (implemented in Phase 1)

- Prefix `/api`, URI versioning, default `v1` → `/api/v1/...`.
- Envelope: `{ success: true, data }` / `{ success: false, error: { code, message } }`.
- Helmet, CORS allow-list, cookie parser, global throttling (Redis-backed counters planned with auth), graceful shutdown hooks.
- Env validated with Zod at boot; the process refuses to start on invalid configuration.
- Swagger UI at `/api/docs` (toggle with `SWAGGER_ENABLED`; disable in production unless protected).

## Queues

Ten BullMQ queues are named in `@gpi/shared-types` (`trend-collection`, `marketplace-collection`,
`youtube-collection`, `government-data-import`, `product-normalization`, `embedding-generation`,
`trend-detection`, `scoring`, `ai-report-generation`, `alerts`). The API holds producers with the shared
default policy (5 attempts, exponential backoff from 5 s, retained failures). The worker registers processors for the five collection/normalization queues (Phase 3) plus `trend-detection` and `scoring` (Phase 4); the remaining three (`embedding-generation`, `ai-report-generation`, `alerts`) have
none yet and are intentionally unconsumed until their phase, so jobs are never silently dropped. See `docs/data-sources/DATA_SOURCES.md`.

## Decisions

| Decision                                     | Rationale                                                                                      |
| -------------------------------------------- | ---------------------------------------------------------------------------------------------- |
| TypeScript 6.0 not 7                         | `typescript-eslint` (<6.1) and Nest CLI (~6.0) do not support TS 7 yet.                        |
| Drizzle SQL migrations                       | Reviewable SQL; extensions migration is hand-authored (custom).                                |
| vitest + SWC for the API                     | NestJS DI needs emitted decorator metadata, which esbuild does not produce.                    |
| Host Postgres port 5433                      | Avoids clashing with a locally running Postgres on 5432. Containers still use 5432 internally. |
| Python via `uv`, wrapped by a `package.json` | Lets Turborepo orchestrate lint/test/build across both languages.                              |

## Phase 4 data flow

```
normalization finished ──► trend-detection job (coalesced per country, 10 s delay) ◄── nightly schedule / POST /analysis/run
   │ link observations + listings to products (only when unambiguous)
   │ per keyword series ─► Python analytics engine (POST /v1/trends/analyze) ─► trend_events / trend_metrics / forecasts
   └─► scoring job ─► gather evidence ─► scoring-engine ─► product_scores
```

The Python engine is stateless (series in, explained result out); the worker owns all database writes.
