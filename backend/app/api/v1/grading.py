"""M2 教师批改工作台 API（作业批改闭环）。

选班级 → 作业列表 → 学生提交 → 逐题审核/人工批改 → 发布 → 统计。
权限：复用 ensure_class_access，教师仅能访问自己负责的班级。
"""

from __future__ import annotations

from typing import Any
from uuid import UUID

from fastapi import APIRouter, BackgroundTasks, Query
from pydantic import BaseModel, Field

from app.api.dependencies import SessionDependency, TeacherUser
from app.core.errors import NotFoundError
from app.models import PaperSubmission
from app.services import grading_service
from app.services.classroom_service import ensure_class_access

router = APIRouter(prefix="/grading", tags=["grading"])


class ReviewItem(BaseModel):
    question_id: UUID
    # approve=确认 AI 分 / reject=驳回改分（需 teacher_score）；pending_manual 题直接给分
    action: str | None = None
    teacher_score: float | None = Field(default=None, ge=0)
    teacher_comment: str | None = None
    error_type: str | None = None


class ReviewPayload(BaseModel):
    items: list[ReviewItem] = Field(default_factory=list)


class SamplingRatioPayload(BaseModel):
    class_id: UUID
    # 0~1；None 表示使用全局默认（GRADING_SAMPLE_RATE，默认 0.2）
    sampling_ratio: float | None = Field(default=None, gt=0, le=1)


@router.get("/assignments")
async def list_assignments(
    session: SessionDependency,
    current_user: TeacherUser,
    class_id: UUID = Query(...),
) -> list[dict[str, Any]]:
    return await grading_service.list_assignments(session, current_user, class_id)


@router.get("/assignments/{paper_id}/submissions")
async def list_submissions(
    paper_id: UUID,
    session: SessionDependency,
    current_user: TeacherUser,
) -> list[dict[str, Any]]:
    return await grading_service.list_submissions(session, current_user, paper_id)


@router.get("/submissions/{submission_id}")
async def get_submission(
    submission_id: UUID,
    session: SessionDependency,
    current_user: TeacherUser,
) -> dict[str, Any]:
    return await grading_service.get_submission_detail(session, current_user, submission_id)


@router.post("/submissions/{submission_id}/review")
async def review_submission(
    submission_id: UUID,
    payload: ReviewPayload,
    session: SessionDependency,
    current_user: TeacherUser,
) -> dict[str, Any]:
    return await grading_service.review_submission(
        session, current_user, submission_id, [item.model_dump() for item in payload.items]
    )


@router.post("/submissions/{submission_id}/regrade")
async def regrade_submission(
    submission_id: UUID,
    background: BackgroundTasks,
    session: SessionDependency,
    current_user: TeacherUser,
) -> dict[str, str]:
    """手动重跑批改（批改失败/教师调整后）。"""
    sub = await session.get(PaperSubmission, submission_id)
    if sub is None:
        raise NotFoundError("submission_not_found", "提交记录不存在")
    await ensure_class_access(session, sub.class_id, current_user)
    sub.status = "submitted"
    await session.commit()
    background.add_task(grading_service.grade_submission_task, str(submission_id))
    return {"status": "submitted"}


@router.post("/assignments/{paper_id}/publish")
async def publish_assignment(
    paper_id: UUID,
    session: SessionDependency,
    current_user: TeacherUser,
) -> dict[str, Any]:
    return await grading_service.publish_assignment(session, current_user, paper_id)


@router.get("/assignments/{paper_id}/stats")
async def assignment_stats(
    paper_id: UUID,
    session: SessionDependency,
    current_user: TeacherUser,
) -> dict[str, Any]:
    return await grading_service.assignment_stats(session, current_user, paper_id)


@router.put("/assignments/{paper_id}/sampling-ratio")
async def set_sampling_ratio(
    paper_id: UUID,
    payload: SamplingRatioPayload,
    session: SessionDependency,
    current_user: TeacherUser,
) -> dict[str, Any]:
    """按作业配置抽样审核比例（0~1，None=全局默认）。"""
    return await grading_service.set_sampling_ratio(
        session, current_user, paper_id, payload.class_id, payload.sampling_ratio
    )


@router.get("/quality-report")
async def quality_report(
    session: SessionDependency,
    current_user: TeacherUser,
    class_id: UUID | None = Query(default=None),
    paper_id: UUID | None = Query(default=None),
) -> dict[str, Any]:
    """批改质量报告：AI 评分 vs 教师评分分差分析（S10）。"""
    return await grading_service.grading_quality_report(
        session, current_user, class_id=class_id, paper_id=paper_id
    )