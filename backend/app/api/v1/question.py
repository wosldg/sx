"""M1 智能出题与组卷 API。"""

from __future__ import annotations

from uuid import UUID

from fastapi import APIRouter, Query, Response
from sqlalchemy import select

from app.api.dependencies import CurrentUser, SessionDependency, TeacherUser
from app.core.errors import NotFoundError
from app.models import PaperQuestion, Question
from app.schemas.question import (
    DedupRequest,
    DedupResponse,
    DifficultyPredictRequest,
    DifficultyPredictResponse,
    KnowledgePointListResponse,
    KnowledgePointStockItem,
    PaperAssignmentOut,
    PaperGenerateRequest,
    PaperItemOut,
    PaperListResponse,
    PaperOut,
    PaperLlmReviewOut,
    PaperPublishRequest,
    PaperQuickGenerateRequest,
    PaperSpotCheckOut,
    PaperSpotCheckRequest,
    PaperSpotCheckSampleOut,
    PaperTaskOut,
    PaperUpdateRequest,
    QuestionGenerateRequest,
    QuestionListResponse,
    QuestionOut,
    QuestionReviewRequest,
    TextbookTreeResponse,
)
from app.services import paper_task_service, question_service

router = APIRouter(prefix="/question", tags=["question"])


@router.post("/generate", response_model=list[QuestionOut])
async def generate_questions(
    payload: QuestionGenerateRequest,
    session: SessionDependency,
    current_user: CurrentUser,
) -> list[QuestionOut]:
    """按知识点/难度/题型生成试题（模型失败时回退题库/模板）。"""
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


@router.get("/points", response_model=KnowledgePointListResponse)
async def list_knowledge_points(
    session: SessionDependency,
    current_user: CurrentUser,
    q: str | None = Query(default=None),
    theme: str | None = Query(default=None),
    edition: str | None = Query(default=None),
    book: str | None = Query(default=None),
    chapter: str | None = Query(default=None),
    limit: int = Query(default=500, ge=1, le=1000),
) -> KnowledgePointListResponse:
    """知识点列表（可按关键词/主题/教材章节筛选），带各难度×题型可用库存。"""
    del current_user
    items = await question_service.list_knowledge_points(
        session,
        q=q,
        theme=theme,
        edition=edition,
        book=book,
        chapter=chapter,
        limit=limit,
    )
    return KnowledgePointListResponse(
        total=len(items),
        items=[KnowledgePointStockItem(**item) for item in items],
    )


@router.post("/{question_id}/review", response_model=QuestionOut)
async def review_question(
    question_id: UUID,
    payload: QuestionReviewRequest,
    session: SessionDependency,
    current_user: CurrentUser,
) -> QuestionOut:
    """人工终审：approve / reject。"""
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
    """难度预测（优先加载 ml/ 基线模型，失败回退启发式）。"""
    del current_user
    result = question_service.predict_difficulty_heuristic(
        payload.stem, payload.options, payload.solution
    )
    return DifficultyPredictResponse(**result)


# ── 试卷（组卷 / 查询 / 编辑 / 发布 / 导出） ────────────────────────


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
            point_code=q.point_code,
            answer=q.answer,
            solution=q.solution,
            source=q.source,
            review_status=q.review_status,
            question_category=q.question_category,
            llm_review_status=q.llm_review_status,
            llm_review_comment=q.llm_review_comment,
        )
        for pq, q in rows
    ]
    assignments = await question_service.list_paper_assignments(session, paper.id)
    return PaperOut(
        id=paper.id,
        title=paper.title,
        scene=paper.scene,
        total_score=paper.total_score,
        status=paper.status,
        structure=paper.structure or {},
        created_at=getattr(paper, "created_at", None),
        deadline=getattr(paper, "deadline", None),
        assigned_classes=[PaperAssignmentOut(**row) for row in assignments],
        items=items,
    )


papers_router = APIRouter(prefix="/papers", tags=["papers"])


@papers_router.post("/generate", response_model=PaperOut)
async def generate_paper(
    payload: PaperGenerateRequest,
    session: SessionDependency,
    current_user: TeacherUser,
) -> PaperOut:
    paper = await question_service.generate_paper(session, payload.model_dump(), user_id=current_user.id)
    return await _paper_out(session, paper)


