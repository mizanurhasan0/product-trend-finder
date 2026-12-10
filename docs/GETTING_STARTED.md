# Global Product Intelligence

> Discover What's Trending. Find What's Profitable. Build What's Next.

AI-powered market intelligence for e-commerce sellers, importers and business owners. The initial
market is **Bangladesh** (BDT ৳, English + বাংলা); countries are configuration, not code.

**Status: Phases 1–6 complete (foundation; schema, auth, RBAC; connectors, queues, normalization; trend detection, forecasting, scoring; English/Bengali dashboard and product research UI; evidence-grounded AI advisor and reports, off until an AI key is configured).** The repository contains a working monorepo, a running
API with health checks, a web shell, a worker process, the Python analytics service, and the
PostgreSQL/Redis infrastructure. Remaining features (competition/profit tools, saved products, alerts, admin) are
delivered in Phases 7–8; see [the roadmap](development/DEVELOPMENT_ROADMAP.md).

> The platform never fabricates market statistics. Until real data sources are connected, the UI
> shows empty states, not numbers.

## Stack (latest stable at time of writing)

| Layer     | Technology                                                                                                                     |
| --------- | ------------------------------------------------------------------------------------------------------------------------------ |
| Web       | Next.js 16 (App Router), React 19, TypeScript, Tailwind CSS 4, TanStack Query, Zustand, React Hook Form, Zod, Recharts, Lucide |
| API       | NestJS 12 (ESM), Swagger/OpenAPI, Drizzle ORM, Zod                                                                             |
| Data      | PostgreSQL 18 + pgvector, Redis 8, BullMQ                                                                                      |
| Analytics | Python 3.13, FastAPI, pandas, NumPy, scikit-learn, statsmodels (uv)                                                            |
| Tooling   | pnpm 12 workspaces, Turborepo, ESLint 10, Prettier, Vitest                                                                     |

TypeScript is pinned to **6.0.x**: TypeScript 7 is released, but `typescript-eslint` and the Nest CLI
do not yet support it. Revisit when they do.

## Quick start

Requirements: Node 24+, pnpm 12+, Docker, [uv](https://docs.astral.sh/uv/).

```bash
cp .env.example .env            # then change the placeholder passwords
pnpm install
pnpm infra:up                   # postgres (host port 5433), redis
pnpm build                      # builds shared packages (required once before dev)
pnpm db:migrate                 # applies migrations (46 tables, RBAC roles)
pnpm db:seed                    # countries + categories (+ admin if SEED_ADMIN_* set)
pnpm dev                        # web :3000, api :4000, worker, analytics :8000
pnpm demo:load                  # optional: labelled synthetic demo data (needs DEMO_ADMIN_* in .env)
```

Demo data is clearly marked in the app (banner, "(synthetic)" sources, "Demo Seller" shops) and is removed with `pnpm demo:clear`.
Without it, pages show honest empty states until real data is imported.

- Web: http://localhost:3000
- API health: http://localhost:4000/api/v1/health · Swagger: http://localhost:4000/api/docs
- Analytics health: http://localhost:8000/health

Full stack in containers (no host tooling needed beyond Docker):

```bash
pnpm stack:up                                            # postgres, redis + all apps
docker compose --profile app --profile proxy up -d       # adds nginx on :80
```

## Commands

| Command                              | What it does                                                      |
| ------------------------------------ | ----------------------------------------------------------------- |
| `pnpm build`                         | Build every workspace                                             |
| `pnpm lint`                          | ESLint (TS) + ruff (Python)                                       |
| `pnpm typecheck`                     | `tsc` / mypy                                                      |
| `pnpm test`                          | Vitest + pytest                                                   |
| `pnpm check`                         | lint + typecheck + test                                           |
| `pnpm db:generate`                   | Generate a Drizzle migration from the schema                      |
| `pnpm db:migrate`                    | Apply migrations                                                  |
| `pnpm format`                        | Prettier                                                          |
| `pnpm demo:load` / `pnpm demo:clear` | Load / remove the synthetic demo dataset (development only)       |
| `pnpm --filter @gpi/web e2e`         | Playwright browser tests against a running stack (`E2E_BASE_URL`) |

## Layout

```
apps/web               Next.js dashboard
apps/api               NestJS REST API (modular monolith)
apps/data-worker       BullMQ worker process
apps/analytics-engine  FastAPI statistical analysis service
packages/*             shared-types, validation, api-client, config, db, connectors, scoring-engine, ui
infrastructure/        docker, nginx, postgres, redis, monitoring
docs/                  architecture, database, api, data-sources, development
```

Documentation: [Architecture](architecture/ARCHITECTURE.md) ·
[Environment variables](development/ENVIRONMENT_VARIABLES.md) ·
[Roadmap](development/DEVELOPMENT_ROADMAP.md) · [Security](SECURITY.md) ·
[Deployment](DEPLOYMENT.md) · [Database](database/DATABASE.md) ·
[API](api/API.md) · [Data sources](data-sources/DATA_SOURCES.md) ·
[AI workflow](architecture/AI_WORKFLOW.md)
