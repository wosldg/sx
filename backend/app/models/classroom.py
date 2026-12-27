"""班级与成员模型（M6 角色/班级权限）。"""

from __future__ import annotations

from typing import TYPE_CHECKING, Optional, Union
from uuid import UUID

from sqlalchemy import ForeignKey, String, Text, UniqueConstraint

from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.models.base import Base, TimestampMixin, UUIDPrimaryKeyMixin

if TYPE_CHECKING:
    from app.models.user import User


class SchoolClass(UUIDPrimaryKeyMixin, TimestampMixin, Base):
    __tablename__ = "school_classes"

    name: Mapped[str] = mapped_column(String(120), nullable=False)
    description: Mapped[Union[str, None]] = mapped_column(Text(), nullable=True)
    teacher_id: Mapped[UUID] = mapped_column(
        ForeignKey("users.id", ondelete="CASCADE"), nullable=False, index=True
    )

    members: Mapped[list[ClassMember]] = relationship(
        back_populates="school_class", cascade="all, delete-orphan"
    )


class ClassMember(UUIDPrimaryKeyMixin, TimestampMixin, Base):
    __tablename__ = "class_members"
    __table_args__ = (
        UniqueConstraint("class_id", "student_id", name="uq_class_members_class_student"),
    )

    class_id: Mapped[UUID] = mapped_column(
        ForeignKey("school_classes.id", ondelete="CASCADE"), nullable=False, index=True
    )
    student_id: Mapped[UUID] = mapped_column(
        ForeignKey("users.id", ondelete="CASCADE"), nullable=False, index=True
    )

    school_class: Mapped[SchoolClass] = relationship(back_populates="members")
    student: Mapped[Optional["User"]] = relationship()
