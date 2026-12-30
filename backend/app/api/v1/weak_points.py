"""薄弱考点定位 API（FR-12，班级数据隔离：仅班主任/管理员可查本班）。"""

from __future__ import annotations

from uuid import UUID

from fastapi import APIRouter, Query

from app.api.dependencies import CurrentUser, SessionDependency
from app.schemas.weak_points import WeakPointsResponse
from app.services import weak_point_service

router = APIRouter(prefix="/analytics", tags=["weak-points"])


@router.get("/class/{class_id}/weak-points", response_model=WeakPointsResponse)
async def get_class_weak_points(
    class_id: UUID,
    session: SessionDependency,
    current_user: CurrentUser,
    top_n: int = Query(default=10, ge=1, le=50),
) -> WeakPointsResponse:
    data = await weak_point_service.get_weak_points(session, class_id, current_user, top_n=top_n)
    return WeakPointsResponse(**data)