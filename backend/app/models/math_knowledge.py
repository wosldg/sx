"""高中数学考点知识库模型（M5 知识库检索 / RAG 数据源）。"""

from __future__ import annotations

from typing import Union

from sqlalchemy import String, Text
from sqlalchemy.orm import Mapped, mapped_column

from app.models._types import json_type
from app.models.base import Base, TimestampMixin


class MathKnowledgePoint(TimestampMixin, Base):
    """高中数学考点（来自 newdata/chunks/knowledge.jsonl，按 chunk_id 主键幂等导入）。"""

    __tablename__ = "math_knowledge_points"

    chunk_id: Mapped[str] = mapped_column(String(80), primary_key=True)
    point_code: Mapped[str] = mapped_column(String(40), nullable=False, index=True)
    name: Mapped[str] = mapped_column(String(200), nullable=False, index=True)
    theme: Mapped[Union[str, None]] = mapped_column(String(100), nullable=True, index=True)
    standard: Mapped[Union[str, None]] = mapped_column(Text(), nullable=True)
    definition: Mapped[Union[str, None]] = mapped_column(Text(), nullable=True)
    note: Mapped[Union[str, None]] = mapped_column(Text(), nullable=True)
    level: Mapped[Union[str, None]] = mapped_column(String(10), nullable=True)
    literacy: Mapped[list] = mapped_column(json_type, nullable=False, default=list)
    quality_flag: Mapped[str] = mapped_column(String(20), nullable=False, default="ok")
    keywords: Mapped[list] = mapped_column(json_type, nullable=False, default=list)
    misconceptions: Mapped[list] = mapped_column(json_type, nullable=False, default=list)
    prerequisite: Mapped[list] = mapped_column(json_type, nullable=False, default=list)
    follow_up: Mapped[list] = mapped_column(json_type, nullable=False, default=list)
    embed_text: Mapped[Union[str, None]] = mapped_column(Text(), nullable=True)
    source: Mapped[dict] = mapped_column(json_type, nullable=False, default=dict)
    status: Mapped[str] = mapped_column(String(20), nullable=False, default="active")