@papers_router.get("", response_model=PaperListResponse)
async def list_papers(
    session: SessionDependency,
    current_user: TeacherUser,
    limit: int = Query(default=20, ge=1, le=100),
) -> PaperListResponse:
    del current_user
    papers = await question_service.list_papers(session, limit=limit)
    items = [await _paper_out(session, p) for p in papers]
    return PaperListResponse(total=len(items), items=items)


@papers_router.get("/textbook-tree", response_model=TextbookTreeResponse)
async def textbook_tree(
    session: SessionDependency,
    current_user: TeacherUser,
    edition: str | None = Query(default=None),
) -> TextbookTreeResponse:
    """教材三级树：版本 → 册 → 章 → 节 → 考点（章为默认选择单位）。"""
    del current_user
    data = await question_service.get_textbook_tree(session, edition=edition)
    return TextbookTreeResponse(**data)


@papers_router.post("/quick-generate", response_model=PaperTaskOut)
async def quick_generate_paper(
    payload: PaperQuickGenerateRequest,
    session: SessionDependency,
    current_user: TeacherUser,
) -> PaperTaskOut:
    """简化组卷：提交异步任务（AI 优先、题库兜底），返回 task_id 供轮询进度。"""
    blueprint = question_service.build_blueprint_from_quick(payload.model_dump())
    source_mode = payload.source_mode if payload.source_mode in ("new", "hybrid", "fast") else "hybrid"
    scene_ratio = question_service.SCENE_RATIO.get(
        payload.scene, question_service.SCENE_RATIO["单元检测"]
    )
    scene_type_mix = question_service.SCENE_TYPE_MIX.get(
        payload.scene, question_service.SCENE_TYPE_MIX["单元检测"]
    )
    task_payload = {
        "title": payload.title,
        "scene": payload.scene,
        "mode": "blueprint",
        "source_mode": source_mode,
        "blueprint": blueprint,
        # 结构校验目标：教师设置优先，否则用场景模板比例
        "point_codes": payload.point_codes,
        "difficulty_ratio": payload.difficulty_ratio or scene_ratio,
        "type_mix": payload.type_mix or scene_type_mix,
        "question_count": payload.question_count,
    }
    task = paper_task_service.submit_generation(task_payload, current_user.id, session=session)
    return PaperTaskOut(**task)


@papers_router.get("/tasks/{task_id}", response_model=PaperTaskOut)
async def get_paper_task(
    task_id: str,
    current_user: TeacherUser,
) -> PaperTaskOut:
    del current_user
    task = paper_task_service.get_task(task_id)
    if task is None:
        raise NotFoundError("task_not_found", "组卷任务不存在或已过期")
    return PaperTaskOut(**task)


@papers_router.get("/{paper_id}", response_model=PaperOut)
async def get_paper(
    paper_id: UUID,
    session: SessionDependency,
    current_user: TeacherUser,
) -> PaperOut:
    del current_user
    paper = await question_service.get_paper(session, paper_id)
    return await _paper_out(session, paper)


@papers_router.patch("/{paper_id}", response_model=PaperOut)
async def update_paper(
    paper_id: UUID,
    payload: PaperUpdateRequest,
    session: SessionDependency,
    current_user: TeacherUser,
) -> PaperOut:
    """重命名 / 修改场景。"""
    del current_user
    paper = await question_service.update_paper(
        session, paper_id, title=payload.title, scene=payload.scene
    )
    return await _paper_out(session, paper)


@papers_router.delete("/{paper_id}", status_code=204)
async def delete_paper(
    paper_id: UUID,
    session: SessionDependency,
    current_user: TeacherUser,
) -> Response:
    del current_user
    await question_service.delete_paper(session, paper_id)
    return Response(status_code=204)


@papers_router.delete("/{paper_id}/items/{question_id}", response_model=PaperOut)
async def remove_paper_item(
    paper_id: UUID,
    question_id: UUID,
    session: SessionDependency,
    current_user: TeacherUser,
) -> PaperOut:
    """从试卷中移除一道题（弃用待审核 AI 题）。"""
    del current_user
    paper = await question_service.remove_paper_item(session, paper_id, question_id)
    return await _paper_out(session, paper)


