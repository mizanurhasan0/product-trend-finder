# Data sources

Policy: only official APIs, licensed providers, user-provided datasets, or permitted public information. No bypassing of
authentication, CAPTCHAs, paywalls, private groups or platform restrictions; no scraping. An API is implemented only after its
official documentation was read; otherwise the provider ships as dataset-import or disabled, with an availability warning
(`GET /admin/sources`).

**Verification date: 2026-12-10.** Research was done by reading the official pages; what could not be verified is stated.

| Source                  | Mode           | What is implemented                                                                                                                                                                | What is NOT verified / limitation                                                                                                                                                                                                                                                                                                                                   |
| ----------------------- | -------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **YouTube Data API v3** | `live`         | `search.list` → `videos.list` (+ optional `channels.list`), quota accounting, retry/backoff, 403 `quotaExceeded` handling. Metrics: `video_views`, `video_likes`, `video_comments` | **Never run against the real API** (no key available); tests use fixtures shaped like the official reference. Docs fetched disagree on `search.list` quota cost (historically 100 units; one read said 1), so `searchCost` is configurable (default 100). Check the Cloud Console quota page. `maxResults` upper limit for `search.list` not confirmed (50 assumed) |
| **Google Trends**       | `dataset_only` | Import of CSV exports from trends.google.com (`google_trends_export`) → `search_interest_index`                                                                                    | Official API is an **alpha for approved testers** with no public endpoint reference, and BD support is unverified, so no live calls. CSV layout is undocumented by Google: the parser is tolerant, verify on your first real file                                                                                                                                   |
| **Daraz**               | `dataset_only` | Import of listing snapshots (`daraz_listings`) → listings, sellers, price history, `listing_price`                                                                                 | Open Platform docs are client-rendered and could not be read; gateway, auth and whether competitor listings are reachable are **unverified**. Listings are never treated as sales                                                                                                                                                                                   |
| **Meta Graph API**      | `unavailable`  | Registered, cannot be enabled                                                                                                                                                      | Needs App Review + business verification (Page Public Content Access / Instagram Public Content Access). Public groups and profiles are not accessible. Graph API v27.0 was current when checked; field lists unverified                                                                                                                                            |
| **BBS**                 | `dataset_only` | `bbs_statistics` import (fiscal-year aware) → `bbs:<indicator>`                                                                                                                    | BBS publishes reports, not an API; tables must be transcribed                                                                                                                                                                                                                                                                                                       |
| **NBR**                 | `dataset_only` | `nbr_imports` import (HS codes) → `import_quantity`, `import_value`                                                                                                                | No public import-data API verified                                                                                                                                                                                                                                                                                                                                  |
| **Public web research** | `unavailable`  | Registered                                                                                                                                                                         | Planned with the RAG document store (Phase 6); no crawling                                                                                                                                                                                                                                                                                                          |
| **Licensed provider**   | `dataset_only` | Generic `licensed_metrics` import                                                                                                                                                  | Mapping the provider's export is the operator's job                                                                                                                                                                                                                                                                                                                 |

## Pipeline

```
admin / scheduler ─► collection_jobs (queued) ─► BullMQ collection queue ─► connector.fetchData
   dataset upload ──► parse + validate (row errors reported) ─────────────────────┐
                                                                                   ▼
                              raw_observations (immutable payload, deduped by content hash)
                                                                                   ▼
                       normalization queue ─► connector.normalize ─► normalized_observations
                       (+ keywords, marketplace_listings, seller_profiles, price_observations)
```

- **Connector contract** (`@gpi/connectors`): `source`, `connect()`, `fetchData()`, `normalize()`, `healthCheck()`; dataset connectors refuse `fetchData` instead of inventing data.
- **Per-connector requirements:** rate limiting (min-interval), retry with exponential backoff + jitter (honours `Retry-After`), timeouts, response validation (Zod), deduplication (batch + database), source attribution on every observation, collection timestamps, daily quota tracking in Redis (resets at the provider's timezone boundary), error logging with secrets redacted.
- **Semantics are stored with the data:** every normalized row carries `methodology` text (e.g. Trends = relative index, not volume; listing = asking price, not sales; YouTube engagement ≠ purchase demand) and `provenance`.
- **Absent is absent:** a missing like count or blank Trends cell produces no row; `<1` is stored as 0 and flagged.
- **Idempotency:** re-uploading a file or re-running normalization adds nothing (unique constraints). File name does not defeat deduplication.
- **Queues with processors:** `trend-collection`, `youtube-collection`, `marketplace-collection`, `government-data-import`, `product-normalization`. `embedding-generation`, `trend-detection`, `scoring`, `ai-report-generation` and `alerts` have processors as of Phases 4–7 (embeddings and reports only do work when an AI provider is configured).
- **Retries:** 5 attempts, exponential backoff from 5 s; config errors, unsupported sources and exhausted daily quota fail immediately (no pointless retries). Failed jobs are visible and retryable in `/admin/jobs`.
- **Scheduling:** set `config.schedule = { "cron": "0 2 * * *", "country": "BD", "keywords": ["power bank"] }` on an enabled live source; the worker reconciles BullMQ job schedulers every `SCHEDULER_SYNC_SECONDS`.
- **Keyword → product link:** a normalized observation is linked to a product only when exactly one product claims that keyword. Real matching arrives in Phase 4.

## Import file formats

`GET /admin/sources` returns each profile's columns. Summary: Trends export as downloaded; `daraz_listings`
(`listing_id,title,price,observed_at[,currency,seller_id,seller_name,category,url,rating,review_count]`); `bbs_statistics`
(`indicator,period,value[,unit,region,table]`); `nbr_imports` (`hs_code,period,quantity|value[,quantity_unit,currency,origin_country,description]`);
`licensed_metrics` (`metric,value,observed_at[,unit,keyword,methodology,dimensions]`). JSON uses the same field names as an array of objects.

## Demo sources (development only)

`demo_marketplace` and `demo_trends` reuse the Daraz listing and Google Trends import profiles but are named "(synthetic)",
attribute every row to "DEMO (synthetic)", prefix the methodology with "SYNTHETIC DEMO DATA", drop listing URLs and store
`is_demo = true`. `pnpm demo:load` (needs `DEMO_ADMIN_EMAIL`/`DEMO_ADMIN_PASSWORD` for an admin account and a running API and worker)
creates 14 Bangladesh demo products with English/Bengali keywords, about two years of weekly search-interest points and six monthly
listing snapshots from "Demo Seller" shops, then runs trend detection and scoring. `pnpm demo:clear` removes all of it.
The API refuses both sources when `NODE_ENV=production`. None of these numbers describe the real market.
