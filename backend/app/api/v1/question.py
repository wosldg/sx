"""M1 智能出题与组卷 API（粗版骨架）。"""

from __future__ import annotations

from uuid import UUID

from fastapi import APIRouter, Query
from fastapi.responses import Response
from sqlalchemy import select

from app.api.dependencies import CurrentUser, SessionDependency
from app.models import PaperQuestion, Question
from app.schemas.question import (
    DedupRequest,
    DedupResponse,
    DifficultyPredictRequest,
    DifficultyPredictResponse,
    PaperGenerateRequest,
    PaperItemOut,
    PaperListResponse,
    PaperOut,
    QuestionGenerateRequest,
    QuestionListResponse,
    QuestionOut,
    QuestionReviewRequest,
)
from app.services import question_service

router = APIRouter(prefix="/question", tags=["question"])


@router.post("/generate", response_model=list[QuestionOut])
async def generate_questions(
    payload: QuestionGenerateRequest,
    session: SessionDependency,
    current_user: CurrentUser,
) -> list[QuestionOut]:
    """按知识点/难度/题型生成试题（粗版：模型失败时回退题库/模板）。"""
    rows = await question_service.generate_questions(
        session, payload.model_dump(), user_id=current_user.id
    )
    return [QuestionOut.model_validate(row) for row in rows]


@router.get("/list", response_model=QuestionListResponse)
async def list_questions(
    session: SessionDependency,
    current_user: CurrentUser,
    review_status: str | None = Query(default=None),
    point_code: str | None = Query(default=None),
    limit: int = Query(default=50, ge=1, le=200),
) -> QuestionListResponse:
    del current_user
    total, rows = await question_service.list_questions(
        session, review_status=review_status, point_code=point_code, limit=limit
    )
    return QuestionListResponse(total=total, items=[QuestionOut.model_validate(r) for r in rows])


@router.post("/{question_id}/review", response_model=QuestionOut)
async def review_question(
    question_id: UUID,
    payload: QuestionReviewRequest,
    session: SessionDependency,
    current_user: CurrentUser,
) -> QuestionOut:
    """人工终审：approve / reject（粗版；TODO 增加自动预审结果展示）。"""
    del current_user
    row = await question_service.review_question(
        session, question_id, payload.decision, payload.comment
    )
    return QuestionOut.model_validate(row)


@router.post("/dedup", response_model=DedupResponse)
async def dedup_questions(
    payload: DedupRequest,
    session: SessionDependency,
    current_user: CurrentUser,
) -> DedupResponse:
    del current_user
    result = await question_service.dedup_questions(session, payload.question_ids)
    return DedupResponse(**result)


@router.post("/difficulty-predict", response_model=DifficultyPredictResponse)
async def difficulty_predict(
    payload: DifficultyPredictRequest,
    current_user: CurrentUser,
) -> DifficultyPredictResponse:
    """难度预测（粗版启发式占位，TODO 接入 ml/ 难度预测模型）。"""
    del current_user
    result = question_service.predict_difficulty_heuristic(
        payload.stem, payload.options, payload.solution
    )
    return DifficultyPredictResponse(**result)


# ── 试卷（组卷 / 查询 / 发布 / 导出） ────────────────────────────


async def _paper_out(session, paper) -> PaperOut:
    rows = (
        await session.execute(
            select(PaperQuestion, Question)
            .join(Question, Question.id == PaperQuestion.question_id)
            .where(PaperQuestion.paper_id == paper.id)
            .order_by(PaperQuestion.order_index)
        )
    ).all()
    items = [
        PaperItemOut(
            question_id=pq.question_id,
            order_index=pq.order_index,
            score=pq.score,
            section=pq.section,
            stem=q.stem,
            question_type=q.question_type,
            difficulty=q.difficulty,
        )
        for pq, q in rows
    ]
    return PaperOut(
        id=paper.id,
        title=paper.title,
        scene=paper.scene,
        total_score=paper.total_score,
        status=paper.status,
        items=items,
    )


papers_router = APIRouter(prefix="/papers", tags=["papers"])


@papers_router.post("/generate", response_model=PaperOut)
async def generate_paper(
    payload: PaperGenerateRequest,
    session: SessionDependency,
    current_user: CurrentUser,
) -> PaperOut:
    paper = await question_service.generate_paper(session, payload.model_dump(), user_id=current_user.id)
    return await _paper_out(session, paper)


@papers_router.get("", response_model=PaperListResponse)
async def list_papers(
    session: SessionDependency,
    current_user: CurrentUser,
    limit: int = Query(default=20, ge=1, le=100),
) -> PaperListResponse:
    del current_user
    papers = await question_service.list_papers(session, limit=limit)
    items = [await _paper_out(session, p) for p in papers]
    return PaperListResponse(total=len(items), items=items)


@papers_router.get("/{paper_id}", response_model=PaperOut)
async def get_paper(
    paper_id: UUID,
    session: SessionDependency,
    current_user: CurrentUser,
) -> PaperOut:
    del current_user
    paper = await question_service.get_paper(session, paper_id)
    return await _paper_out(session, paper)


@papers_router.post("/{paper_id}/publish", response_model=PaperOut)
async def publish_paper(
    paper_id: UUID,
    session: SessionDependency,
    current_user: CurrentUser,
) -> PaperOut:
    del current_user
    paper = await question_service.publish_paper(session, paper_id)
    return await _paper_out(session, paper)


@papers_router.get("/{paper_id}/export")
async def export_paper(
    paper_id: UUID,
    session: SessionDependency,
    current_user: CurrentUser,
) -> Response:
    """导出试卷（粗版导出 Markdown；TODO 接入 python-docx 导出 Word/PDF）。"""
    del current_user
    filename, content = await question_service.export_paper_text(session, paper_id)
    return Response(
        content=content,
        media_type="text/markdown; charset=utf-8",
        headers={"Content-Disposition": f'attachment; filename="{filename}"'},
    )
