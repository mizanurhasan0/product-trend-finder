from collections.abc import Sequence
from datetime import UTC, date, datetime, timedelta
from typing import Any

import numpy as np
from fastapi.testclient import TestClient

from analytics_engine.main import app
from analytics_engine.trend import analyze, clean_series

NOW = datetime(2026, 12, 1, tzinfo=UTC)


def weekly(values: Sequence[float], end: datetime = datetime(2026, 11, 29)) -> list[tuple[date, float]]:
    n = len(values)
    return [((end - timedelta(weeks=n - 1 - i)).date(), v) for i, v in enumerate(values)]


def run(values: Sequence[float], **kw: Any) -> dict[str, Any]:
    return analyze(weekly(values), now=NOW, **kw)


def test_empty_and_short_series_are_insufficient() -> None:
    assert analyze([], now=NOW)["status"] == "insufficient_data"
    r = run([1, 2, 3])
    assert r["status"] == "insufficient_data" and r["forecast"] is None


def test_clean_series_reports_dropped_points() -> None:
    c = clean_series(
        [
            ("2026-01-01", 1),
            ("2026-01-01", 2),
            ("bad", 3),
            ("2026-01-08", None),
            ("2026-01-15", -4),
            ("2026-01-22", float("nan")),
        ]
    )
    assert len(c.frame) == 1 and c.frame["value"].iloc[0] == 2.0
    assert len(c.issues) == 4


def test_flat_noise_is_stable() -> None:
    rng = np.random.default_rng(1)
    r = run(list(50 + rng.normal(0, 2, 40)))
    assert r["status"] == "stable"


def test_sustained_growth_to_high_level_is_trending() -> None:
    r = run([20 + i * 2 for i in range(40)])
    assert r["status"] == "trending" and r["metrics"]["growth_pct"] > 20
    assert r["supporting"]["recent_window"]


def test_growth_from_low_base_is_emerging() -> None:
    r = run([5] * 28 + [6, 7, 8, 10, 12, 14, 16, 19, 22, 25, 28, 31])
    assert r["status"] in {"emerging", "trending"}
    assert r["metrics"]["growth_pct"] > 20


def test_spike_is_viral() -> None:
    r = run([30] * 38 + [35, 200])
    assert r["status"] == "viral" and r["anomalies"]


def test_decline() -> None:
    r = run([100 - i * 1.8 for i in range(40)])
    assert r["status"] == "declining"


def test_seasonal_needs_two_full_cycles() -> None:
    t = np.arange(120)
    vals = list(60 + 30 * np.sin(2 * np.pi * t / 52))
    r = run(vals)
    assert r["status"] == "seasonal" and r["metrics"]["seasonal_strength"] >= 0.6
    short = run(vals[:40])
    assert short["metrics"]["seasonal_strength"] is None


def test_gaps_are_not_filled_and_sparse_series_rejected() -> None:
    pts = [p for i, p in enumerate(weekly(list(range(1, 41)))) if i % 3 == 0]
    r = analyze(pts, now=NOW)
    assert r["status"] == "insufficient_data"


def test_stale_series_rejected() -> None:
    r = analyze(weekly([10 + i for i in range(30)], end=datetime(2026, 5, 1)), now=NOW)
    assert r["status"] == "insufficient_data" and "stale" in r["reasons"][0]


def test_forecast_only_with_enough_regular_history() -> None:
    assert run([20 + i for i in range(20)])["forecast"] is None
    r = run([20 + i for i in range(60)])
    fc = r["forecast"]
    assert fc and len(fc["points"]) == 8
    assert all(p["lower"] <= p["value"] <= p["upper"] for p in fc["points"])


def test_zero_base_growth_uses_floor() -> None:
    r = run([0] * 32 + [10] * 8)
    assert r["metrics"]["growth_base_floor_applied"] is True
    assert np.isfinite(r["metrics"]["growth_pct"])


def test_deterministic() -> None:
    v = [20 + i * 2 for i in range(40)]
    assert run(v) == run(v)


def test_endpoint() -> None:
    c = TestClient(app)
    body = {
        "metric": "search_interest_index",
        "as_of": NOW.isoformat(),
        "series": [{"date": str(d), "value": v} for d, v in weekly([20 + i * 2 for i in range(40)])],
    }
    res = c.post("/v1/trends/analyze", json=body)
    assert res.status_code == 200 and res.json()["result"]["status"] == "trending"
    assert c.post("/v1/trends/analyze", json={"metric": "x", "series": "no"}).status_code == 422
