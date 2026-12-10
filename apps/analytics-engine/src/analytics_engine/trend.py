"""Explainable, rule-based trend detection.

Every classification comes from statistics computed on stored observations and carries the
numbers and rule that produced it. There is no model "judgement": the same series always
yields the same result. Thresholds live in `TrendConfig` and are versioned via RULES_VERSION.

Honesty rules enforced here:
* Missing observations are never filled in (no interpolation, no zero-fill). Gaps lower
  `coverage`; sparse series are reported as insufficient_data.
* Relative indexes (e.g. Google Trends) are analysed as relative series; nothing here turns them
  into volumes.
* Forecasts are produced only when enough regular history exists, with prediction intervals.
"""

from __future__ import annotations

import math
import warnings
from collections.abc import Sequence
from dataclasses import dataclass, field
from datetime import UTC, date, datetime, timedelta
from typing import Any, Literal

import numpy as np
import pandas as pd
from scipy import stats
from statsmodels.tsa.exponential_smoothing.ets import ETSModel
from statsmodels.tsa.seasonal import seasonal_decompose

RULES_VERSION = "trend-rules-2026.1"

Frequency = Literal["daily", "weekly", "monthly"]
Status = Literal["emerging", "trending", "viral", "seasonal", "stable", "declining", "insufficient_data"]

# per-frequency parameters: (step in days, recent window, trend window, annual period, stale after)
_FREQ: dict[str, dict[str, int]] = {
    "daily": {"step": 1, "recent": 14, "trend": 30, "period": 365, "forecast": 28},
    "weekly": {"step": 7, "recent": 8, "trend": 12, "period": 52, "forecast": 8},
    "monthly": {"step": 30, "recent": 3, "trend": 12, "period": 12, "forecast": 6},
}


@dataclass(frozen=True)
class TrendConfig:
    min_points: int = 8
    min_coverage: float = 0.6  # observed points / points expected over the span
    stale_after_periods: int = 3  # latest observation older than this many steps => stale
    viral_z: float = 3.0
    viral_growth_pct: float = 100.0
    seasonal_strength: float = 0.6
    growth_threshold_pct: float = 20.0
    trending_tau: float = 0.4
    trending_p: float = 0.05
    trending_level: float = 0.5  # recent mean relative to series maximum
    emerging_tau: float = 0.3
    emerging_p: float = 0.1
    declining_tau: float = -0.3
    anomaly_robust_z: float = 3.5
    base_floor_share: float = 0.01  # growth base is floored at 1% of the series maximum
    min_forecast_points: int = 26


DEFAULT_CONFIG = TrendConfig()


class SeriesError(ValueError):
    """The input series cannot be analysed at all (e.g. empty after validation)."""


@dataclass
class CleanSeries:
    frame: pd.DataFrame  # columns: date (datetime64), value (float), sorted, unique dates
    issues: list[str] = field(default_factory=list)


def clean_series(points: Sequence[tuple[date | datetime | str, Any]]) -> CleanSeries:
    """Validate raw (date, value) pairs. Drops invalid points and reports what was dropped."""
    issues: list[str] = []
    rows: list[tuple[pd.Timestamp, float]] = []
    bad_value = bad_date = negative = 0
    for d, v in points:
        try:
            ts = pd.Timestamp(d)
            ts = ts.tz_convert("UTC").tz_localize(None) if ts.tzinfo else ts
            ts = ts.normalize()
        except (ValueError, TypeError):
            bad_date += 1
            continue
        if isinstance(v, bool) or v is None:
            bad_value += 1
            continue
        try:
            f = float(v)
        except (ValueError, TypeError):
            bad_value += 1
            continue
        if not math.isfinite(f):
            bad_value += 1
            continue
        if f < 0:
            negative += 1
            continue
        rows.append((ts, f))
    if bad_date:
        issues.append(f"dropped {bad_date} point(s) with unparseable dates")
    if bad_value:
        issues.append(f"dropped {bad_value} point(s) with missing/non-numeric/non-finite values")
    if negative:
        issues.append(f"dropped {negative} negative value(s); metrics analysed here are non-negative")
    if not rows:
        raise SeriesError("no valid observations")
    df = pd.DataFrame(rows, columns=["date", "value"]).sort_values("date", kind="stable")
    dupes = int(df.duplicated("date").sum())
    if dupes:
        issues.append(f"{dupes} duplicate date(s): kept the last value for each")
        df = df.drop_duplicates("date", keep="last")
    return CleanSeries(df.reset_index(drop=True), issues)


