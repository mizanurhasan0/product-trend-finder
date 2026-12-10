# API

Base path `/api/v1`. Swagger UI: `/api/docs`. Success: `{ "success": true, "data": … }`;
failure: `{ "success": false, "error": { "code", "message", "details?" } }` (validation errors list `details.issues[].path/message`).

Auth: httpOnly cookies (`gpi_at`, `gpi_rt`) for browsers, or `Authorization: Bearer <accessToken>` for API clients.
Every route requires authentication unless marked **public**.

| Method & path                               | Access             | Notes                                                              |
| ------------------------------------------- | ------------------ | ------------------------------------------------------------------ |
| `GET /health`, `/health/live`               | public             | readiness (503 when degraded) / liveness                           |
| `POST /auth/register`                       | public             | 201; role `user`; 10 req/min/client                                |
| `POST /auth/login`                          | public             | 200; generic error for bad email _or_ password                     |
| `POST /auth/refresh`                        | public             | rotates refresh token (cookie or body); replay revokes the session |
| `POST /auth/logout`                         | public             | 204, idempotent                                                    |
| `POST /auth/forgot-password`                | public             | 202, identical answer whether or not the email exists              |
| `POST /auth/reset-password`                 | public             | single-use token; signs out all sessions                           |
| `GET /auth/me`                              | user               | roles + permissions                                                |
| `GET /countries`                            | public             | enabled markets (`?all=true` for `countries:manage`)               |
| `POST /countries`, `PATCH /countries/:id`   | `countries:manage` |                                                                    |
| `GET /categories`                           | public             | nested tree, en + bn names (`?all=true` for `catalog:manage`)      |
| `POST /categories`, `PATCH /categories/:id` | `catalog:manage`   | slug uniqueness (409), cycle prevention (400)                      |

### Admin (Phase 3) — all require authentication and the listed permission

| Method & path                            | Permission       | Notes                                                                                                                             |
| ---------------------------------------- | ---------------- | --------------------------------------------------------------------------------------------------------------------------------- |
| `GET /admin/sources`                     | `sources:read`   | All 8 connectors: mode, availability warning, setup steps, status, credential _presence_, quota used today                        |
| `POST /admin/sources`                    | `sources:manage` | Enable/disable, non-secret config (`schedule`, quotas). Live sources need credentials first; `unavailable` ones cannot be enabled |
| `PUT /admin/sources/:key/credentials`    | `sources:manage` | Write-only, AES-256-GCM at rest, field names validated per connector                                                              |
| `DELETE /admin/sources/:key/credentials` | `sources:manage` | Also disables the source                                                                                                          |
| `POST /admin/sources/:key/health-check`  | `sources:manage` | Live connectors only meaningfully; may spend quota                                                                                |
| `POST /admin/sources/:key/collect`       | `jobs:manage`    | Live connectors; 409 for an identical queued/running job                                                                          |
| `POST /admin/sources/:key/import`        | `jobs:manage`    | JSON `{country, format: csv\|json, content, fileName}` (<= ~10 MB); valid rows stored, invalid rows reported                      |
| `GET /admin/jobs`                        | `jobs:read`      | `?status=&source=&page=&pageSize=`                                                                                                |
| `POST /admin/jobs/:id/retry`             | `jobs:manage`    | Failed collection jobs only; creates a new job                                                                                    |
| `GET /admin/system-health`               | `system:read`    | Postgres/Redis, all 10 queues (counts, workers), quota use                                                                        |

### Catalog, trends and scores (Phase 4)

| Method & path                              | Access           | Notes                                                                                                                                                                                                            |
| ------------------------------------------ | ---------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `GET /products`                            | login            | `?country&categoryId&q&sort=opportunity\|demand\|growth\|name&page&pageSize`. Unscored products have `score: null` ("not analysed"), never zeros                                                                 |
| `GET /products/:id`                        | login            | Keywords, latest score + breakdown (`methodology.missing`, `weightCoverage`, warnings), latest trend event per keyword with its explanation/statistics, latest forecasts. Scores carry `provenance: "estimated"` |
| `POST /products`                           | `catalog:manage` | Name is unique per category, case-insensitive (409). Keywords require `countryCode`                                                                                                                              |
| `PATCH /products/:id`                      | `catalog:manage` | Update / deactivate                                                                                                                                                                                              |
| `PUT /products/:id/keywords`               | `catalog:manage` | Adds keywords (English lower-cased), back-links existing observations, queues re-analysis                                                                                                                        |
| `DELETE /products/:id/keywords/:keywordId` | `catalog:manage` | Unlinks and clears the product on observations that came through that keyword                                                                                                                                    |
| `GET /trends`                              | login            | Latest classification per keyword/metric; `?status=` filters on the **latest** status                                                                                                                            |
| `POST /analysis/run`                       | `scoring:manage` | `{country, thenScore}` queues trend detection (202)                                                                                                                                                              |

