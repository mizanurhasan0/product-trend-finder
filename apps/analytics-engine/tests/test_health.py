from fastapi.testclient import TestClient

from analytics_engine.main import app


def test_health() -> None:
    res = TestClient(app).get("/health")
    assert res.status_code == 200
    body = res.json()
    assert body["status"] == "ok"
    assert body["service"] == "analytics-engine"
