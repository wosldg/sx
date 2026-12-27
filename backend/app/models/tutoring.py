"""启发式辅导会话模型（M2 智能辅导与批改）。"""

from __future__ import annotations

from typing import Optional, Union
from uuid import UUID

from sqlalchemy import ForeignKey, String, Text
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.models.base import Base, TimestampMixin, UUIDPrimaryKeyMixin


class TutoringSession(UUIDPrimaryKeyMixin, TimestampMixin, Base):
    __tablename__ = "tutoring_sessions"

    user_id: Mapped[Union[UUID, None]] = mapped_column(
        ForeignKey("users.id", ondelete="SET NULL"), nullable=True, index=True
    )
    submission_id: Mapped[Union[UUID, None]] = mapped_column(
        ForeignKey("handwritten_submissions.id", ondelete="SET NULL"), nullable=True
    )
    point_code: Mapped[Union[str, None]] = mapped_column(String(40), nullable=True)
    summary: Mapped[Union[str, None]] = mapped_column(Text(), nullable=True)

    messages: Mapped[list[TutoringMessage]] = relationship(
        back_populates="session", cascade="all, delete-orphan"
    )


class TutoringMessage(UUIDPrimaryKeyMixin, TimestampMixin, Base):
    __tablename__ = "tutoring_messages"

    session_id: Mapped[UUID] = mapped_column(
        ForeignKey("tutoring_sessions.id", ondelete="CASCADE"), nullable=False, index=True
    )
    role: Mapped[str] = mapped_column(String(20), nullable=False)  # user / assistant
    content: Mapped[str] = mapped_column(Text(), nullable=False)

    session: Mapped[TutoringSession] = relationship(back_populates="messages")
