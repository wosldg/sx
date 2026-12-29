"""M1 智能出题与组卷 Schema。"""

from __future__ import annotations

from datetime import datetime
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
    question_category: Optional[str] = None
    mother_question_id: Optional[UUID] = None


class QuestionListResponse(BaseModel):
    total: int
    items: list[QuestionOut]


class QuestionReviewRequest(BaseModel):
    decision: Literal["approve", "reject"]
    comment: Optional[str] = None


class DedupRequest(BaseModel):
    question_ids: list[UUID] = Field(default_factory=list)


class DedupMatch(BaseModel):
    kept_id: UUID
    duplicate_id: UUID
    total: float
    stem: float
    skeleton: float
    solution: Optional[float] = None
    answer: Optional[float] = None
    options: Optional[float] = None
    exact: bool = False
    kept_stem: str = ""
    duplicate_stem: str = ""


class DedupResponse(BaseModel):
    duplicate_groups: list[list[UUID]]
    kept_ids: list[UUID]
    threshold: float = 0.8
    matches: list[DedupMatch] = Field(default_factory=list)


class DifficultyPredictRequest(BaseModel):
    stem: str
    options: list[str] = Field(default_factory=list)
    solution: Optional[str] = None
    question_type: Optional[str] = None


class DifficultyPredictResponse(BaseModel):
    difficulty: str
    confidence: float = 0.0
    model: str = "heuristic-stub"


class BlueprintItem(BaseModel):
    """细目表格子：一个「知识点 × 难度 × 题型」的题量与分值配置。"""

    point_code: str
    difficulty: Literal["L1", "L2", "L3", "L4"]
    question_type: Literal["单选", "多选", "填空", "解答", "选做"]
    count: int = Field(default=1, ge=1, le=30)
    score: float = Field(default=5.0, gt=0)


class PaperGenerateRequest(BaseModel):
    title: str = Field(min_length=1, max_length=200)
    scene: str = "单元检测"
    mode: Literal["random", "custom", "blueprint"] = "random"
    point_codes: list[str] = Field(default_factory=list)
    difficulty: Optional[str] = None
    question_count: int = Field(default=5, ge=1, le=30)
    total_score: float = Field(default=100.0, gt=0)
    question_ids: list[UUID] = Field(default_factory=list)
    # 细目表组卷（传入后自动按 blueprint 模式处理）
    blueprint: list[BlueprintItem] = Field(default_factory=list)
    # 题目来源模式：fast=纯题库 / hybrid=题库优先 AI 补缺口 / new=纯 AI
    source_mode: Literal["fast", "hybrid", "new"] = "hybrid"
    # 试卷结构校验目标（不传时由细目表推导）：各难度占比、题型构成
    difficulty_ratio: Optional[dict[str, float]] = None
    type_mix: Optional[dict[str, float]] = None
    edition: Optional[str] = None
    book: Optional[str] = None
    chapter: Optional[str] = None


class PaperUpdateRequest(BaseModel):
    title: Optional[str] = Field(default=None, min_length=1, max_length=200)
    scene: Optional[str] = None


class PaperQuickGenerateRequest(BaseModel):
    """简化组卷：知识点 + 场景模板 + 总题量（后端自动摊成细目表）。

    - source_mode：hybrid=题库优先 AI 补缺（默认）/ new=AI 优先 / fast=纯题库
    - difficulty_ratio：高级设置里的难度比例（默认按场景模板）
    - type_mix：题型构成权重，如 {"单选": 8, "填空": 4, "解答": 4}（默认按场景模板）
    - type_diff_grid：题型×难度手工指定题数，如 {"解答": {"L1": 2}}，留空格自动分配
    - level_config：各难度每题分值，如 {"L1": {"score": 5}}
    """

    title: str = Field(..., min_length=1, max_length=200)
    scene: str = "单元检测"
    point_codes: list[str] = Field(..., min_length=1)
    question_count: int = Field(default=10, ge=1, le=50)
    difficulty_ratio: Optional[dict[str, float]] = None
    source_mode: str = "hybrid"
    type_mix: Optional[dict[str, float]] = None
    type_diff_grid: Optional[dict[str, dict[str, int]]] = None
    level_config: Optional[dict[str, dict]] = None


class PaperTaskOut(BaseModel):
    task_id: str
    status: str
    total: int = 0
    done: int = 0
    message: Optional[str] = None
    paper_id: Optional[UUID] = None
    error: Optional[str] = None


