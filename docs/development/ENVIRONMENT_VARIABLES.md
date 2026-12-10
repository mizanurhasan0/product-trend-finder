# Environment variables

Copy `.env.example` to `.env` (repo root). Apps read the root `.env`; containers receive values from `docker-compose.yml`.

| Variable                                     | Used by                | Default                               | Notes                                                                                          |
| -------------------------------------------- | ---------------------- | ------------------------------------- | ---------------------------------------------------------------------------------------------- |
| `POSTGRES_USER/PASSWORD/DB/PORT`             | compose                | gpi / – / gpi / 5433                  | Password is required; host port 5433 avoids local Postgres                                     |
| `DATABASE_URL`                               | api, worker, analytics | – (required)                          | `postgres://user:pass@host:port/db`                                                            |
| `REDIS_URL`                                  | api, worker            | – (required)                          | `redis://` or `rediss://`                                                                      |
| `REDIS_PORT`                                 | compose                | 6379                                  | Host port                                                                                      |
| `MINIO_ROOT_USER/PASSWORD`                   | compose                | –                                     | Local S3-compatible storage                                                                    |
| `S3_*`                                       | api (Phase 6+)         | empty                                 | Reserved for report/export storage                                                             |
| `API_PORT`, `API_HOST`                       | api                    | 4000, 0.0.0.0                         |                                                                                                |
| `CORS_ORIGINS`                               | api                    | http://localhost:3000                 | Comma-separated allow-list                                                                     |
| `RATE_LIMIT_TTL_SECONDS`, `RATE_LIMIT_MAX`   | api                    | 60, 120                               | Per-client window                                                                              |
| `SWAGGER_ENABLED`                            | api                    | true                                  | Turn off or protect in production                                                              |
| `JWT_ACCESS_SECRET`                          | api                    | – (required, >= 32 chars)             | Generate with `node -e "console.log(require('crypto').randomBytes(48).toString('base64url'))"` |
| `JWT_ACCESS_TTL_SECONDS`                     | api                    | 900                                   |                                                                                                |
| `REFRESH_TTL_DAYS`                           | api                    | 30                                    |                                                                                                |
| `PASSWORD_RESET_TTL_MINUTES`                 | api                    | 30                                    |                                                                                                |
| `COOKIE_SECURE`, `COOKIE_DOMAIN`             | api                    | false, –                              | `COOKIE_SECURE=true` required over HTTPS                                                       |
| `TRUST_PROXY`                                | api                    | false                                 | `true` behind nginx so client IPs come from `X-Forwarded-For`                                  |
| `WEB_URL`                                    | api                    | http://localhost:3000                 | Base of password-reset links                                                                   |
| `AUTH_RATE_LIMIT_MAX`                        | api                    | 10                                    | Credential endpoints per minute (tests raise it)                                               |
| `SEED_ADMIN_EMAIL`, `SEED_ADMIN_PASSWORD`    | seed script            | empty                                 | Admin created only if both set (password >= 12 chars)                                          |
| `CREDENTIAL_ENCRYPTION_KEY`                  | api, worker            | – (required to store/use credentials) | 32 random bytes, base64. Losing it makes stored credentials unreadable                         |
| `SCHEDULER_SYNC_SECONDS`                     | worker                 | 300                                   | How often cron schedules are reconciled with `data_sources.config.schedule`                    |
| `TEST_DATABASE_URL`, `TEST_REDIS_URL`        | tests                  | unset, redis://localhost:6379/15      | Enables the integration suite                                                                  |
| `NEXT_PUBLIC_API_URL`                        | web                    | http://localhost:4000/api/v1          | Public; build-time                                                                             |
| `WEB_PORT`                                   | compose                | 3000                                  |                                                                                                |
| `WORKER_CONCURRENCY`                         | data-worker            | 5                                     |                                                                                                |
| `ANALYTICS_PORT`, `ANALYTICS_INTERNAL_TOKEN` | analytics, worker      | 8000, empty                           | When set, the engine rejects calls without the `x-internal-token` header; the worker sends it  |
| `ANALYTICS_URL`                              | worker                 | `http://localhost:8000`               | Where the worker reaches the analytics engine                                                  |
| `TREND_DETECTION_CRON`                       | worker                 | `30 2 * * *`                          | Nightly trend detection + scoring per enabled country (evidence ages even without new data)    |

| `AI_PROVIDER` | api, worker | `none` | `anthropic` enables the advisor and reports; requires `ANTHROPIC_API_KEY` |
| `ANTHROPIC_API_KEY` | api, worker | empty | Secret. Server-side only, never sent to the browser |
| `AI_MODEL`, `AI_EFFORT` | api, worker | `claude-opus-5-5`, `medium` | Effort: low/medium/high/xhigh/max |
| `AI_FALLBACKS` | api, worker | `true` | Anthropic server-side fallback to another model when the primary is overloaded |
| `AI_TIMEOUT_MS` | api, worker | 120000 | Per-request timeout |
| `EMBEDDING_PROVIDER` | api, worker | `none` | `voyage` enables semantic product search; requires `VOYAGE_API_KEY` |
| `VOYAGE_API_KEY` | api, worker | empty | Secret |
| `EMBEDDING_MODEL` | api, worker | `voyage-4` | Stored vectors are 1024-dimensional; changing the dimension needs a migration |

| `SEED_ADMIN_EMAIL`, `SEED_ADMIN_PASSWORD` | `pnpm db:seed` | empty | Optional first admin account (password ≥ 12 characters) |
| `DEMO_ADMIN_EMAIL`, `DEMO_ADMIN_PASSWORD` | `pnpm demo:load` | empty | Admin login the demo loader uses; development only |
| `E2E_BASE_URL` | Playwright | `http://localhost:3000` | Web origin the browser tests open |
| `E2E_ADMIN_EMAIL`, `E2E_ADMIN_PASSWORD` | Playwright | empty | Enables the admin browser test |
| `E2E_BROWSER_CHANNEL` | Playwright | `chrome` | Installed browser to use (no download) |

Validation: the API and worker validate their environment with Zod and exit with a clear message on error.
