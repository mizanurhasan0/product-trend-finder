# Trend detection and scoring

Everything here is **rule-based and explainable**: the same data always yields the same result, and every result stores the
numbers and the rule that produced it. No model "judgement", no fabricated inputs.

## What is analysed

Only regular per-keyword time series are analysed. Currently that is `search_interest_index` (Google Trends exports, a
**relative** 0-100 index). Per-video snapshots (YouTube), listing counts and prices are _not_ time series of demand and are used
only as scoring evidence (competition, corroboration), never as "volume" or "sales". If several sources report the same
keyword/metric, the one with the most observations is analysed; they are never mixed.

## Trend classification (`apps/analytics-engine/src/analytics_engine/trend.py`, `rules_version trend-rules-2026.1`)

Data hygiene first: invalid/negative/non-finite points are dropped and reported in `dataIssues`; duplicates keep the last value;
**gaps are never filled** (no interpolation, no zero-fill). Then, in order:

| Result              | Condition                                                                                                                              |
| ------------------- | -------------------------------------------------------------------------------------------------------------------------------------- |
| `insufficient_data` | < 8 points, not daily/weekly/monthly spacing, coverage < 60%, or the newest point is older than 3 periods (stale)                      |
| `viral`             | latest value >= 3 SD above its recent baseline **and** >= +100% over the baseline mean **and** a >= +50% step within the last 3 points |
| `seasonal`          | seasonal strength >= 0.6 (Hyndman, needs >= 2 full annual cycles and an unbroken series)                                               |
| `declining`         | recent mean <= -20% vs the previous window **and** Kendall tau <= -0.3                                                                 |
| `trending`          | growth >= +20%, Kendall tau >= 0.4 (p < 0.05) **and** the recent level >= 50% of the series peak                                       |
| `emerging`          | growth >= +20%, tau >= 0.3 (p < 0.1) but the level is still below half the peak                                                        |
| `stable`            | anything else                                                                                                                          |

Also recorded: 8-period (weekly) recent window vs previous window growth, short/long moving averages, latest z-score, trend
consistency, year-over-year change (when >= 1 year), robust (median/MAD) anomalies. Growth from a near-zero base is computed
against a floor of 1% of the series peak and flagged. Thresholds live in `TrendConfig`; changing them requires a new `RULES_VERSION`.

## Forecast

Damped-trend exponential smoothing (statsmodels ETS, additive seasonal term only when seasonality was detected), 80% prediction
interval, **only** with >= 26 regular observations and no gaps. Otherwise `forecast = null` with the reason. It projects the
relative index, not sales.

## Scores (`packages/scoring-engine`, config `2026.1`)

All 0-100, provenance `estimated`. **Nothing is computed from missing data**: a missing input yields `null` and an entry in `missing`.

| Score            | Inputs                                                                                                                                           | Notes                                                                                                                                                                                                 |
| ---------------- | ------------------------------------------------------------------------------------------------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Demand           | mean recent search-interest index over usable keyword series                                                                                     | Relative interest, not volume. Insufficient/stale series are excluded (and warned), never counted as 0                                                                                                |
| Growth           | `50 + growth% / 2` per series (0% = 50), averaged                                                                                                | Viral spikes capped at 85 (a spike is not sustained growth)                                                                                                                                           |
| Competition      | log-scaled listing count (60%) and seller count (40%) from imported snapshots; needs >= 5 listings                                               | Listing count is not sales and a snapshot is not the whole market                                                                                                                                     |
| Profit potential | gross margin of the median listed price over a supplied landed unit cost (>= 40% margin = 100)                                                   | Needs a user/licensed cost in the same currency. The platform score has none, so it is always missing here (per-user in Phase 7)                                                                      |
| Confidence       | sample size 35%, coverage 25%, source corroboration 20%, completeness 20%, times a freshness factor (full until 14 days, down to 0.5 at 90 days) |                                                                                                                                                                                                       |
| Opportunity      | demand 30%, growth 20%, profit 20%, `100 - competition` 15%, confidence 15%                                                                      | **Requires demand, growth and competition.** Missing optional terms (profit) are dropped and the weights renormalised; `weightCoverage` (e.g. 0.8) and a warning say how much of the formula had data |

`product_scores.status = insufficient_data` means the opportunity was not computed; sub-scores that were evidenced are kept.

## Keyword to product matching

Deliberately conservative: a keyword links observations to a product only when it belongs to **exactly one** product, and a
listing is linked to a product only when its title contains a keyword of exactly one product (ASCII phrases on word boundaries).
Ambiguous cases stay unlinked and are counted (`ambiguousListings`). Semantic/embedding matching is planned with Phase 6.

## Operating it

- Automatic: after normalization (coalesced per country), nightly (`TREND_DETECTION_CRON`), and after keyword edits.
- Manual: `POST /analysis/run`. Re-runs are idempotent: unchanged series/scores add no rows.
- If the analytics engine is down, the job fails and BullMQ retries; nothing partial is reported as success.
