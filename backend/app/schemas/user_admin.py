"""用户与权限管理 Schema。"""

from __future__ import annotations

from datetime import datetime
from typing import Literal, Optional
from uuid import UUID

from pydantic import BaseModel, ConfigDict, EmailStr, Field


class UserAdminOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: UUID
    email: str
    username: str
    role: str
    disabled: bool
    last_login_at: Optional[datetime] = None
    last_active_at: Optional[datetime] = None
    created_at: datetime
    class_ids: list[UUID] = Field(default_factory=list)
    class_names: list[str] = Field(default_factory=list)
    initial_password: Optional[str] = None


class UserAdminListResponse(BaseModel):
    total: int
    page: int
    page_size: int
    items: list[UserAdminOut]


class UserCreateRequest(BaseModel):
    email: EmailStr
    username: str = Field(min_length=2, max_length=80)
    password: Optional[str] = Field(default=None, min_length=8, max_length=128)
    role: Literal["admin", "teacher", "student"] = "student"
    class_ids: list[UUID] = Field(default_factory=list)


class UserUpdateRequest(BaseModel):
    username: Optional[str] = Field(default=None, min_length=2, max_length=80)
    role: Optional[Literal["admin", "teacher", "student"]] = None
    class_ids: Optional[list[UUID]] = None


class UserResetPasswordRequest(BaseModel):
    # 留空时由服务端生成安全临时密码并返回给教师
    new_password: Optional[str] = Field(default=None, min_length=8, max_length=128)


class UserStatsOut(BaseModel):
    total_students: int
    active_students: int
    disabled_students: int
    class_count: int


class ClassOptionOut(BaseModel):
    id: UUID
    name: str


class UserBatchStatusRequest(BaseModel):
    user_ids: list[UUID] = Field(min_length=1, max_length=200)
    disabled: bool


class UserBatchStatusOut(BaseModel):
    affected: int
    skipped: int


class ImportedStudentOut(BaseModel):
    email: str
    username: str
    temporary_password: str
    class_names: list[str] = Field(default_factory=list)


class ImportRowErrorOut(BaseModel):
    row: int
    email: str = ""
    reason: str


class UserImportOut(BaseModel):
    created: int
    failed: int
    items: list[ImportedStudentOut] = Field(default_factory=list)
    errors: list[ImportRowErrorOut] = Field(default_factory=list)


class UserOperationLogOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: UUID
    operator_id: Optional[UUID] = None
    operator_username: Optional[str] = None
    target_user_id: UUID
    action: str
    detail: dict = Field(default_factory=dict)
    created_at: datetime


class UserOperationLogListResponse(BaseModel):
    total: int
    items: list[UserOperationLogOut]