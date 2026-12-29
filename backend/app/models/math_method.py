"""数学解题方法/错因模型（M2 辅导批改 / M5 知识库检索的数据源）。"""

from __future__ import annotations

from typing import Union

from sqlalchemy import String, Text
from sqlalchemy.orm import Mapped, mapped_column

from app.models._types import json_type
from app.models.base import Base, TimestampMixin


class MathMethod(TimestampMixin, Base):
    """解题方法与常见错误（来自 newdata/chunks/methods.jsonl，按 chunk_id 主键幂等导入）。"""

    __tablename__ = "math_methods"

    chunk_id: Mapped[str] = mapped_column(String(80), primary_key=True)
    type: Mapped[str] = mapped_column(String(20), nullable=False, default="method")
    error_type: Mapped[Union[str, None]] = mapped_column(String(20), nullable=True)
    point_code: Mapped[str] = mapped_column(String(40), nullable=False, index=True)
    title: Mapped[str] = mapped_column(String(300), nullable=False)
    description: Mapped[Union[str, None]] = mapped_column(Text(), nullable=True)
    example: Mapped[Union[str, None]] = mapped_column(Text(), nullable=True)
    fix_advice: Mapped[Union[str, None]] = mapped_column(Text(), nullable=True)
    embed_text: Mapped[Union[str, None]] = mapped_column(Text(), nullable=True)
    source: Mapped[dict] = mapped_column(json_type, nullable=False, default=dict)
    mapping_note: Mapped[Union[str, None]] = mapped_column(Text(), nullable=True)
    signal_id: Mapped[Union[str, None]] = mapped_column(String(40), nullable=True)
    quality_flag: Mapped[str] = mapped_column(String(20), nullable=False, default="ok")
    status: Mapped[str] = mapped_column(String(20), nullable=False, default="active")
