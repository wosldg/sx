"""M2 批改 / 辅导 / 错题本 Schema（粗版）。"""

from __future__ import annotations

from datetime import datetime
from typing import Optional
from uuid import UUID

from pydantic import BaseModel, ConfigDict, Field


class RecognizeResponse(BaseModel):
    submission_id: UUID
    status: str
    latex: str = ""
    recognized_text: str = ""
    structured_steps: list[dict] = Field(default_factory=list)
    note: str = "粗版占位：公式识别模型接入后替换"


class DiagnoseRequest(BaseModel):
    submission_id: Optional[UUID] = None
    steps_text: Optional[str] = None
    standard_solution: Optional[str] = None
    point_code: Optional[str] = None
    question_text: Optional[str] = None


class ErrorItem(BaseModel):
    step_index: Optional[int] = None
    error_type: str
    location: Optional[str] = None
    reason: Optional[str] = None


class DiagnoseResponse(BaseModel):
    submission_id: Optional[UUID] = None
    error_count: int = 0
    errors: list[ErrorItem] = Field(default_factory=list)
    weak_points: list[str] = Field(default_factory=list)
    summary: str = ""
    notebook_id: Optional[UUID] = None


class TutorChatRequest(BaseModel):
    message: str = Field(min_length=1)
    session_id: Optional[UUID] = None
    submission_id: Optional[UUID] = None
    context: Optional[str] = None


class TutorChatResponse(BaseModel):
    session_id: UUID
    answer: str


class NotebookItemOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: UUID
    user_id: UUID
    submission_id: Optional[UUID] = None
    question_text: Optional[str] = None
    point_code: Optional[str] = None
    error_type: Optional[str] = None
    diagnosis: dict = Field(default_factory=dict)
    tutoring_summary: Optional[str] = None
    created_at: datetime


class NotebookListResponse(BaseModel):
    total: int
    items: list[NotebookItemOut]
