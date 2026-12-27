"""M1 智能出题与组卷 Schema（粗版）。"""

from __future__ import annotations

from typing import Literal, Optional
from uuid import UUID

from pydantic import BaseModel, ConfigDict, Field


class QuestionGenerateRequest(BaseModel):
    point_codes: list[str] = Field(default_factory=list)
    difficulty: Literal["L1", "L2", "L3", "L4"] = "L2"
    question_type: Literal["单选", "多选", "填空", "解答", "选做"] = "单选"
    count: int = Field(default=1, ge=1, le=10)
    scene: str = "日常练习"  # 日常练习 / 单元检测 / 高考模拟 / 学科竞赛
    kind: Literal["原创", "变式", "压轴"] = "原创"


class QuestionOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: UUID
    stem: str
    options: list = Field(default_factory=list)
    answer: Optional[str] = None
    solution: Optional[str] = None
    question_type: str
    difficulty: str
    point_code: Optional[str] = None
    source: str
    review_status: str
    predicted_difficulty: Optional[str] = None
    content: Optional[str] = None


class QuestionListResponse(BaseModel):
    total: int
    items: list[QuestionOut]


class QuestionReviewRequest(BaseModel):
    decision: Literal["approve", "reject"]
    comment: Optional[str] = None


class DedupRequest(BaseModel):
    question_ids: list[UUID] = Field(default_factory=list)


class DedupResponse(BaseModel):
    duplicate_groups: list[list[UUID]]
    kept_ids: list[UUID]


class DifficultyPredictRequest(BaseModel):
    stem: str
    options: list[str] = Field(default_factory=list)
    solution: Optional[str] = None
    question_type: Optional[str] = None


class DifficultyPredictResponse(BaseModel):
    difficulty: str
    confidence: float = 0.0
    model: str = "heuristic-stub"


class PaperGenerateRequest(BaseModel):
    title: str = Field(min_length=1, max_length=200)
    scene: str = "单元检测"
    mode: Literal["random", "custom"] = "random"
    point_codes: list[str] = Field(default_factory=list)
    difficulty: Optional[str] = None
    question_count: int = Field(default=5, ge=1, le=30)
    total_score: float = Field(default=100.0, gt=0)
    question_ids: list[UUID] = Field(default_factory=list)


class PaperItemOut(BaseModel):
    question_id: UUID
    order_index: int
    score: float
    section: Optional[str] = None
    stem: Optional[str] = None
    question_type: Optional[str] = None
    difficulty: Optional[str] = None


class PaperOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: UUID
    title: str
    scene: Optional[str] = None
    total_score: float
    status: str
    items: list[PaperItemOut] = Field(default_factory=list)


class PaperListResponse(BaseModel):
    total: int
    items: list[PaperOut]
