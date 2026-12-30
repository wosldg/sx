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
    # 以下为扩展可选字段：不传时保持原生成逻辑
    class_hours: Optional[int] = Field(default=None, ge=1, le=40)  # 课时数
    knowledge_points: list[str] = Field(default_factory=list)  # 知识点（名称，区别于 point_codes）
    class_level_description: Optional[str] = Field(default=None, max_length=500)  # 班级层次和描述
    template_id: Optional[str] = None  # 模板库模板 id（内置字符串 id 或上传模板 UUID）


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


class LessonPlanTemplateOut(BaseModel):
    lesson_type: str
    name: str
    description: str
    stages: list[str] = Field(default_factory=list)


class TemplateChapter(BaseModel):
    level: int
    title: str


class TemplateLibraryItem(BaseModel):
    id: str
    name: str
    format: str
    subject: Optional[str] = None
    description: Optional[str] = None
    chapters: list[TemplateChapter] = Field(default_factory=list)
    source: Literal["builtin", "upload"]
    is_builtin: bool
    can_delete: bool
    created_by: Optional[str] = None
    created_at: Optional[datetime] = None


class TemplateLibraryResponse(BaseModel):
    total: int
    builtin_count: int
    upload_count: int
    items: list[TemplateLibraryItem]