class PaperPublishRequest(BaseModel):
    """发布试卷：指定接收班级（不传或为空表示不发放给班级）与作答截止时间（None=不限时间）。"""

    class_ids: list[UUID] = Field(default_factory=list)
    deadline: Optional[datetime] = None
    # 按作业配置抽样审核比例（0~1）；None 表示使用全局默认
    sampling_ratio: Optional[float] = Field(default=None, gt=0, le=1)


class PaperAssignmentOut(BaseModel):
    class_id: UUID
    class_name: str


class PaperItemOut(BaseModel):
    question_id: UUID
    order_index: int
    score: float
    section: Optional[str] = None
    stem: Optional[str] = None
    question_type: Optional[str] = None
    difficulty: Optional[str] = None
    point_code: Optional[str] = None
    answer: Optional[str] = None
    solution: Optional[str] = None
    source: Optional[str] = None
    review_status: Optional[str] = None
    question_category: Optional[str] = None
    llm_review_status: Optional[str] = None
    llm_review_comment: Optional[str] = None


class PaperOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: UUID
    title: str
    scene: Optional[str] = None
    total_score: float
    status: str
    structure: dict = Field(default_factory=dict)
    created_at: Optional[datetime] = None
    deadline: Optional[datetime] = None
    assigned_classes: list[PaperAssignmentOut] = Field(default_factory=list)
    items: list[PaperItemOut] = Field(default_factory=list)


class PaperListResponse(BaseModel):
    total: int
    items: list[PaperOut]


class PaperLlmReviewOut(BaseModel):
    """大模型一审结果汇总。"""

    reviewed: int = 0
    ok: int = 0
    needs_review: int = 0
    failed: int = 0
    approved: int = 0


class PaperSpotCheckSampleOut(BaseModel):
    """人工抽检样本（含答案与解析，供教师核验）。"""

    items: list[PaperItemOut] = Field(default_factory=list)
    pending_count: int = 0


class PaperSpotCheckRequest(BaseModel):
    """抽检结论：passed=True 批量放行剩余待审核 AI 题。"""

    passed: bool
    comment: Optional[str] = Field(default=None, max_length=300)


class PaperSpotCheckOut(BaseModel):
    passed: bool
    approved: int = 0
    remaining_pending: int = 0


class StudentPaperItemOut(BaseModel):
    """学生端做题视图：不含答案与解析。"""

    question_id: UUID
    order_index: int
    score: float
    section: Optional[str] = None
    stem: Optional[str] = None
    options: list = Field(default_factory=list)
    question_type: Optional[str] = None
    difficulty: Optional[str] = None
    point_code: Optional[str] = None


class StudentPaperOut(BaseModel):
    id: UUID
    title: str
    scene: Optional[str] = None
    total_score: float
    status: str
    created_at: Optional[datetime] = None
    deadline: Optional[datetime] = None
    items: list[StudentPaperItemOut] = Field(default_factory=list)


class StudentPaperListResponse(BaseModel):
    total: int
    items: list[StudentPaperOut]


class KnowledgePointStockItem(BaseModel):
    point_code: str
    name: str
    theme: Optional[str] = None
    level: Optional[str] = None
    book: Optional[str] = None
    chapter: Optional[str] = None
    section: Optional[str] = None
    # stock[difficulty][question_type] = 可用题数
    stock: dict[str, dict[str, int]] = Field(default_factory=dict)
    stock_total: int = 0


class KnowledgePointListResponse(BaseModel):
    total: int
    items: list[KnowledgePointStockItem]


class TextbookPointOut(BaseModel):
    point_code: str
    name: str
    order_index: int = 0
    treatment: Optional[str] = None
    depth: Optional[str] = None


class TextbookSectionOut(BaseModel):
    section: str
    points: list[TextbookPointOut]


class TextbookChapterOut(BaseModel):
    chapter: str
    point_count: int
    sections: list[TextbookSectionOut]


class TextbookBookOut(BaseModel):
    book: str
    point_count: int
    chapters: list[TextbookChapterOut]


class TextbookEditionOut(BaseModel):
    code: str
    name: str
    point_count: int


class TextbookTreeResponse(BaseModel):
    editions: list[TextbookEditionOut]
    edition: Optional[str] = None
    books: list[TextbookBookOut]
