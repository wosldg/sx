"""M5 数学知识库检索 API（粗版：关键词检索，TODO 接入 Milvus 语义检索）。"""

from __future__ import annotations

from fastapi import APIRouter, Query

from app.api.dependencies import CurrentUser, SessionDependency
from app.schemas.rag import KnowledgeListResponse, RagHit, RagRetrieveRequest, RagRetrieveResponse
from app.services import rag_service

router = APIRouter(prefix="/rag", tags=["rag"])


@router.post("/retrieve", response_model=RagRetrieveResponse)
async def retrieve(
    payload: RagRetrieveRequest,
    session: SessionDependency,
    current_user: CurrentUser,
) -> RagRetrieveResponse:
    del current_user
    hits = await rag_service.retrieve(session, payload.query, top_k=payload.top_k)
    return RagRetrieveResponse(
        query=payload.query,
        hits=[RagHit(**hit) for hit in hits],
        mode="keyword",
    )


@router.get("/knowledge", response_model=KnowledgeListResponse)
async def list_knowledge(
    session: SessionDependency,
    current_user: CurrentUser,
    q: str | None = Query(default=None),
    theme: str | None = Query(default=None),
    limit: int = Query(default=20, ge=1, le=100),
) -> KnowledgeListResponse:
    del current_user
    total, items = await rag_service.list_knowledge(session, q=q, theme=theme, limit=limit)
    return KnowledgeListResponse(total=total, items=[RagHit(**item) for item in items])
