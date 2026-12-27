"""M6 班级与成员管理服务（粗版）。"""

from __future__ import annotations

from uuid import UUID

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.errors import ConflictError, NotFoundError
from app.models import ClassMember, SchoolClass, User
from app.repositories import UserRepository


async def create_class(
    session: AsyncSession, *, name: str, description: str | None, teacher_id: UUID
) -> SchoolClass:
    school_class = SchoolClass(name=name, description=description, teacher_id=teacher_id)
    session.add(school_class)
    await session.commit()
    await session.refresh(school_class)
    return school_class


async def list_classes(session: AsyncSession, user: User) -> list[SchoolClass]:
    if user.role == "admin":
        return list((await session.scalars(select(SchoolClass).order_by(SchoolClass.created_at.desc()))).all())
    if user.role == "teacher":
        return list(
            (
                await session.scalars(
                    select(SchoolClass)
                    .where(SchoolClass.teacher_id == user.id)
                    .order_by(SchoolClass.created_at.desc())
                )
            ).all()
        )
    class_ids = list(
        (
            await session.scalars(
                select(ClassMember.class_id).where(ClassMember.student_id == user.id)
            )
        ).all()
    )
    if not class_ids:
        return []
    return list((await session.scalars(select(SchoolClass).where(SchoolClass.id.in_(class_ids)))).all())


async def ensure_class_access(session: AsyncSession, class_id: UUID, user: User) -> SchoolClass:
    school_class = await session.get(SchoolClass, class_id)
    if school_class is None:
        raise NotFoundError("class_not_found", "班级不存在")
    if user.role == "admin" or school_class.teacher_id == user.id:
        return school_class
    if user.role == "student":
        member = await session.scalar(
            select(ClassMember).where(
                ClassMember.class_id == class_id, ClassMember.student_id == user.id
            )
        )
        if member is not None:
            return school_class
    raise ConflictError("class_access_denied", "无权访问该班级数据")


async def add_member(
    session: AsyncSession,
    class_id: UUID,
    *,
    student_id: UUID | None = None,
    student_email: str | None = None,
) -> ClassMember:
    student: User | None = None
    if student_id:
        student = await session.get(User, student_id)
    elif student_email:
        student = await UserRepository(session).get_by_email(student_email.strip().lower())
    if student is None:
        raise NotFoundError("student_not_found", "学生账号不存在")
    if student.role not in ("student", "user"):
        raise ConflictError("not_student", "只能添加学生账号到班级")
    existing = await session.scalar(
        select(ClassMember).where(
            ClassMember.class_id == class_id, ClassMember.student_id == student.id
        )
    )
    if existing is not None:
        return existing
    member = ClassMember(class_id=class_id, student_id=student.id)
    session.add(member)
    await session.commit()
    await session.refresh(member)
    return member


async def list_members(session: AsyncSession, class_id: UUID) -> list[dict]:
    rows = (
        await session.execute(
            select(ClassMember, User)
            .join(User, User.id == ClassMember.student_id)
            .where(ClassMember.class_id == class_id)
        )
    ).all()
    return [
        {
            "id": member.id,
            "class_id": member.class_id,
            "student_id": member.student_id,
            "username": user.username,
            "email": user.email,
        }
        for member, user in rows
    ]
