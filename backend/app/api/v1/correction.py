"""M2 错误诊断 / 启发式辅导 / 错题本 API（粗版）。"""

from __future__ import annotations

from datetime import datetime
from urllib.parse import quote

from fastapi import APIRouter, Query, Response

from app.api.dependencies import CurrentUser, SessionDependency
from app.schemas.correction import (
    DiagnoseRequest,
    DiagnoseResponse,
    ErrorItem,
    NotebookCheckRequest,
    NotebookCheckResponse,
    NotebookItemOut,
    NotebookListResponse,
    TutorChatRequest,
    TutorChatResponse,
)
from app.services import correction_service
from app.services.notebook_export import build_notebook_docx, build_notebook_pdf

router = APIRouter(prefix="/correction", tags=["correction"])


@router.post("/diagnose", response_model=DiagnoseResponse)
async def diagnose(
    payload: DiagnoseRequest,
    session: SessionDependency,
    current_user: CurrentUser,
) -> DiagnoseResponse:
    result = await correction_service.diagnose(
        session, payload.model_dump(), user_id=current_user.id
    )
    return DiagnoseResponse(
        submission_id=result["submission_id"],
        error_count=result["error_count"],
        errors=[ErrorItem(**e) for e in result["errors"]],
        weak_points=result["weak_points"],
        summary=result["summary"],
        notebook_id=result["notebook_id"],
    )


@router.post("/tutor/chat", response_model=TutorChatResponse)
async def tutor_chat(
    payload: TutorChatRequest,
    session: SessionDependency,
    current_user: CurrentUser,
) -> TutorChatResponse:
    result = await correction_service.tutor_chat(
        session, payload.model_dump(), user_id=current_user.id
    )
    return TutorChatResponse(session_id=result["session_id"], answer=result["answer"])


notebook_router = APIRouter(prefix="/notebook", tags=["notebook"])


@notebook_router.get("", response_model=NotebookListResponse)
async def list_notebook(
    session: SessionDependency,
    current_user: CurrentUser,
    point_code: str | None = Query(default=None),
    error_type: str | None = Query(default=None),
    limit: int = Query(default=50, ge=1, le=200),
) -> NotebookListResponse:
    total, rows = await correction_service.list_notebook(
        session,
        current_user.id,
        point_code=point_code,
        error_type=error_type,
        limit=limit,
    )
    meta = await correction_service.resolve_notebook_question_meta(session, rows)
    answers = await correction_service.resolve_notebook_student_answers(session, current_user.id, rows)
    items: list[NotebookItemOut] = []
    for row in rows:
        question_type, options = meta.get(row.id, (None, []))
        item = NotebookItemOut.model_validate(row)
        items.append(
            item.model_copy(
                update={
                    "question_type": question_type,
                    "options": options,
                    "student_answer": answers.get(row.id),
                }
            )
        )
    return NotebookListResponse(total=total, items=items)


@notebook_router.get("/export")
async def export_notebook(
    session: SessionDependency,
    current_user: CurrentUser,
    format: str = Query(default="pdf", pattern="^(pdf|docx)$"),
    point_code: str | None = Query(default=None),
    error_type: str | None = Query(default=None),
    status: str = Query(default="all", pattern="^(all|pending|mastered)$"),
) -> Response:
    """导出错题本为 PDF 或 Word（遵循当前考点/错误类型/掌握状态筛选）。"""
    items = await correction_service.collect_notebook_export_items(
        session,
        current_user.id,
        point_code=point_code,
        error_type=error_type,
        status=status,
    )
    stamp = datetime.now().strftime("%Y%m%d_%H%M")
    if format == "docx":
        content = build_notebook_docx(items)
        media_type = "application/vnd.openxmlformats-officedocument.wordprocessingml.document"
        filename = f"错题本_{stamp}.docx"
    else:
        content = build_notebook_pdf(items)
        media_type = "application/pdf"
        filename = f"错题本_{stamp}.pdf"
    fallback = f"notebook_{stamp}.{format}"
    headers = {
        "Content-Disposition": (
            f'attachment; filename="{fallback}"; filename*=UTF-8\'\'{quote(filename)}'
        )
    }
    return Response(content=content, media_type=media_type, headers=headers)


@notebook_router.post("/practice/check", response_model=NotebookCheckResponse)
async def check_notebook_practice(
    payload: NotebookCheckRequest,
    session: SessionDependency,
    current_user: CurrentUser,
) -> NotebookCheckResponse:
    """错题本「去做错题」：核对答案，正确则标记为已掌握。"""
    result = await correction_service.check_notebook_answer(
        session,
        current_user.id,
        source=payload.source,
        item_id=payload.item_id,
        answer_text=payload.answer_text,
    )
    return NotebookCheckResponse(**result)
