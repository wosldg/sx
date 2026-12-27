"""M6 班级与成员 Schema（粗版）。"""

from __future__ import annotations

from typing import Optional
from uuid import UUID

from pydantic import BaseModel, ConfigDict, Field


class ClassCreate(BaseModel):
    name: str = Field(min_length=1, max_length=120)
    description: str | None = None


class ClassOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: UUID
    name: str
    description: str | None = None
    teacher_id: UUID


class MemberAdd(BaseModel):
    student_email: str | None = None
    student_id: UUID | None = None


class MemberOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: UUID
    class_id: UUID
    student_id: UUID
    username: Optional[str] = None
    email: Optional[str] = None