def infer_frequency(dates: pd.Series) -> Frequency | None:
    if len(dates) < 3:
        return None
    gap = float(dates.diff().dropna().dt.days.median())
    if gap <= 1.5:
        return "daily"
    if 5 <= gap <= 9:
        return "weekly"
    if 25 <= gap <= 35:
        return "monthly"
    return None


def _coverage(df: pd.DataFrame, step_days: int) -> float:
    span = (df["date"].iloc[-1] - df["date"].iloc[0]).days
    expected = span / step_days + 1
    return min(1.0, len(df) / expected) if expected > 0 else 1.0


def robust_anomalies(df: pd.DataFrame, threshold: float) -> list[dict[str, Any]]:
    """Median/MAD based z-scores (0.6745 factor): resistant to the outliers they are hunting."""
    values = df["value"].to_numpy()
    med = float(np.median(values))
    mad = float(np.median(np.abs(values - med)))
    scale = max(mad, 0.05 * max(abs(med), 1.0))
    z = 0.6745 * (values - med) / scale
    return [
        {
            "date": df["date"].iloc[i].date().isoformat(),
            "value": float(values[i]),
            "robust_z": round(float(z[i]), 2),
        }
        for i in np.flatnonzero(np.abs(z) > threshold)
    ]


def seasonal_strength(df: pd.DataFrame, period: int, step_days: int) -> tuple[float | None, str]:
    """Hyndman's strength of seasonality, 1 - Var(remainder) / Var(seasonal + remainder)."""
    if len(df) < 2 * period:
        return None, f"needs at least {2 * period} observations for period {period}"
    if _coverage(df, step_days) < 0.95:
        return None, "series has gaps; seasonality is not estimated on irregular data"
    try:
        res = seasonal_decompose(df["value"].to_numpy(), model="additive", period=period, extrapolate_trend="freq")
    except ValueError as exc:  # pragma: no cover - defensive
        return None, f"decomposition failed: {exc}"
    resid = np.asarray(res.resid, dtype=float)
    seas = np.asarray(res.seasonal, dtype=float)
    denom = float(np.var(resid + seas))
    if denom <= 1e-12:
        return 0.0, "no variation"
    return max(0.0, 1.0 - float(np.var(resid)) / denom), "ok"


def forecast_series(
    df: pd.DataFrame, freq: Frequency, horizon: int, seasonal: bool, period: int, min_points: int
) -> tuple[dict[str, Any] | None, str]:
    step = _FREQ[freq]["step"]
    if len(df) < min_points:
        return None, f"needs at least {min_points} observations for a forecast (have {len(df)})"
    if _coverage(df, step) < 0.95:
        return None, "series has gaps; no forecast is produced on irregular data"
    y = pd.Series(df["value"].to_numpy(), index=pd.RangeIndex(len(df)))
    use_seasonal = seasonal and len(df) >= 2 * period
    try:
        with warnings.catch_warnings():
            warnings.simplefilter("ignore")
            model = ETSModel(
                y,
                error="add",
                trend="add",
                damped_trend=True,
                seasonal="add" if use_seasonal else None,
                seasonal_periods=period if use_seasonal else None,
            )
            fit = model.fit(disp=False)
            frame = fit.get_prediction(start=len(df), end=len(df) + horizon - 1).summary_frame(alpha=0.2)
    except Exception as exc:  # statsmodels raises many types; a failed fit must not fail the analysis
        return None, f"model fit failed: {type(exc).__name__}"
    last = df["date"].iloc[-1]
    points = []
    for k in range(horizon):
        when = last + (pd.DateOffset(months=k + 1) if freq == "monthly" else timedelta(days=step * (k + 1)))
        row = frame.iloc[k]
        points.append(
            {
                "date": pd.Timestamp(when).date().isoformat(),
                "value": max(0.0, round(float(row["mean"]), 4)),
                "lower": max(0.0, round(float(row["pi_lower"]), 4)),
                "upper": max(0.0, round(float(row["pi_upper"]), 4)),
            }
        )
    return {
        "model": f"ETS(A,Ad,{'A' if use_seasonal else 'N'})",
        "interval": "80%",
        "points": points,
    }, "ok"