### Dashboard and market analytics (Phase 5, login required)

| Method & path                     | Notes                                                                                                                                                                              |
| --------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `GET /dashboard/summary`          | `?country`. Product/score counts, trend distribution, rising keywords, top 5 opportunities, per-source data coverage, listing count. Empty data yields zero counts and empty lists |
| `GET /keywords/:keywordId/series` | `?country&metric` (default `search_interest_index`). Chart-ready points (with provenance and source), latest trend classification, latest forecast                                 |
| `GET /products/:id/market`        | `?country`. Listing/seller counts, price min/p25/median/p75/max (only when one currency), daily median price history. `provenance: "missing"` when no listings                     |

`GET /products` also accepts `scored=true|false`, `categoryId=<uuid>` and `trend=<status>|rising` (latest status of any of the product's keywords; `rising` = emerging, trending or viral). Each item includes `trendStatus`, the strongest latest classification among its keywords (`null` when none).

### AI advisor and reports (Phase 6, login required unless noted)

| Method & path                                                                        | Notes                                                                                                                                                                                                          |
| ------------------------------------------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `GET /ai/status`                                                                     | Whether the LLM and embeddings are configured (provider and model names only)                                                                                                                                  |
| `POST /ai/ask`                                                                       | `{question, country?, conversationId?}` → `{conversationId, message}` with grounded answer, evidence and warnings. 503 `AI_NOT_CONFIGURED`, 422 refused, 429 rate limited, 502 provider/invalid output. 10/min |
| `GET /ai/conversations`, `GET /ai/conversations/:id`, `DELETE /ai/conversations/:id` | Own conversations only                                                                                                                                                                                         |
| `POST /ai/reports`                                                                   | `{kind: product\|market, productId?, country?, language}` → 202 `pending` report; generated by the worker. 5/min                                                                                               |
| `GET /ai/reports`, `GET /ai/reports/:id`, `DELETE /ai/reports/:id`                   | Own reports; detail includes content, recommendations, sources, methodology, limitations, period, model                                                                                                        |
| `GET /ai/reports/:id/export.csv`                                                     | Completed reports; UTF-8 BOM, formula-neutralised                                                                                                                                                              |
| `GET /ai/reports/:id/export.xlsx`                                                    | Completed reports as an Excel workbook (sheets Overview, Statements, Sources). Every cell is plain text or a number, never a formula. PDF: the report page's **Print / Save as PDF** (print stylesheet)        |
| `PUT /ai/reports/:id/share`                                                          | `{shared}` creates or revokes a read-only link token                                                                                                                                                           |
| `GET /ai/shared/:token`                                                              | **Public**. Read-only report without owner data. 30/min                                                                                                                                                        |

### Research aliases (Phase 7)

| Method & path             | Notes                                                                                                       |
| ------------------------- | ----------------------------------------------------------------------------------------------------------- |
| `POST /research/product`  | `{productId, country?, language}` → 202 pending product report (same as `POST /ai/reports`). 503 without AI |
| `POST /research/market`   | `{country?, language}` → 202 pending market report. 503 without AI                                          |
| `GET /research/:id`       | Same as `GET /ai/reports/:id` (own reports only)                                                            |
| `GET /dashboard/overview` | Alias of `GET /dashboard/summary`                                                                           |
| `POST /products/search`   | `GET /products` filters in the body (English or Bengali terms)                                              |
| `GET /trends/emerging`    | Latest classifications with status `emerging`                                                               |
| `GET /trends/:id`         | One trend event with its keyword, product links and the keyword's classification history                    |

### Market analysis and profit (Phase 7, login required)

| Method & path               | Notes                                                                                                                                                                                                                                                                                                                                                                                                                     |
| --------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `POST /competitors/analyze` | `{productId, country?}` → listings (latest price, rating, reviews, seller, source), sellers (listings, price range, rating), marketplace presence per source, review metrics, category competition (products, listings, sellers), latest competition score (`estimated`), monthly median price history. **No sales or revenue fields exist**: no source provides them. `provenance: "missing"` when there are no listings |
| `POST /pricing/analyze`     | `{productId, country?, targetPrice?}` → min/p25/median/p75/max/mean, up to 8 histogram buckets, monthly history; with `targetPrice`: percentile, listings below/above and `below_typical \| within_typical \| above_typical`. Mixed currencies are never combined (warning instead)                                                                                                                                       |
| `GET /niches`               | `?country&categoryId`. Categories with averages over **scored** products only (`averages: null` when none), rising keywords, listing counts                                                                                                                                                                                                                                                                               |
| `GET /niches/:id`           | One category with its scored product list                                                                                                                                                                                                                                                                                                                                                                                 |
| `POST /profit/calculate`    | Profit inputs (BDT default; money ≥ 0; percents 0–100; optional `quantity`, `wholesalePrice`, `estimatedFields[]`, `productId`, `label`) → total/landed/variable cost, gross and net profit per unit, margin, break-even price and quantity, batch totals, warnings. Always stored in the user's history                                                                                                                  |
| `GET /profit/history`       | Own saved calculations (paginated)                                                                                                                                                                                                                                                                                                                                                                                        |
| `DELETE /profit/:id`        | 204; others' calculations are 404                                                                                                                                                                                                                                                                                                                                                                                         |

Profit formulas: landed = purchase + shipping + customs + packaging; variable = landed + delivery + price × (gateway fee % + return
allowance %); net = price − variable − marketing ÷ quantity; break-even price = (landed + delivery + marketing per unit) ÷ (1 − percents);
break-even quantity = ⌈marketing ÷ (price − variable)⌉. Figures the user marks as estimates are listed in `estimatedFields`.

### Saved products, alerts, notifications (Phase 7, own data only)

| Method & path                                                        | Notes                                                                                                                                                      |
| -------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `GET /saved-products`, `GET /saved-products/ids`                     | With the latest score when scored                                                                                                                          |
| `POST /saved-products`                                               | `{productId, note?}`; 409 if already saved                                                                                                                 |
| `PATCH /saved-products/:id`                                          | `{note}`                                                                                                                                                   |
| `DELETE /saved-products/:productId`                                  | 204                                                                                                                                                        |
| `GET /alerts`, `POST /alerts`                                        | Max 50 per user. Conditions: `trend_status {statuses[]}`, `score_threshold {score, op: gte\|lte, value}`, `price_change {direction: drop\|rise\|any, pct}` |
| `PATCH /alerts/:id`, `DELETE /alerts/:id`                            | Rename, change condition, pause/resume                                                                                                                     |
| `GET /notifications`                                                 | `?unread=true`; returns `{items, meta, unread}`                                                                                                            |
| `POST /notifications/:id/read` (204), `POST /notifications/read-all` |                                                                                                                                                            |

Alerts are evaluated by the worker's `alerts` queue after every normalization and scoring run (and right after creation). States are
`met`, `not_met` and `no_data`; a notification is created **only on a transition to `met`**, so a condition that stays true does not
repeat, and missing data never triggers. Delivery is in-app only (email is not configured).

### Administration (Phase 7)

| Method & path              | Permission                                  | Notes                                                                                                            |
| -------------------------- | ------------------------------------------- | ---------------------------------------------------------------------------------------------------------------- |
| `GET /admin/overview`      | `system:read`                               | Users, data, jobs (24 h), AI usage (30 days), recent errors                                                      |
| `GET /admin/users`         | `users:read`                                | `?q&status&page`                                                                                                 |
| `PATCH /admin/users/:id`   | `users:manage` (+ `roles:manage` for roles) | `{status?, roles?}`. Cannot suspend yourself or remove your own admin role; suspending revokes sessions. Audited |
| `GET /admin/roles`         | `users:read`                                | Roles, permissions, member counts                                                                                |
| `GET /admin/audit-logs`    | `audit:read`                                | `?action` (prefix) `&userId&page`                                                                                |
| `GET /admin/ai-usage`      | `ai:manage`                                 | Provider status, daily tokens, by model/purpose, top users, report counts                                        |
| `GET /admin/scoring`       | `scoring:manage`                            | Score versions with methodology and weights (read-only: versions are defined in code)                            |
| `GET /admin/system-events` | `system:read`                               | `?level&page`                                                                                                    |
| `GET /meta/data-status`    | login                                       | `{demoData, demoSources}`: whether synthetic demo data is present (the web app shows a banner)                   |

Errors: 429 responses carry a readable message ("Too many requests. Please wait a minute and try again.").
