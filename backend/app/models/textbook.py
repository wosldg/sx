"""教材版本映射模型（版本 → 册 → 章 → 节 → 考点）。"""

from __future__ import annotations

from typing import Union

from sqlalchemy import Integer, String, Text
from sqlalchemy.orm import Mapped, mapped_column

from app.models.base import Base, TimestampMixin


class TextbookMapping(TimestampMixin, Base):
    """考点在教材中的位置（来自 knowledge/layer2_教材版本映射_*.csv，幂等导入）。"""

    __tablename__ = "textbook_mappings"

    edition: Mapped[str] = mapped_column(String(30), primary_key=True)
    point_code: Mapped[str] = mapped_column(String(40), primary_key=True)
    edition_name: Mapped[str] = mapped_column(String(40), nullable=False, default="")
    book: Mapped[str] = mapped_column(String(80), nullable=False, index=True)
    chapter: Mapped[str] = mapped_column(String(120), nullable=False, index=True)
    section: Mapped[Union[str, None]] = mapped_column(String(60), nullable=True)
    order_index: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    treatment: Mapped[Union[str, None]] = mapped_column(String(20), nullable=True)
    depth: Mapped[Union[str, None]] = mapped_column(String(20), nullable=True)
    remark: Mapped[Union[str, None]] = mapped_column(Text(), nullable=True)
