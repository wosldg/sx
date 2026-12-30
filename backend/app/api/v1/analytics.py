"""M4 班级学情分析 API（粗版）。"""

from __future__ import annotations

from urllib.parse import quote
from uuid import UUID

from fastapi import APIRouter, Query
from fastapi.responses import Response

from app.api.dependencies import CurrentUser, SessionDependency
from app.core.errors import ConflictError
from app.schemas.analytics import (
    AnalyticsReportListResponse,
    AnalyticsReportOut,
    AnalyticsReportRequest,
)
from app.services import analytics_service, classroom_service, grade_report_service

router = APIRouter(prefix="/analytics", tags=["analytics"])

XLSX_MEDIA_TYPE = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"


def _attachment_header(filename: str) -> str:
    """兼容中文文件名的 Content-Disposition（ASCII 回退 + RFC 5987）。"""
    fallback = "grade_report.xlsx"
    return f"attachment; filename=\"{fallback}\"; filename*=UTF-8''{quote(filename)}"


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


@router.get("/grade-report.xlsx")
async def export_grade_report(
    session: SessionDependency,
    current_user: CurrentUser,
    class_id: UUID | None = Query(default=None, description="留空则使用演示班级名称"),
    student_count: int = Query(default=60, ge=10, le=100, description="报表学生人数"),
    seed: int = Query(default=20261229, ge=1, le=2147483647, description="模拟成绩随机种子"),
    use_member_names: bool = Query(default=True, description="优先使用班级成员姓名"),
) -> Response:
    """教师端「学情分析」模块：生成并下载多 Sheet 学生成绩分析 Excel 报表。"""
    if current_user.role not in ("teacher", "admin"):
        raise ConflictError("teacher_required", "只有教师或管理员可以导出学生成绩分析报表")

    class_name = "高一(1)班"
    member_names: list[str] = []
    if class_id is not None:
        school_class = await classroom_service.ensure_class_access(session, class_id, current_user)
        class_name = school_class.name
        if use_member_names:
            members = await classroom_service.list_members(session, class_id)
            member_names = [m["username"] or m["email"] or "" for m in members]

    content = grade_report_service.build_grade_report(
        class_name=class_name,
        student_count=student_count,
        seed=seed,
        member_names=member_names,
    )
    filename = f"{class_name}_学生成绩分析报表.xlsx"
    return Response(
        content=content,
        media_type=XLSX_MEDIA_TYPE,
        headers={"Content-Disposition": _attachment_header(filename)},
    )
