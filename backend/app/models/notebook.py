"""个人错题本模型（M2 / FR-09）。"""

from __future__ import annotations

from typing import Optional, Union
from uuid import UUID

from sqlalchemy import ForeignKey, String, Text
from sqlalchemy.orm import Mapped, mapped_column

from app.models._types import json_type
from app.models.base import Base, TimestampMixin, UUIDPrimaryKeyMixin


class ErrorNotebook(UUIDPrimaryKeyMixin, TimestampMixin, Base):
    __tablename__ = "error_notebooks"

    user_id: Mapped[UUID] = mapped_column(
        ForeignKey("users.id", ondelete="CASCADE"), nullable=False, index=True
    )
    submission_id: Mapped[Union[UUID, None]] = mapped_column(
        ForeignKey("handwritten_submissions.id", ondelete="SET NULL"), nullable=True
    )
    # 来源题目（作业批改自动收录时用于同生同题去重）
    question_id: Mapped[Union[UUID, None]] = mapped_column(
        ForeignKey("questions.id", ondelete="SET NULL"), nullable=True, index=True
    )
    question_text: Mapped[Union[str, None]] = mapped_column(Text(), nullable=True)
    point_code: Mapped[Union[str, None]] = mapped_column(String(40), nullable=True, index=True)
    error_type: Mapped[Union[str, None]] = mapped_column(String(40), nullable=True, index=True)
    diagnosis: Mapped[dict] = mapped_column(json_type, nullable=False, default=dict)
    tutoring_summary: Mapped[Union[str, None]] = mapped_column(Text(), nullable=True)

    @property
    def mastered(self) -> bool:
        """是否已通过「去做错题」答对并标记为已掌握（存储于 diagnosis JSON，兼容旧库无需改表）。"""
        return bool((self.diagnosis or {}).get("mastered"))

    @property
    def mastered_at(self) -> Union[str, None]:
        value = (self.diagnosis or {}).get("mastered_at")
        return str(value) if value else None
