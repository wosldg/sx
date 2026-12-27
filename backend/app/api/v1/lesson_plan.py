"""M3 多课型教案生成 API（粗版）。"""

from __future__ import annotations

from uuid import UUID

from fastapi import APIRouter, Query

from app.api.dependencies import CurrentUser, SessionDependency
from app.schemas.lesson_plan import (
    LessonPlanGenerateRequest,
    LessonPlanListResponse,
    LessonPlanOut,
)
from app.services import lesson_plan_service

router = APIRouter(prefix="/lesson-plans", tags=["lesson-plans"])


@router.post("/generate", response_model=LessonPlanOut)
async def generate_lesson_plan(
    payload: LessonPlanGenerateRequest,
    session: SessionDependency,
    current_user: CurrentUser,
) -> LessonPlanOut:
    record = await lesson_plan_service.generate(
        session, payload.model_dump(), user_id=current_user.id
    )
    return LessonPlanOut.model_validate(record)


@router.get("", response_model=LessonPlanListResponse)
async def list_lesson_plans(
    session: SessionDependency,
    current_user: CurrentUser,
    limit: int = Query(default=20, ge=1, le=100),
) -> LessonPlanListResponse:
    del current_user
    rows = await lesson_plan_service.list_plans(session, limit=limit)
    return LessonPlanListResponse(
        total=len(rows), items=[LessonPlanOut.model_validate(r) for r in rows]
    )


@router.get("/{plan_id}", response_model=LessonPlanOut)
async def get_lesson_plan(
    plan_id: UUID,
    session: SessionDependency,
    current_user: CurrentUser,
) -> LessonPlanOut:
    del current_user
    record = await lesson_plan_service.get_plan(session, plan_id)
    return LessonPlanOut.model_validate(record)