@papers_router.post("/{paper_id}/publish", response_model=PaperOut)
async def publish_paper(
    paper_id: UUID,
    session: SessionDependency,
    current_user: TeacherUser,
    payload: PaperPublishRequest | None = None,
) -> PaperOut:
    """发布试卷；可指定接收班级（class_ids）与作答截止时间（deadline，None=不限时间）。"""
    class_ids = payload.class_ids if payload is not None else None
    deadline = payload.deadline if payload is not None else None
    sampling_ratio = payload.sampling_ratio if payload is not None else None
    paper = await question_service.publish_paper(
        session,
        paper_id,
        class_ids=class_ids,
        user_id=current_user.id,
        deadline=deadline,
        sampling_ratio=sampling_ratio,
    )
    return await _paper_out(session, paper)


@papers_router.post("/{paper_id}/llm-review", response_model=PaperLlmReviewOut)
async def llm_review_paper(
    paper_id: UUID,
    session: SessionDependency,
    current_user: TeacherUser,
) -> PaperLlmReviewOut:
    """大模型一审：审核该卷 AI 题，ok 自动通过，存疑题标记待人工抽检。"""
    del current_user
    return PaperLlmReviewOut(**await question_service.llm_review_paper(session, paper_id))


@papers_router.get("/{paper_id}/spot-check-sample", response_model=PaperSpotCheckSampleOut)
async def spot_check_sample(
    paper_id: UUID,
    session: SessionDependency,
    current_user: TeacherUser,
    n: int = Query(default=3, ge=1, le=10),
) -> PaperSpotCheckSampleOut:
    """人工抽检：抽取少量题目（优先大模型标记题）供教师核验。"""
    del current_user
    await question_service.get_paper(session, paper_id)
    sample = await question_service.spot_check_sample(session, paper_id, n)
    pending_count = sum(
        1
        for q in await question_service._paper_ai_questions(session, paper_id)
        if q.review_status == "pending"
    )
    items = [
        PaperItemOut(
            question_id=q.id,
            order_index=0,
            score=0.0,
            stem=q.stem,
            question_type=q.question_type,
            difficulty=q.difficulty,
            point_code=q.point_code,
            answer=q.answer,
            solution=q.solution,
            source=q.source,
            review_status=q.review_status,
            llm_review_status=q.llm_review_status,
            llm_review_comment=q.llm_review_comment,
        )
        for q in sample
    ]
    return PaperSpotCheckSampleOut(items=items, pending_count=pending_count)


@papers_router.post("/{paper_id}/spot-check", response_model=PaperSpotCheckOut)
async def apply_spot_check(
    paper_id: UUID,
    payload: PaperSpotCheckRequest,
    session: SessionDependency,
    current_user: TeacherUser,
) -> PaperSpotCheckOut:
    """抽检结论：通过则批量放行剩余待审核 AI 题，不通过则保持逐题人工审。"""
    del current_user
    return PaperSpotCheckOut(
        **(
            await question_service.apply_spot_check(
                session, paper_id, payload.passed, payload.comment
            )
        )
    )


@papers_router.post("/{paper_id}/structure-check", response_model=PaperOut)
async def check_paper_structure(
    paper_id: UUID,
    session: SessionDependency,
    current_user: TeacherUser,
    repair: bool = Query(default=True),
) -> PaperOut:
    """重新校验试卷结构（知识点覆盖率/难度占比/题型题量），repair=true 时自动补题换题。"""
    del current_user
    paper = await question_service.recheck_paper_structure(session, paper_id, repair=repair)
    return await _paper_out(session, paper)


@papers_router.get("/{paper_id}/export/docx")
async def export_paper_docx(
    paper_id: UUID,
    session: SessionDependency,
    current_user: TeacherUser,
) -> Response:
    """导出试卷为 Word（.docx）：试题 + 参考答案与解析。"""
    del current_user
    filename, content = await question_service.export_paper_docx(session, paper_id)
    return Response(
        content=content,
        media_type="application/vnd.openxmlformats-officedocument.wordprocessingml.document",
        headers={"Content-Disposition": f'attachment; filename="{filename}"'},
    )


@papers_router.get("/{paper_id}/export")
async def export_paper(
    paper_id: UUID,
    session: SessionDependency,
    current_user: TeacherUser,
) -> Response:
    """导出试卷（当前为 Markdown；TODO 接入 python-docx 导出 Word/PDF）。"""
    del current_user
    filename, content = await question_service.export_paper_text(session, paper_id)
    return Response(
        content=content,
        media_type="text/markdown; charset=utf-8",
        headers={"Content-Disposition": f'attachment; filename="{filename}"'},
    )
