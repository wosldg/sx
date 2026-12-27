"""M2 错误诊断 / 启发式辅导 / 错题本 API（粗版）。"""

from __future__ import annotations

from fastapi import APIRouter, Query

from app.api.dependencies import CurrentUser, SessionDependency
from app.schemas.correction import (
    DiagnoseRequest,
    DiagnoseResponse,
    ErrorItem,
    NotebookItemOut,
    NotebookListResponse,
    TutorChatRequest,
    TutorChatResponse,
)
from app.services import correction_service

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
    return NotebookListResponse(
        total=total, items=[NotebookItemOut.model_validate(row) for row in rows]
    )
