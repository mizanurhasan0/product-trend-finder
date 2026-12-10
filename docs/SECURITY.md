# Security

## In place (Phase 1)

- Secrets only via environment; `.env` is git-ignored; `.env.example` holds placeholders.
- API: Helmet headers, CORS allow-list, global rate limiting, Zod-validated configuration, errors never leak stack traces.
- Web: `X-Content-Type-Options`, `X-Frame-Options`, `Referrer-Policy`; `NEXT_PUBLIC_*` documented as public.
- Containers run as non-root (`node` / dedicated user); pnpm install scripts are allow-listed.

## AI (Phase 6)

- Provider keys only in server environment; AI is disabled unless configured. The browser never sees keys or provider responses directly.
- Prompt injection: stored texts and the question are escaped and tagged as data; deterministic grounding removes any number not in
  the cited evidence; the model has no tools and cannot write to the database.
- Conversations and reports are scoped by `user_id`; other users get 404. Share links use 192-bit random tokens, only for completed
  reports, revocable; the shared view omits user ids and the token.
- CSV export prefixes cells starting with `= + - @` to block spreadsheet formula injection.
- `/ai/ask` 10/min, `/ai/reports` 5/min, `/ai/shared/:token` 30/min per client.

## Authentication, access and audit (Phases 2, 7)

- Argon2id password hashing; short-lived JWT access tokens and rotating refresh tokens in httpOnly cookies (replay revokes the session).
- RBAC (admin, analyst, user) checked on every admin route; users only see their own reports, conversations, saved products,
  profit calculations, alerts and notifications (others get 404).
- Admin changes (user status, roles, sources, imports, job retries) are written to `audit_logs`. Admins cannot suspend themselves
  or remove their own admin role; suspending a user revokes their sessions.
- Source credentials are encrypted at rest and write-only (never returned to the browser).
- Credential endpoints 10 requests/min per client; 429 responses carry a readable message.

## Phase 8 hardening

- **Content Security Policy** on the web app (`next.config.ts`): `default-src 'self'`, scripts from self (+ `unsafe-inline` for Next.js
  bootstrap; `unsafe-eval` only in development), `connect-src` limited to self and the configured API origin, `object-src 'none'`,
  `base-uri 'self'`, `form-action 'self'`, `frame-ancestors 'none'`; plus Permissions-Policy and Cross-Origin-Opener-Policy.
  `upgrade-insecure-requests` is left to the TLS-terminating proxy.
- **Excel export** uses a small in-house writer (`apps/api/src/common/xlsx.ts`, fflate zip): inline strings only, XML-escaped, never
  formulas. `exceljs` was removed because its dependency tree carried published advisories (unzipper path traversal, uuid, glob).
- **Dependency audit**: `pnpm audit --prod` reports no known vulnerabilities (December 2026). One dev-only advisory remains in
  esbuild pulled in by drizzle-kit (affects esbuild's dev server, which this project never runs). CI runs the production audit.
- **Secret scanning**: gitleaks runs in CI. No keys are hardcoded; the only secrets live in `.env` (git-ignored) or the deployment environment.
- **Demo data guard**: the synthetic demo sources cannot be enabled or receive imports when `NODE_ENV=production`; demo rows carry
  `is_demo = true`, and the UI shows a banner while any exist. `pnpm demo:clear` removes them (refuses to run in production).
- Browser tests confirm non-admins get 403 on admin pages and endpoints.

Local default passwords in `.env.example` are for development only. Not done: a penetration test, a WAF, and rate-limit storage
shared across multiple API instances (the throttler is in-memory per instance).
