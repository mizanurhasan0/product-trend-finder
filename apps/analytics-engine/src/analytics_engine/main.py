"""Analytics engine entrypoint: health plus explainable trend analysis (see trend.py)."""

from datetime import UTC, datetime
from typing import Literal

from fastapi import Depends, FastAPI, Header, HTTPException
from pydantic import BaseModel

from . import __version__
from .config import get_settings
from .schemas import AnalyzeRequest, AnalyzeResponse
from .trend import analyze


class Health(BaseModel):
    status: Literal["ok"]
    service: str
    version: str
    timestamp: str


app = FastAPI(title="GPI Analytics Engine", version=__version__)


@app.get("/health", response_model=Health)
def health() -> Health:
    return Health(
        status="ok",
        service="analytics-engine",
        version=__version__,
        timestamp=datetime.now(UTC).isoformat(),
    )


def require_internal_token(x_internal_token: str | None = Header(default=None)) -> None:
    """When ANALYTICS_INTERNAL_TOKEN is set, only callers presenting it may use the engine."""
    expected = get_settings().analytics_internal_token
    if expected and x_internal_token != expected:
        raise HTTPException(status_code=401, detail="invalid internal token")


@app.post(
    "/v1/trends/analyze",
    response_model=AnalyzeResponse,
    dependencies=[Depends(require_internal_token)],
)
def analyze_trend(req: AnalyzeRequest) -> AnalyzeResponse:
    points = [(p.date, p.value) for p in req.series]
    result = analyze(points, now=req.as_of, horizon=req.horizon)
    return AnalyzeResponse(metric=req.metric, result=result)
