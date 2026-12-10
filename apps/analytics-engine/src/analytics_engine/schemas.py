from datetime import date, datetime
from typing import Any

from pydantic import BaseModel, Field


class SeriesPoint(BaseModel):
    date: date | datetime
    value: float | None = None


class AnalyzeRequest(BaseModel):
    metric: str = Field(min_length=1, max_length=100)
    series: list[SeriesPoint] = Field(max_length=5000)
    horizon: int | None = Field(default=None, ge=1, le=120)
    # Pin "now" for reproducible analyses and tests; defaults to the current UTC time.
    as_of: datetime | None = None


class AnalyzeResponse(BaseModel):
    metric: str
    result: dict[str, Any]
