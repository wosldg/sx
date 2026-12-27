"""管理员知识库 Pydantic Schemas。"""

from __future__ import annotations

from datetime import datetime
from enum import Enum
from typing import Any, Literal
from uuid import UUID

from pydantic import BaseModel, Field


# ── 列表页响应（轻量级，不包含大字段） ──

class AdminKnowledgeItem(BaseModel):
    id: UUID
    name: str
    job_id: str
    job_name: str
    version: str
    status: str
    skills_count: int = Field(
        description="技能数量，从 skills_data 计算得出"
    )
    updated_at: datetime


# ── 列表分页响应，复用 admin.PageResult 基类 ──

class AdminKnowledgeListResponse(BaseModel):
    """分页列表响应。"""
    data: list[AdminKnowledgeItem]
    total: int
    page: int
    page_size: int


# ── 详情页响应（完整数据） ──

class AdminKnowledgeDetail(BaseModel):
    id: UUID
    name: str
    description: str | None = None
    job_id: str
    job_name: str
    version: str
    skills_data: Any = Field(default_factory=list)
    levels_data: dict = Field(default_factory=dict)
    meta_data: dict = Field(default_factory=dict)
    status: str
    created_by: str | None = None
    created_at: datetime
    updated_at: datetime


# ── 创建请求 ──

class AdminKnowledgeCreate(BaseModel):
    name: str
    description: str | None = None
    job_id: str
    job_name: str


# ── 更新请求 ──

class AdminKnowledgeUpdate(BaseModel):
    name: str | None = None
    description: str | None = None
    status: Literal["draft", "published", "archived"] | None = None


# ── 导入结果 ──

class ImportResult(BaseModel):
    total_skills: int
    total_modules: int
    total_questions: int
    warnings: list[str] = []
    errors: list[str] = []


# ── 导出结果 ──

class ExportFormat(str, Enum):
    JSON = "json"
    EXCEL = "excel"
    CSV = "csv"


# ── 统计信息 ──

class AdminKnowledgeStats(BaseModel):
    total_knowledge_bases: int
    published_count: int
    draft_count: int
    archived_count: int
    total_skills: int
