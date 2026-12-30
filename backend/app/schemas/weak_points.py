"""薄弱考点定位 Schema（FR-12）。"""

from __future__ import annotations

from typing import Optional
from uuid import UUID

from pydantic import BaseModel, Field


class WeakPointItem(BaseModel):
    point_code: str
    point_name: Optional[str] = None
    theme: Optional[str] = None
    submission_count: int = 0
    diagnosed_count: int = 0
    notebook_count: int = 0
    error_count: int = 0
    error_sample_count: int = 0
    error_rate: float = 0.0
    top_error_types: list[str] = Field(default_factory=list)


class WeakPointsResponse(BaseModel):
    class_id: UUID
    class_name: str
    total_submissions: int
    diagnosed_submissions: int
    notebook_count: int
    error_type_distribution: dict[str, int] = Field(default_factory=dict)
    weak_points: list[WeakPointItem] = Field(default_factory=list)
    error_rate_definition: str = ""