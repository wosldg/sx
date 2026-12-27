"""管理员知识库 ORM 模型（SQLite/PostgreSQL 兼容版）。"""

from __future__ import annotations

from datetime import datetime
from typing import Any, Optional, Union
from uuid import UUID, uuid4

from sqlalchemy import JSON, DateTime, String, Text, Uuid, text
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.orm import Mapped, mapped_column

from app.models.base import Base

# 用 JSON（SQLite 走 TEXT + 自动 json 序列化/反序列化，PostgreSQL 走 JSONB）。
json_type = JSON().with_variant(JSONB(), "postgresql")


class AdminKnowledge(Base):
    """管理员知识库 — 存储和管理知识库数据。"""

    __tablename__ = "admin_knowledge"

    id: Mapped[UUID] = mapped_column(
        Uuid,
        primary_key=True,
        default=uuid4,
    )
    name: Mapped[str] = mapped_column(String(300), nullable=False, comment="知识库名称")
    description: Mapped[Union[str, None]] = mapped_column(Text(), comment="描述")
    job_id: Mapped[str] = mapped_column(String(100), nullable=False, comment="关联ID")
    job_name: Mapped[str] = mapped_column(String(300), nullable=False, comment="名称")
    version: Mapped[str] = mapped_column(
        String(50), nullable=False, server_default=text("'1.0'")
    )
    skills_data: Mapped[Any] = mapped_column(json_type, nullable=False, default=list)
    levels_data: Mapped[Any] = mapped_column(json_type, nullable=False, default=dict)
    meta_data: Mapped[Any] = mapped_column(json_type, nullable=False, default=dict)
    status: Mapped[str] = mapped_column(
        String(20), nullable=False, server_default=text("'draft'")
    )
    created_by: Mapped[Union[str, None]] = mapped_column(String(100), comment="创建者ID")
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        nullable=False,
        server_default=text("CURRENT_TIMESTAMP"),
    )
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        nullable=False,
        server_default=text("CURRENT_TIMESTAMP"),
    )

    def __init__(self, **kwargs: Any) -> None:
        kwargs.setdefault("skills_data", [])
        kwargs.setdefault("levels_data", {})
        kwargs.setdefault("meta_data", {})
        super().__init__(**kwargs)
