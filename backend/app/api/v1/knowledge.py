"""用户端知识库 API 端点 — 读取已发布的知识库数据。"""

from __future__ import annotations

from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.database import get_db
from app.models.admin_knowledge import AdminKnowledge
from app.schemas.admin_knowledge import AdminKnowledgeDetail, AdminKnowledgeItem

router = APIRouter(tags=["Knowledge"])


class KnowledgeListResponse(BaseModel):
    data: list[AdminKnowledgeItem]
    total: int


@router.get("/knowledge", response_model=KnowledgeListResponse)
async def list_published_knowledge(
    db: AsyncSession = Depends(get_db),
):
    """获取所有已发布的知识库列表（轻量级）。"""
    stmt = (
        select(
            AdminKnowledge.id,
            AdminKnowledge.name,
            AdminKnowledge.job_name,
            AdminKnowledge.version,
            AdminKnowledge.updated_at,
            AdminKnowledge.skills_data,
        )
        .where(AdminKnowledge.status == "published")
        .order_by(AdminKnowledge.updated_at.desc())
    )
    result = await db.execute(stmt)
    rows = result.all()

    data = []
    for row in rows:
        data.append(AdminKnowledgeItem(
            id=row.id,
            name=row.name,
            job_id=row.job_id,
            job_name=row.job_name,
            version=row.version,
            status="published",
            skills_count=len(row.skills_data) if row.skills_data else 0,
            updated_at=row.updated_at,
        ))

    return KnowledgeListResponse(data=data, total=len(data))


@router.get("/knowledge/{kb_id}", response_model=AdminKnowledgeDetail)
async def get_published_knowledge(
    kb_id: UUID,
    db: AsyncSession = Depends(get_db),
):
    """获取已发布知识库的详情（完整数据）。"""
    stmt = select(AdminKnowledge).where(
        AdminKnowledge.id == kb_id,
        AdminKnowledge.status == "published",
    )
    result = await db.execute(stmt)
    row = result.scalar_one_or_none()

    if not row:
        raise HTTPException(status_code=404, detail="知识库不存在或未发布")

    return AdminKnowledgeDetail(
        id=row.id,
        name=row.name,
        description=row.description,
        job_id=row.job_id,
        job_name=row.job_name,
        version=row.version,
        skills_data=row.skills_data if isinstance(row.skills_data, (dict, list)) else [],
        levels_data=row.levels_data if isinstance(row.levels_data, dict) else {},
        meta_data=row.meta_data if isinstance(row.meta_data, dict) else {},
        status=row.status,
        created_by=row.created_by,
        created_at=row.created_at,
        updated_at=row.updated_at,
    )
