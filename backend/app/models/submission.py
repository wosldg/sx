"""手写解题上传与诊断结果模型（M2 智能辅导与批改）。"""

from __future__ import annotations

from typing import Optional, Union
from uuid import UUID

from sqlalchemy import ForeignKey, String, Text
from sqlalchemy.orm import Mapped, mapped_column

from app.models._types import json_type
from app.models.base import Base, TimestampMixin, UUIDPrimaryKeyMixin


class HandwrittenSubmission(UUIDPrimaryKeyMixin, TimestampMixin, Base):
    """学生/教师上传的手写解题过程图片及识别、诊断结果。"""

    __tablename__ = "handwritten_submissions"

    user_id: Mapped[Union[UUID, None]] = mapped_column(
        ForeignKey("users.id", ondelete="SET NULL"), nullable=True, index=True
    )
    class_id: Mapped[Union[UUID, None]] = mapped_column(
        ForeignKey("school_classes.id", ondelete="SET NULL"), nullable=True, index=True
    )
    image_path: Mapped[Union[str, None]] = mapped_column(String(500), nullable=True)
    original_filename: Mapped[Union[str, None]] = mapped_column(String(255), nullable=True)
    recognized_latex: Mapped[Union[str, None]] = mapped_column(Text(), nullable=True)
    recognized_text: Mapped[Union[str, None]] = mapped_column(Text(), nullable=True)
    structured_steps: Mapped[list] = mapped_column(json_type, nullable=False, default=list)
    diagnosis: Mapped[dict] = mapped_column(json_type, nullable=False, default=dict)
    point_code: Mapped[Union[str, None]] = mapped_column(String(40), nullable=True)
    status: Mapped[str] = mapped_column(String(20), nullable=False, default="uploaded")
    # uploaded -> recognized -> diagnosed
