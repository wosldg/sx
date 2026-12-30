"""高考考情与课标文档模型（t5：考情表 / 课标原文入 DB）。

数据来源：
  - exam_profiles：knowledge/layer3_考点考情表.csv（当前 XGK-2 54 个考点）
  - curriculum_documents：knowledge/课标原文_2017版2020修订.md（按章）+ 课标_学业质量水平.md
导入脚本：backend/scripts/import_curriculum.py（幂等 upsert）
"""

from __future__ import annotations

from typing import Union

from sqlalchemy import Integer, String, Text
from sqlalchemy.orm import Mapped, mapped_column

from app.models._types import json_type
from app.models.base import Base, TimestampMixin


class ExamProfile(TimestampMixin, Base):
    """考点考情（新高考卷种考点出现频率/题型/难度/考查角度）。"""

    __tablename__ = "exam_profiles"

    chunk_id: Mapped[str] = mapped_column(String(80), primary_key=True)
    paper_code: Mapped[str] = mapped_column(String(20), nullable=False, index=True)
    point_code: Mapped[str] = mapped_column(String(40), nullable=False, index=True)
    freq: Mapped[str] = mapped_column(String(10), nullable=False, default="")
    freq_stat: Mapped[str] = mapped_column(String(200), nullable=False, default="")
    appear_years: Mapped[str] = mapped_column(String(100), nullable=False, default="")
    typical_type: Mapped[str] = mapped_column(String(100), nullable=False, default="")
    typical_level: Mapped[str] = mapped_column(String(20), nullable=False, default="")
    exam_angle: Mapped[str] = mapped_column(Text(), nullable=False, default="")
    score_avg: Mapped[str] = mapped_column(String(20), nullable=False, default="")
    source: Mapped[dict] = mapped_column(json_type, nullable=False, default=dict)
    status: Mapped[str] = mapped_column(String(20), nullable=False, default="active")


class CurriculumDocument(TimestampMixin, Base):
    """课标原文分章文档（内部教学研究引用，不对外再分发原文）。"""

    __tablename__ = "curriculum_documents"

    chunk_id: Mapped[str] = mapped_column(String(80), primary_key=True)
    doc_type: Mapped[str] = mapped_column(String(30), nullable=False, index=True)
    title: Mapped[str] = mapped_column(String(200), nullable=False)
    chapter: Mapped[Union[str, None]] = mapped_column(String(100), nullable=True, index=True)
    page_start: Mapped[Union[int, None]] = mapped_column(Integer(), nullable=True)
    page_end: Mapped[Union[int, None]] = mapped_column(Integer(), nullable=True)
    content: Mapped[str] = mapped_column(Text(), nullable=False, default="")
    embed_text: Mapped[Union[str, None]] = mapped_column(Text(), nullable=True)
    source: Mapped[dict] = mapped_column(json_type, nullable=False, default=dict)
    status: Mapped[str] = mapped_column(String(20), nullable=False, default="active")
