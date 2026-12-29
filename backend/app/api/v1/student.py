"""学生端 API：试卷查看 + 在线作答/提交 + 我的结果（M2 作业批改闭环）。"""

from __future__ import annotations

import uuid as uuid_lib
from pathlib import Path
from typing import Any
from uuid import UUID

from fastapi import APIRouter, BackgroundTasks, File, Query, UploadFile
from pydantic import BaseModel, Field

from sqlalchemy import select

from app.api.dependencies import CurrentUser, SessionDependency
from app.core.errors import ConflictError
from app.models import ExamPaper, PaperQuestion, Question
from app.schemas.question import (
    StudentPaperItemOut,
    StudentPaperListResponse,
    StudentPaperOut,
)
from app.services import grading_service, question_service

router = APIRouter(prefix="/student", tags=["student"])

UPLOAD_ROOT = Path(__file__).resolve().parents[3] / "storage" / "uploads"
ALLOWED_IMAGE_EXTS = {".png", ".jpg", ".jpeg", ".webp"}
MAX_IMAGE_SIZE = 10 * 1024 * 1024  # 10MB


class AnswerPayload(BaseModel):
    text: str | None = None
    images: list[str] = Field(default_factory=list, max_length=6)


class SubmitPayload(BaseModel):
    answers: dict[str, AnswerPayload] = Field(default_factory=dict)


async def _student_paper_out(session, paper: ExamPaper) -> StudentPaperOut:
    """学生视图：题干/选项/题型/分值，不含答案与解析。"""
    rows = (
        await session.execute(
            select(PaperQuestion, Question)
            .join(Question, Question.id == PaperQuestion.question_id)
            .where(PaperQuestion.paper_id == paper.id)
            .order_by(PaperQuestion.order_index)
        )
    ).all()
    items = [
        StudentPaperItemOut(
            question_id=q.id,
            order_index=pq.order_index,
            score=pq.score,
            section=pq.section,
            stem=q.stem,
            options=list(q.options or []),
            question_type=q.question_type,
            difficulty=q.difficulty,
            point_code=q.point_code,
        )
        for pq, q in rows
    ]
    return StudentPaperOut(
        id=paper.id,
        title=paper.title,
        scene=paper.scene,
        total_score=paper.total_score,
        status=paper.status,
        created_at=paper.created_at,
        deadline=paper.deadline,
        items=items,
    )


@router.get("/papers", response_model=StudentPaperListResponse)
async def list_papers(
    session: SessionDependency,
    current_user: CurrentUser,
    limit: int = Query(default=50, ge=1, le=100),
) -> StudentPaperListResponse:
    papers = await question_service.list_student_papers(session, current_user.id)
    papers = papers[:limit]
    items = [await _student_paper_out(session, p) for p in papers]
    return StudentPaperListResponse(total=len(items), items=items)


@router.get("/papers/{paper_id}", response_model=StudentPaperOut)
async def get_paper(
    paper_id: UUID,
    session: SessionDependency,
    current_user: CurrentUser,
) -> StudentPaperOut:
    paper = await question_service.get_student_paper(session, paper_id, current_user.id)
    return await _student_paper_out(session, paper)


@router.post("/uploads")
async def upload_image(
    current_user: CurrentUser,
    file: UploadFile = File(...),
) -> dict[str, str]:
    """上传手写答案图片，返回相对路径（提交时 JSON 引用）。"""
    data = await file.read()
    if len(data) > MAX_IMAGE_SIZE:
        raise ConflictError("image_too_large", "图片不能超过 10MB")
    suffix = Path(file.filename or "").suffix.lower() or ".png"
    if suffix not in ALLOWED_IMAGE_EXTS:
        raise ConflictError("image_type_not_allowed", "仅支持 png/jpg/jpeg/webp 图片")
    rel = f"student/{uuid_lib.uuid4().hex}{suffix}"
    dest = UPLOAD_ROOT / rel
    dest.parent.mkdir(parents=True, exist_ok=True)
    dest.write_bytes(data)
    return {"path": rel, "url": f"/uploads/{rel}"}


@router.post("/papers/{paper_id}/submit")
async def submit_paper(
    paper_id: UUID,
    payload: SubmitPayload,
    background: BackgroundTasks,
    session: SessionDependency,
    current_user: CurrentUser,
) -> dict[str, Any]:
    """提交/重交答案（截止前覆盖原答案并重新批改）。"""
    sub = await grading_service.submit_paper(
        session,
        paper_id=paper_id,
        student=current_user,
        answers={k: v.model_dump() for k, v in payload.answers.items()},
    )
    background.add_task(grading_service.grade_submission_task, str(sub.id))
    return {"submission_id": str(sub.id), "status": sub.status}


@router.get("/papers/{paper_id}/my-result")
async def my_result(
    paper_id: UUID,
    session: SessionDependency,
    current_user: CurrentUser,
) -> dict[str, Any]:
    """本卷我的结果（发布后可见；未发布返回状态）。"""
    return await grading_service.get_my_result(session, current_user, paper_id)


@router.get("/results")
async def my_results(
    session: SessionDependency,
    current_user: CurrentUser,
) -> list[dict[str, Any]]:
    """我的成绩列表（卷名/总分/状态/提交时间）。"""
    return await grading_service.list_my_results(session, current_user)