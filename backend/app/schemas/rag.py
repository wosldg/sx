"""M5 数学知识库检索 Schema（粗版）。"""

from __future__ import annotations

from typing import Optional

from pydantic import BaseModel, Field


class RagRetrieveRequest(BaseModel):
    query: str = Field(min_length=1)
    top_k: int = Field(default=5, ge=1, le=20)
    knowledge_type: str | None = None  # knowledge_point / question（粗版仅知识点）


class RagHit(BaseModel):
    chunk_id: str
    point_code: str
    name: str
    theme: Optional[str] = None
    definition: Optional[str] = None
    standard: Optional[str] = None
    quality_flag: str = "ok"
    score: float = 0.0


class RagRetrieveResponse(BaseModel):
    query: str
    hits: list[RagHit]
    mode: str = "keyword"  # keyword（粗版）/ hybrid（TODO 接入 Milvus 语义检索）


class KnowledgeListResponse(BaseModel):
    total: int
    items: list[RagHit]
