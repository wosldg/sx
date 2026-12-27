"""M4 班级学情分析 API（粗版）。"""

from __future__ import annotations

from uuid import UUID

from fastapi import APIRouter, Query

from app.api.dependencies import CurrentUser, SessionDependency
from app.schemas.analytics import (
    AnalyticsReportListResponse,
    AnalyticsReportOut,
    AnalyticsReportRequest,
)
from app.services import analytics_service

router = APIRouter(prefix="/analytics", tags=["analytics"])


@router.post("/class/report", response_model=AnalyticsReportOut)
async def generate_class_report(
    payload: AnalyticsReportRequest,
    session: SessionDependency,
    current_user: CurrentUser,
) -> AnalyticsReportOut:
    report = await analytics_service.generate_report(
        session, payload.model_dump(), user_id=current_user.id
    )
    return AnalyticsReportOut.model_validate(report)


@router.get("/class/report", response_model=AnalyticsReportListResponse)
async def list_class_reports(
    session: SessionDependency,
    current_user: CurrentUser,
    class_id: UUID | None = Query(default=None),
    limit: int = Query(default=20, ge=1, le=100),
) -> AnalyticsReportListResponse:
    del current_user
    rows = await analytics_service.list_reports(session, class_id=class_id, limit=limit)
    return AnalyticsReportListResponse(
        total=len(rows), items=[AnalyticsReportOut.model_validate(r) for r in rows]
    )


@router.get("/class/report/{report_id}", response_model=AnalyticsReportOut)
async def get_class_report(
    report_id: UUID,
    session: SessionDependency,
    current_user: CurrentUser,
) -> AnalyticsReportOut:
    del current_user
    report = await analytics_service.get_report(session, report_id)
    return AnalyticsReportOut.model_validate(report)
