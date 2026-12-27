"""教案模型（M3 教学辅助与教案生成）。"""

from __future__ import annotations

from typing import Optional, Union
from uuid import UUID

from sqlalchemy import ForeignKey, String, Text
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
