"""M3 教案生成 Schema（粗版）。"""

from __future__ import annotations

from datetime import datetime
from typing import Literal, Optional
from uuid import UUID

from pydantic import BaseModel, ConfigDict, Field


class LessonPlanGenerateRequest(BaseModel):
    topic: str = Field(min_length=1, max_length=200)
    lesson_type: Literal["新授课", "习题课", "试卷讲评课", "高三复习课"] = "新授课"
    point_codes: list[str] = Field(default_factory=list)
    class_id: Optional[UUID] = None


class LessonPlanOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: UUID
    title: str
    topic: str
    lesson_type: str
    content: dict = Field(default_factory=dict)
    full_text: Optional[str] = None
    point_codes: list = Field(default_factory=list)
    created_at: datetime


class LessonPlanListResponse(BaseModel):
    total: int
    items: list[LessonPlanOut]
