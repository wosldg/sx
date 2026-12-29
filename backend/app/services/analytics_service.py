"""M4 班级学情分析服务（粗版：基于诊断/错题本数据聚合）。"""

from __future__ import annotations

from collections import Counter
from typing import Any
from uuid import UUID

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.errors import NotFoundError
from app.models import ClassAnalyticsReport, ErrorNotebook, HandwrittenSubmission


async def generate_report(
    session: AsyncSession, payload: dict[str, Any], user_id: UUID | None = None
) -> ClassAnalyticsReport:
    class_id = payload.get("class_id")
    paper_id = payload.get("paper_id")
    if class_id is not None:
        class_id = UUID(str(class_id))
        if user_id is not None:
            from app.models import User
            from app.services.classroom_service import ensure_class_access

            actor = await session.get(User, UUID(str(user_id)))
            if actor is not None:
                await ensure_class_access(session, class_id, actor)

    if class_id is not None and paper_id is not None:
        # M4 升级：按作业维度聚合逐题批改数据（submission_question_grades）
        from app.models import ExamPaper, PaperAssignment
        from app.services import grading_service

        paper = await session.get(ExamPaper, UUID(str(paper_id)))
        if paper is None:
            raise NotFoundError("paper_not_found", "试卷不存在")
        assigned = await session.scalar(
            select(PaperAssignment).where(
                PaperAssignment.paper_id == paper.id,
                PaperAssignment.class_id == class_id,
            )
        )
        if assigned is None:
            from app.core.errors import ConflictError

            raise ConflictError("paper_not_assigned", "该试卷未发放到此班级")
        payload_out = await grading_service.aggregate_paper(session, paper, [class_id])
        payload_out["class_id"] = str(class_id)
        report = ClassAnalyticsReport(
            class_id=class_id,
            title=payload.get("title", "作业学情分析报告"),
            payload=payload_out,
            created_by=user_id,
        )
        session.add(report)
        await session.commit()
        await session.refresh(report)
        return report

    sub_stmt = select(HandwrittenSubmission)
    if class_id:
        sub_stmt = sub_stmt.where(HandwrittenSubmission.class_id == class_id)
    submissions = list((await session.scalars(sub_stmt.limit(1000))).all())

    diagnosed = [s for s in submissions if s.status == "diagnosed" or s.diagnosis]
    error_types: Counter[str] = Counter()
    point_counter: Counter[str] = Counter()
    for sub in diagnosed:
        for err in (sub.diagnosis or {}).get("errors", []) or []:
            etype = err.get("error_type") or "未分类"
            error_types[etype] += 1
            if sub.point_code:
                point_counter[sub.point_code] += 1

    nb_stmt = select(ErrorNotebook)
    if class_id:
        member_ids = {
            s.user_id for s in submissions if s.user_id is not None
        }
        if member_ids:
            nb_stmt = nb_stmt.where(ErrorNotebook.user_id.in_(member_ids))
    notebooks = list((await session.scalars(nb_stmt.limit(1000))).all())

    weak_points = [
        {"point_code": code, "error_count": count}
        for code, count in point_counter.most_common(10)
        if count > 0
    ]
    payload_out = {
        "total_submissions": len(submissions),
        "diagnosed_submissions": len(diagnosed),
        "notebook_count": len(notebooks),
        "error_type_distribution": dict(error_types.most_common()),
        "weak_points": weak_points,
        "score_stats": {"note": "粗版占位：待接入按知识点/题型/难度的得分率统计"},
    }
    report = ClassAnalyticsReport(
        class_id=class_id,
        title=payload.get("title", "班级学情分析报告"),
        payload=payload_out,
        created_by=user_id,
    )
    session.add(report)
    await session.commit()
    await session.refresh(report)
    return report


async def list_reports(
    session: AsyncSession, class_id: UUID | None = None, limit: int = 20
) -> list[ClassAnalyticsReport]:
    stmt = select(ClassAnalyticsReport).order_by(ClassAnalyticsReport.created_at.desc()).limit(limit)
    if class_id:
        stmt = stmt.where(ClassAnalyticsReport.class_id == class_id)
    return list((await session.scalars(stmt)).all())


async def get_report(session: AsyncSession, report_id: UUID) -> ClassAnalyticsReport:
    report = await session.get(ClassAnalyticsReport, report_id)
    if report is None:
        raise NotFoundError("report_not_found", "学情报告不存在")
    return report
