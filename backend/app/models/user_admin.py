"""用户管理操作日志模型（用户与权限管理模块）。"""

from __future__ import annotations

from datetime import datetime
from typing import Union
from uuid import UUID

from sqlalchemy import DateTime, ForeignKey, String, Uuid, func
from sqlalchemy.orm import Mapped, mapped_column

from app.models._types import json_type
from app.models.base import Base, UUIDPrimaryKeyMixin


class UserOperationLog(UUIDPrimaryKeyMixin, Base):
    """管理员对用户账号的写操作留痕（创建/禁用/启用/重置密码/改角色/改班级）。"""

    __tablename__ = "user_operation_logs"

    operator_id: Mapped[UUID] = mapped_column(
        Uuid(as_uuid=True),
        ForeignKey("users.id", ondelete="SET NULL"),
        nullable=True,
        index=True,
    )
    target_user_id: Mapped[UUID] = mapped_column(
        Uuid(as_uuid=True),
        ForeignKey("users.id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    )
    action: Mapped[str] = mapped_column(String(40), nullable=False, index=True)
    # create / update / disable / enable / reset_password / change_role / change_class
    detail: Mapped[dict] = mapped_column(json_type, nullable=False, default=dict)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        nullable=False,
        index=True,
        server_default=func.now(),
    )