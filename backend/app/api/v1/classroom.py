"""M6 班级与成员 API（粗版）。"""

from __future__ import annotations

from uuid import UUID

from fastapi import APIRouter

from app.api.dependencies import CurrentUser, SessionDependency
from app.core.errors import ConflictError
from app.schemas.classroom import ClassCreate, ClassOut, MemberAdd, MemberOut
from app.services import classroom_service

router = APIRouter(prefix="/classes", tags=["classes"])


@router.post("", response_model=ClassOut)
async def create_class(
    payload: ClassCreate,
    session: SessionDependency,
    current_user: CurrentUser,
) -> ClassOut:
    if current_user.role not in ("teacher", "admin"):
        raise ConflictError("teacher_required", "只有教师可以创建班级")
    school_class = await classroom_service.create_class(
        session,
        name=payload.name,
        description=payload.description,
        teacher_id=current_user.id,
    )
    return ClassOut.model_validate(school_class)


@router.get("", response_model=list[ClassOut])
async def list_classes(
    session: SessionDependency,
    current_user: CurrentUser,
) -> list[ClassOut]:
    rows = await classroom_service.list_classes(session, current_user)
    return [ClassOut.model_validate(row) for row in rows]


@router.post("/{class_id}/members", response_model=MemberOut)
async def add_member(
    class_id: UUID,
    payload: MemberAdd,
    session: SessionDependency,
    current_user: CurrentUser,
) -> MemberOut:
    await classroom_service.ensure_class_access(session, class_id, current_user)
    member = await classroom_service.add_member(
        session,
        class_id,
        student_id=payload.student_id,
        student_email=payload.student_email,
    )
    return MemberOut.model_validate(member)


@router.get("/{class_id}/members", response_model=list[MemberOut])
async def list_members(
    class_id: UUID,
    session: SessionDependency,
    current_user: CurrentUser,
) -> list[MemberOut]:
    await classroom_service.ensure_class_access(session, class_id, current_user)
    rows = await classroom_service.list_members(session, class_id)
    return [MemberOut(**row) for row in rows]