def _insufficient(reason: str, issues: list[str], extra: dict[str, Any] | None = None) -> dict[str, Any]:
    return {
        "rules_version": RULES_VERSION,
        "status": "insufficient_data",
        "rule": "insufficient_data",
        "reasons": [reason],
        "metrics": extra or {},
        "anomalies": [],
        "supporting": {"recent_window": [], "trend_window": []},
        "forecast": None,
        "forecast_reason": reason,
        "data_issues": issues,
    }


def analyze(
    points: Sequence[tuple[date | datetime | str, Any]],
    *,
    config: TrendConfig = DEFAULT_CONFIG,
    now: datetime | None = None,
    horizon: int | None = None,
) -> dict[str, Any]:
    try:
        cleaned = clean_series(points)
    except SeriesError as exc:
        return _insufficient(f"No usable observations: {exc}", [])
    df, issues = cleaned.frame, cleaned.issues
    n = len(df)
    if n < config.min_points:
        return _insufficient(
            f"Only {n} usable observation(s); at least {config.min_points} are required.",
            issues,
            {"n": n},
        )

    freq = infer_frequency(df["date"])
    if freq is None:
        return _insufficient("Observations are not evenly spaced daily, weekly or monthly.", issues, {"n": n})
    p = _FREQ[freq]
    coverage = _coverage(df, p["step"])
    if coverage < config.min_coverage:
        return _insufficient(
            f"Series is too sparse: {coverage:.0%} of expected {freq} points are present (minimum {config.min_coverage:.0%}).",
            issues,
            {"n": n, "coverage": round(coverage, 3), "frequency": freq},
        )
    now_dt = (now or datetime.now(UTC)).replace(tzinfo=None)
    age_days = (pd.Timestamp(now_dt).normalize() - df["date"].iloc[-1]).days
    if age_days > config.stale_after_periods * p["step"]:
        return _insufficient(
            f"Latest observation is {age_days} days old (> {config.stale_after_periods} {freq} periods); the series is stale.",
            issues,
            {
                "n": n,
                "frequency": freq,
                "last_date": df["date"].iloc[-1].date().isoformat(),
                "age_days": age_days,
            },
        )

    values = df["value"].to_numpy()
    w = min(p["recent"], n // 2)
    recent = values[-w:]
    previous = values[-2 * w : -w]
    recent_mean, previous_mean = float(recent.mean()), float(previous.mean())
    series_max = float(values.max())
    floor = max(config.base_floor_share * series_max, 1e-9)
    base = max(previous_mean, floor)
    growth_pct = (recent_mean - previous_mean) / base * 100.0
    floor_applied = previous_mean < floor
    level = recent_mean / series_max if series_max > 0 else 0.0

    baseline = values[max(0, n - 1 - 26) : n - 1]
    b_mean, b_std = (
        float(baseline.mean()),
        float(baseline.std(ddof=1)) if len(baseline) > 1 else 0.0,
    )
    z_latest = (float(values[-1]) - b_mean) / max(b_std, 0.05 * max(b_mean, 1.0))

    tw = min(p["trend"], n)
    tau_res = stats.kendalltau(np.arange(tw), values[-tw:])
    tau = 0.0 if math.isnan(tau_res.statistic) else float(tau_res.statistic)
    tau_p = 1.0 if math.isnan(tau_res.pvalue) else float(tau_res.pvalue)
    diffs = np.diff(values[-tw:])
    net = float(values[-1] - values[-tw])
    consistency = float(np.mean(np.sign(diffs) == np.sign(net))) if len(diffs) and net != 0 else 0.0

    strength, seas_note = seasonal_strength(df, p["period"], p["step"])
    yoy = None
    if n >= p["period"] + w:
        prior = values[-p["period"] - w : -p["period"]]
        pm = float(prior.mean())
        yoy = (recent_mean - pm) / max(pm, floor) * 100.0

    sma_short = float(values[-min(p["recent"], n) :].mean())
    sma_long = float(values[-min(p["trend"], n) :].mean())

    reasons: list[str] = []
    g, t = config.growth_threshold_pct, config
    spike_pct = (float(values[-1]) - b_mean) / max(b_mean, floor) * 100.0
    steps = values[-4:]
    abrupt = any(steps[i] >= 1.5 * max(steps[i - 1], floor) for i in range(1, len(steps)))
    if z_latest >= t.viral_z and spike_pct >= t.viral_growth_pct and abrupt:
        status, rule = "viral", "viral_spike"
        reasons.append(
            f"Latest value is {z_latest:.1f} standard deviations above its recent baseline (>= {t.viral_z})."
        )
        reasons.append("A step of at least +50% occurred within the last 3 observations (abrupt, not a gradual ramp).")
        reasons.append(
            f"Latest value is {spike_pct:.0f}% above its recent baseline mean (>= {t.viral_growth_pct:.0f}%)."
        )
    elif strength is not None and strength >= t.seasonal_strength:
        status, rule = "seasonal", "seasonal_pattern"
        reasons.append(
            f"Seasonal strength is {strength:.2f} (>= {t.seasonal_strength}) over a {p['period']}-step annual cycle."
        )
    elif growth_pct <= -g and tau <= t.declining_tau:
        status, rule = "declining", "sustained_decline"
        reasons.append(f"Recent mean fell {abs(growth_pct):.0f}% versus the previous window (<= -{g:.0f}%).")
        reasons.append(f"Kendall tau over the last {tw} points is {tau:.2f} (<= {t.declining_tau}).")
    elif growth_pct >= g and tau >= t.trending_tau and tau_p < t.trending_p and level >= t.trending_level:
        status, rule = "trending", "sustained_growth_high_level"
        reasons.append(
            f"Recent mean grew {growth_pct:.0f}% (>= {g:.0f}%) and the upward trend is significant (tau {tau:.2f}, p {tau_p:.3f})."
        )
        reasons.append(f"Recent level is {level:.0%} of the series peak (>= {t.trending_level:.0%}).")
    elif growth_pct >= g and tau >= t.emerging_tau and tau_p < t.emerging_p:
        status, rule = "emerging", "growth_from_low_base"
        reasons.append(
            f"Recent mean grew {growth_pct:.0f}% (>= {g:.0f}%) with a rising trend (tau {tau:.2f}, p {tau_p:.3f})."
        )
        reasons.append(f"Level is still {level:.0%} of the series peak (< {t.trending_level:.0%}), so it is early.")
    else:
        status, rule = "stable", "no_sustained_movement"
        if abs(growth_pct) >= g:
            reasons.append(
                f"Recent mean moved {growth_pct:+.0f}% but the direction is not consistent enough (tau {tau:.2f}, p {tau_p:.3f})."
            )
        else:
            reasons.append(f"Recent mean changed {growth_pct:+.1f}%, within +/-{g:.0f}%.")
    if floor_applied:
        reasons.append(
            "The previous window was near zero; growth was computed against a floor of 1% of the series peak."
        )
    if strength is None:
        reasons.append(f"Seasonality not assessed: {seas_note}.")

    fc, fc_reason = forecast_series(
        df,
        freq,
        horizon or p["forecast"],
        bool(strength is not None and strength >= t.seasonal_strength),
        p["period"],
        t.min_forecast_points,
    )
    return {
        "rules_version": RULES_VERSION,
        "status": status,
        "rule": rule,
        "reasons": reasons,
        "metrics": {
            "n": n,
            "frequency": freq,
            "coverage": round(coverage, 3),
            "first_date": df["date"].iloc[0].date().isoformat(),
            "last_date": df["date"].iloc[-1].date().isoformat(),
            "latest_value": float(values[-1]),
            "recent_window": w,
            "recent_mean": round(recent_mean, 4),
            "previous_mean": round(previous_mean, 4),
            "growth_pct": round(growth_pct, 2),
            "growth_base_floor_applied": floor_applied,
            "sma_short": round(sma_short, 4),
            "sma_long": round(sma_long, 4),
            "z_latest": round(z_latest, 3),
            "kendall_tau": round(tau, 3),
            "kendall_p": round(tau_p, 4),
            "consistency": round(consistency, 3),
            "level_vs_peak": round(level, 3),
            "seasonal_strength": None if strength is None else round(strength, 3),
            "yoy_pct": None if yoy is None else round(yoy, 2),
        },
        "anomalies": robust_anomalies(df, t.anomaly_robust_z),
        "supporting": {
            "recent_window": [d.date().isoformat() for d in df["date"].iloc[-w:]],
            "trend_window": [d.date().isoformat() for d in df["date"].iloc[-tw:]],
        },
        "forecast": fc,
        "forecast_reason": fc_reason,
        "data_issues": issues,
    }
