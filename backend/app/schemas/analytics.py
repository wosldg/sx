"""M4 学情分析 Schema（粗版）。"""

from __future__ import annotations

from datetime import datetime
from typing import Optional
from uuid import UUID

from pydantic import BaseModel, ConfigDict, Field


class AnalyticsReportRequest(BaseModel):
    class_id: Optional[UUID] = None
    paper_id: Optional[UUID] = None
    title: str = "班级学情分析报告"


class AnalyticsReportOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: UUID
    class_id: Optional[UUID] = None
    title: str
    payload: dict = Field(default_factory=dict)
    created_at: datetime


class AnalyticsReportListResponse(BaseModel):
    total: int
    items: list[AnalyticsReportOut]
