# Deployment

## Images

`infrastructure/docker/node.Dockerfile` builds three targets from the monorepo (`api`, `worker`, `web`); the analytics engine has
its own `infrastructure/docker/analytics.Dockerfile`. All run as non-root users with production dependencies only.

```bash
docker compose --profile app up -d --build                    # api, web, data-worker, analytics-engine (+ migrations first)
docker compose --profile app --profile proxy up -d --build    # adds nginx on :80
```

- `NEXT_PUBLIC_API_URL` is baked into the web image at build time; set it to the public API URL (e.g. `/api/v1` behind nginx).
- `CORS_ORIGINS` on the API must equal the public web origin. `NODE_ENV=production` blocks the demo sources.
- nginx (`infrastructure/nginx/nginx.conf`) serves web at `/` and the API at `/api/`, gzips text responses and caches
  `/_next/static/` for a year (immutable, content-hashed).

## CI (`.github/workflows/ci.yml`)

1. **check** – Postgres (pgvector) and Redis services, frozen install, Prettier check, `pnpm check` (lint, typecheck, unit +
   integration tests), Drizzle schema drift check, full build, `pnpm audit --prod`.
2. **secrets** – gitleaks.
3. **docker** – builds the api, worker, web and analytics images.

Browser end-to-end tests (`pnpm --filter @gpi/web e2e`) need a running stack and are run manually (see `docs/frontend/WEB_APP.md`).

## Production checklist

- Generate strong values for `JWT_*_SECRET`, `CREDENTIAL_ENCRYPTION_KEY`, database and Redis passwords; never reuse `.env.example` values.
- Terminate TLS in front of nginx (or a managed load balancer) and add HSTS there.
- Run `pnpm db:migrate` (the compose `migrate` service does this) before starting new API/worker versions.
- Do not run `pnpm demo:load` against production; the API refuses demo sources there anyway.
- Set up database backups (e.g. daily `pg_dump` or managed snapshots) and log shipping.

## Not done yet

TLS certificates, backups, resource limits, a secrets manager, multi-instance rate-limit storage, and an automated deploy step
(CI builds images but does not push or deploy them).

## Verified locally (December 2026)

All four images build (`gpi-api` ≈ 409 MB, `gpi-worker` ≈ 334 MB, `gpi-web` ≈ 296 MB, `gpi-analytics` ≈ 836 MB). Run against the
local Postgres and Redis, the API health check reported both up, the worker registered all ten queue processors, the web app served
`/login` with the production CSP, and the analytics engine answered `/health`. Containers run as `node` / `app`, not root.

If `docker pull` hangs behind Docker Desktop's proxy, pull the base images through Google's Docker Hub mirror and tag them:
`docker pull mirror.gcr.io/library/node:24-alpine && docker tag mirror.gcr.io/library/node:24-alpine node:24-alpine`
(same for `python:3.13-slim`).
