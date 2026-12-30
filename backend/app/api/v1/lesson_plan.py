"""M3 多课型教案生成 API（粗版 + 模板/导出增强）。"""

from __future__ import annotations

import json
from urllib.parse import quote
from uuid import UUID

from fastapi import APIRouter, File, Form, Query, UploadFile
from fastapi.responses import Response

from app.api.dependencies import CurrentUser, SessionDependency
from app.schemas.lesson_plan import (
    LessonPlanGenerateRequest,
    LessonPlanListResponse,
    LessonPlanOut,
    LessonPlanTemplateOut,
    TemplateLibraryResponse,
)
from app.services import knowledge_catalog, lesson_plan_service

router = APIRouter(prefix="/lesson-plans", tags=["lesson-plans"])

_INVALID_FILENAME_CHARS = set('\\/:*?"<>|')


def _sanitize_filename(name: str) -> str:
    """过滤文件名中的非法字符（\\ / : * ? " < > |）与控制字符，避免下载失败。"""
    cleaned = "".join(
        ch for ch in name if ch not in _INVALID_FILENAME_CHARS and not (ord(ch) < 32 or ch == "\x7f")
    )
    cleaned = cleaned.strip().strip(".")
    return cleaned or "教案"


@router.post("/generate", response_model=LessonPlanOut)
async def generate_lesson_plan(
    payload: LessonPlanGenerateRequest,
    session: SessionDependency,
    current_user: CurrentUser,
) -> LessonPlanOut:
    record = await lesson_plan_service.generate(
        session, payload.model_dump(), user=current_user
    )
    return LessonPlanOut.model_validate(record)


@router.get("", response_model=LessonPlanListResponse)
async def list_lesson_plans(
    session: SessionDependency,
    current_user: CurrentUser,
    limit: int = Query(default=20, ge=1, le=100),
) -> LessonPlanListResponse:
    rows = await lesson_plan_service.list_plans(session, limit=limit, user=current_user)
    return LessonPlanListResponse(
        total=len(rows), items=[LessonPlanOut.model_validate(r) for r in rows]
    )


@router.get("/templates", response_model=list[LessonPlanTemplateOut])
async def list_lesson_plan_templates(
    current_user: CurrentUser,
) -> list[LessonPlanTemplateOut]:
    """内置课型模板列表（新授课/习题课/试卷讲评课/高三复习课）。"""
    del current_user
    return [
        LessonPlanTemplateOut(
            lesson_type=lesson_type,
            name=meta["name"],
            description=meta["description"],
            stages=meta["stages"],
        )
        for lesson_type, meta in lesson_plan_service.LESSON_TYPE_GUIDES.items()
    ]


@router.get("/template-library", response_model=TemplateLibraryResponse)
async def get_template_library(
    session: SessionDependency,
    current_user: CurrentUser,
) -> TemplateLibraryResponse:
    """模板库：内置模板 + 教师上传模板（共享浏览，删除权限另控）。"""
    items = await lesson_plan_service.list_template_library(session, current_user)
    return TemplateLibraryResponse(
        total=len(items),
        builtin_count=sum(1 for i in items if i["is_builtin"]),
        upload_count=sum(1 for i in items if not i["is_builtin"]),
        items=items,
    )


@router.post("/template-library/upload")
async def upload_template_library_item(
    session: SessionDependency,
    current_user: CurrentUser,
    file: UploadFile = File(...),
    description: str | None = Form(default=None),
):
    """上传学校模板（.docx/.md/.txt），解析章节框架并持久化；仅上传者/管理员可删除。"""
    data = await file.read()
    record = await lesson_plan_service.upload_template(
        session, current_user, file.filename or "template", data, description
    )
    return {
        "id": str(record.id),
        "name": record.name,
        "format": record.format,
        "description": record.description,
        "chapters": record.chapters or [],
        "source": "upload",
        "is_builtin": False,
        "can_delete": True,
        "created_by": str(record.created_by) if record.created_by else None,
        "created_at": record.created_at,
    }


@router.delete("/template-library/{template_id}")
async def delete_template_library_item(
    template_id: str,
    session: SessionDependency,
    current_user: CurrentUser,
):
    """删除上传模板；内置模板不可删，上传模板仅上传者或管理员可删。"""
    await lesson_plan_service.delete_template(session, current_user, template_id)
    return {"deleted": True}


@router.get("/knowledge-options")
async def get_knowledge_options(
    current_user: CurrentUser,
    topic: str = Query(default="", max_length=200),
    limit: int = Query(default=8, ge=1, le=20),
) -> dict:
    """围绕授课课题返回相关知识点可选项（来自项目考点目录）。"""
    del current_user
    return {
        "topic": topic,
        "options": knowledge_catalog.suggest_knowledge_options(topic, limit=limit),
    }


@router.get("/{plan_id}", response_model=LessonPlanOut)
async def get_lesson_plan(
    plan_id: UUID,
    session: SessionDependency,
    current_user: CurrentUser,
) -> LessonPlanOut:
    record = await lesson_plan_service.get_plan(session, plan_id, user=current_user)
    return LessonPlanOut.model_validate(record)


@router.delete("/{plan_id}")
async def delete_lesson_plan(
    plan_id: UUID,
    session: SessionDependency,
    current_user: CurrentUser,
):
    """删除教案；仅创建者或管理员可删。"""
    await lesson_plan_service.delete_plan(session, plan_id, user=current_user)
    return {"deleted": True}


@router.get("/{plan_id}/export")
async def export_lesson_plan(
    plan_id: UUID,
    session: SessionDependency,
    current_user: CurrentUser,
) -> Response:
    """导出教案为 Markdown 文档下载。"""
    record = await lesson_plan_service.get_plan(session, plan_id, user=current_user)
    text = record.full_text or json.dumps(record.content, ensure_ascii=False, indent=2)
    filename = f"{_sanitize_filename(record.title)}.md"
    return Response(
        content=text,
        media_type="text/markdown; charset=utf-8",
        headers={"Content-Disposition": f"attachment; filename*=UTF-8''{quote(filename)}"},
    )
