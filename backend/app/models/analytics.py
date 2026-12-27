"""班级学情分析报告模型（M4 / FR-11~12）。"""

from __future__ import annotations

from typing import Optional, Union
from uuid import UUID

from sqlalchemy import ForeignKey, String
from sqlalchemy.orm import Mapped, mapped_column

from app.models._types import json_type
from app.models.base import Base, TimestampMixin, UUIDPrimaryKeyMixin


class ClassAnalyticsReport(UUIDPrimaryKeyMixin, TimestampMixin, Base):
    __tablename__ = "class_analytics_reports"

    class_id: Mapped[Union[UUID, None]] = mapped_column(
        ForeignKey("school_classes.id", ondelete="SET NULL"), nullable=True, index=True
    )
    title: Mapped[str] = mapped_column(String(200), nullable=False, default="班级学情分析报告")
    payload: Mapped[dict] = mapped_column(json_type, nullable=False, default=dict)
    created_by: Mapped[Union[UUID, None]] = mapped_column(
        ForeignKey("users.id", ondelete="SET NULL"), nullable=True
    )
