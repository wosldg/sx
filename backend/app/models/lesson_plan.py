"""教案模型（M3 教学辅助与教案生成）。"""

from __future__ import annotations

from typing import Optional, Union
from uuid import UUID

from sqlalchemy import ForeignKey, Integer, LargeBinary, String, Text
from sqlalchemy.orm import Mapped, mapped_column

from app.models._types import json_type
from app.models.base import Base, TimestampMixin, UUIDPrimaryKeyMixin


class LessonPlan(UUIDPrimaryKeyMixin, TimestampMixin, Base):
    __tablename__ = "lesson_plans"

    title: Mapped[str] = mapped_column(String(200), nullable=False)
    topic: Mapped[str] = mapped_column(String(200), nullable=False)
    lesson_type: Mapped[str] = mapped_column(String(40), nullable=False)
    # 新授课 / 习题课 / 试卷讲评课 / 高三复习课
    content: Mapped[dict] = mapped_column(json_type, nullable=False, default=dict)
    full_text: Mapped[Union[str, None]] = mapped_column(Text(), nullable=True)
    point_codes: Mapped[list] = mapped_column(json_type, nullable=False, default=list)
    created_by: Mapped[Union[UUID, None]] = mapped_column(
        ForeignKey("users.id", ondelete="SET NULL"), nullable=True
    )


class LessonPlanChunk(TimestampMixin, Base):
    """教案环节切片（来自 newdata/chunks/lesson_plans.jsonl，规范 5.4：按教学环节切、保留 plan_id + section_index）。"""

    __tablename__ = "lesson_plan_chunks"

    chunk_id: Mapped[str] = mapped_column(String(80), primary_key=True)
    plan_id: Mapped[str] = mapped_column(String(40), nullable=False, index=True)
    plan_title: Mapped[str] = mapped_column(String(200), nullable=False)
    lesson_type: Mapped[str] = mapped_column(String(40), nullable=False, default="新授课", index=True)
    section_name: Mapped[str] = mapped_column(String(200), nullable=False)
    section_index: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    point_codes: Mapped[list] = mapped_column(json_type, nullable=False, default=list)
    content: Mapped[str] = mapped_column(Text(), nullable=False, default="")
    embed_text: Mapped[Union[str, None]] = mapped_column(Text(), nullable=True)
    quality_flag: Mapped[str] = mapped_column(String(20), nullable=False, default="ok")
    source: Mapped[dict] = mapped_column(json_type, nullable=False, default=dict)
    status: Mapped[str] = mapped_column(String(20), nullable=False, default="active")


class LessonPlanTemplate(UUIDPrimaryKeyMixin, TimestampMixin, Base):
    """教师上传的学校教案模板（解析章节框架后持久化，仅上传者/管理员可删除）。"""

    __tablename__ = "lesson_plan_templates"

    name: Mapped[str] = mapped_column(String(200), nullable=False)
    # docx / md / txt
    format: Mapped[str] = mapped_column(String(20), nullable=False)
    file_name: Mapped[str] = mapped_column(String(255), nullable=False)
    description: Mapped[Union[str, None]] = mapped_column(Text(), nullable=True)
    # 解析出的章节框架：[{"level": 1, "title": "..."}]
    chapters: Mapped[list] = mapped_column(json_type, nullable=False, default=list)
    # 原始文件字节（保留原始文件）
    content: Mapped[Union[bytes, None]] = mapped_column(LargeBinary, nullable=True)
    created_by: Mapped[Union[UUID, None]] = mapped_column(
        ForeignKey("users.id", ondelete="SET NULL"), nullable=True
    )
