"""管理员知识库 API 端点。"""

from __future__ import annotations

import csv
import io
import json
import logging
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Literal
from uuid import UUID, uuid4
from urllib.parse import quote
import asyncio

import yaml
from fastapi import APIRouter, Depends, HTTPException, Query, UploadFile, File
from fastapi.responses import JSONResponse
from pydantic import BaseModel, Field
from sqlalchemy import select, update
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.exc import SQLAlchemyError

from app.api.admin_deps import get_current_admin_user
from app.core.database import get_db
from app.core.errors import ApplicationError, ConflictError, DatabaseError
from app.models.admin_knowledge import AdminKnowledge
from app.schemas.admin import PageResult
from app.schemas.admin_knowledge import (
    AdminKnowledgeCreate,
    AdminKnowledgeDetail,
    AdminKnowledgeItem,
    AdminKnowledgeListResponse,
    AdminKnowledgeStats,
    AdminKnowledgeUpdate,
    ImportResult,
)

router = APIRouter(tags=["Admin Knowledge"])
logger = logging.getLogger(__name__)

# 数据库操作超时（秒）
DATABASE_TIMEOUT = 30
# 文件读取超时（秒）
FILE_READ_TIMEOUT = 60
# 最大文件大小（10MB）
MAX_FILE_SIZE = 10 * 1024 * 1024


# ── 辅助函数 ──

def _parse_file_extension(filename: str) -> str:
    """从文件名获取扩展名并转为小写。"""
    ext = Path(filename).suffix.lower().lstrip(".")
    return ext


async def _parse_file(file: UploadFile) -> tuple[list[dict], str | None]:
    """解析上传文件，返回 (skills_data, filename)。"""
    filename = file.filename
    
    # 读取文件内容并限制大小
    try:
        content = await asyncio.wait_for(file.read(), timeout=FILE_READ_TIMEOUT)
    except asyncio.TimeoutError:
        raise HTTPException(status_code=408, detail="文件读取超时")
    
    if len(content) > MAX_FILE_SIZE:
        raise HTTPException(
            status_code=413,
            detail=f"文件过大（最大{MAX_FILE_SIZE // 1024 // 1024}MB）"
        )

    ext = _parse_file_extension(filename or "")

    if ext == "json":
        parsed = await _parse_json_file(content)
    elif ext in ("yaml", "yml"):
        parsed = await _parse_yaml_file(content)
    elif ext == "csv":
        parsed = await _parse_csv_file(content)
    elif ext in ("xlsx", "xls"):
        parsed = await _parse_excel_file(content)
    else:
        raise HTTPException(
            status_code=400,
            detail=f"不支持的文件格式: .{ext}（支持 json, yaml, csv, xlsx/xls）"
        )

    skills_data = parsed.get("skills", [])
    return skills_data, filename


def _skills_count(skills_data: Any) -> int:
    """计算技能数量。"""
    if isinstance(skills_data, list):
        return len(skills_data)
    # SQLite/数据库可能将JSON存储为字符串，需要解析
    if isinstance(skills_data, str) and skills_data:
        try:
            parsed = json.loads(skills_data)
            if isinstance(parsed, list):
                return len(parsed)
        except (json.JSONDecodeError, TypeError):
            pass
    return 0


def _build_item(row: AdminKnowledge) -> AdminKnowledgeItem:
    """从 ORM 对象构建轻量级响应。"""
    return AdminKnowledgeItem(
        id=row.id,
        name=row.name,
        job_id=row.job_id,
        job_name=row.job_name,
        version=row.version,
        status=row.status,
        skills_count=_skills_count(row.skills_data),
        updated_at=row.updated_at,
    )


def _build_detail(row: AdminKnowledge) -> AdminKnowledgeDetail:
    """从 ORM 对象构建完整响应。"""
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


def _now() -> datetime:
    """当前时间（UTC）。"""
    return datetime.now(timezone.utc).replace(tzinfo=None)


def _attachment_header(filename: str) -> str:
    """构造兼容非 ASCII 文件名的 Content-Disposition。

    Starlette 响应头只能用 latin-1 编码，中文文件名直接写入会抛 UnicodeEncodeError，
    因此这里给出 ASCII 回退名 + RFC 5987 的 filename* 形式。
    """
    fallback = filename.encode("ascii", "ignore").decode("ascii") or "download"
    return f"attachment; filename=\"{fallback}\"; filename*=UTF-8''{quote(filename)}"


# ── 导入工具函数 ──

async def _parse_json_file(content: bytes) -> dict:
    """解析 JSON 文件内容。"""
    try:
        return json.loads(content.decode("utf-8"))
    except json.JSONDecodeError as e:
        raise HTTPException(status_code=400, detail=f"JSON格式错误: {str(e)}")
    except UnicodeDecodeError:
        raise HTTPException(status_code=400, detail="文件编码错误，请使用UTF-8编码")


async def _parse_yaml_file(content: bytes) -> dict:
    """解析 YAML 文件内容。"""
    try:
        return yaml.safe_load(content.decode("utf-8"))
    except yaml.YAMLError as e:
        raise HTTPException(status_code=400, detail=f"YAML格式错误: {str(e)}")
    except UnicodeDecodeError:
        raise HTTPException(status_code=400, detail="文件编码错误，请使用UTF-8编码")


async def _parse_csv_file(content: bytes) -> dict:
    """解析简单 CSV 文件，返回 skills 列表。"""
    try:
        text = content.decode("utf-8")
    except UnicodeDecodeError:
        raise HTTPException(status_code=400, detail="文件编码错误，请使用UTF-8编码")
    
    reader = csv.DictReader(io.StringIO(text))
    skills = []
    for row_num, row in enumerate(reader, start=2):  # Row 1 is header
        try:
            skills.append({
                "id": row.get("id", ""),
                "name": row.get("name", ""),
                "target_level": int(row.get("target_level", 1)),
                "priority": int(row.get("priority", 50)),
                "modules": [],
                "bank": [],
            })
        except (ValueError, TypeError) as e:
            logger.warning(f"CSV parsing warning at row {row_num}: {e}")
            # Continue parsing other rows instead of failing completely
    
    return {"skills": skills}


async def _parse_excel_file(content: bytes) -> dict:
    """解析 Excel 文件，支持 Skills/Modules/Questions 三个工作表。"""
    try:
        from openpyxl import load_workbook  # type: ignore
    except ImportError:
        raise ApplicationError("openpyxl 未安装，请执行 pip install openpyxl")

    try:
        wb = load_workbook(filename=None, data_only=True)
    except Exception as e:
        raise HTTPException(status_code=400, detail=f"Excel文件损坏或格式错误: {str(e)}")

    skills = []
    modules_map: dict[str, list[dict]] = {}
    questions_map: dict[str, list[dict]] = {}

    # 解析 Skills 工作表
    if "Skills" in wb.sheetnames:
        ws = wb["Skills"]
        headers = [cell.value for cell in ws[1]]
        for row in ws.iter_rows(min_row=2, values_only=True):
            values = dict(zip(headers, row))
            modules_map[values["id"]] = []
            questions_map[values["id"]] = []
            skills.append({
                "id": values["id"],
                "name": values["name"],
                "target_level": int(values.get("target_level", 1)),
                "priority": int(values.get("priority", 50)),
                "modules": [],
                "bank": [],
            })

    # 解析 Modules 工作表
    if "Modules" in wb.sheetnames:
        ws = wb["Modules"]
        headers = [cell.value for cell in ws[1]]
        for row in ws.iter_rows(min_row=2, values_only=True):
            values = dict(zip(headers, row))
            skill_id = values["skill_id"]
            mod = {
                "id": values["id"],
                "title": values["title"],
                "min_level": int(values.get("min_level", 1)),
                "target_level": int(values.get("target_level", 1)),
            }
            modules_map.setdefault(skill_id, []).append(mod)

    # 解析 Questions 工作表
    if "Questions" in wb.sheetnames:
        ws = wb["Questions"]
        headers = [cell.value for cell in ws[1]]
        for row in ws.iter_rows(min_row=2, values_only=True):
            values = dict(zip(headers, row))
            skill_id = values["skill_id"]
            questions_map.setdefault(skill_id, []).append({
                "id": values["id"],
                "scene": values.get("scene", ""),
                "difficulty": int(values.get("difficulty", 1)),
                "options": [],
            })

    # 组装模块和测评场景到对应技能
    skill_map = {s["id"]: s for s in skills}
    for skill_id, mods in modules_map.items():
        if skill_id in skill_map:
            skill_map[skill_id]["modules"] = mods

    for skill_id, questions in questions_map.items():
        if skill_id in skill_map:
            skill_map[skill_id]["bank"] = questions

    return {"skills": skills}


async def _import_graph_json(
    skills_data: list[dict],
) -> ImportResult:
    """从 graph_v1.json 结构导入。"""
    total_modules = 0
    total_questions = 0
    warnings: list[str] = []

    for skill in skills_data:
        total_modules += len(skill.get("modules", []))
        total_questions += len(skill.get("bank", []))

    return ImportResult(
        total_skills=len(skills_data),
        total_modules=total_modules,
        total_questions=total_questions,
        warnings=warnings,
    )


async def _import_parsed(
    parsed: dict,
) -> ImportResult:
    """从解析后的数据导入（非 graph_json 格式）。"""
    skills_data = parsed.get("skills", [])
    total_modules = sum(len(s.get("modules", [])) for s in skills_data)
    total_questions = sum(len(s.get("bank", [])) for s in skills_data)
    return ImportResult(
        total_skills=len(skills_data),
        total_modules=total_modules,
        total_questions=total_questions,
    )


# ── 全局导入端点（新建并导入） ──

@router.post(
    "/admin/knowledge/import",
    response_model=ImportResult,
    dependencies=[Depends(get_current_admin_user)],
)
async def import_and_create(
    file: UploadFile = File(...),
    db: AsyncSession = Depends(get_db),
):
    """上传文件，自动创建知识库并导入数据。"""
    try:
        skills_data, filename = await _parse_file(file)

        # 根据文件名推断岗位名称
        name = filename.rsplit('.', 1)[0].replace('_', ' ').title() if filename else '导入的知识库'
        job_name = name

        # 创建知识库
        kb = AdminKnowledge(
            id=str(uuid4()),
            name=name,
            job_id=filename.rsplit('.', 1)[0] if filename else 'imported',
            job_name=job_name,
            version="1.0",
            skills_data=skills_data,
            levels_data={},
            meta_data={"source": filename},
            status="draft",
            created_by="admin",
            created_at=datetime.now(),
            updated_at=datetime.now(),
        )
        db.add(kb)
        await asyncio.wait_for(db.commit(), timeout=DATABASE_TIMEOUT)
        await db.refresh(kb)

        return ImportResult(
            total_skills=len(skills_data),
            total_modules=sum(len(s.get("modules", [])) for s in skills_data),
            total_questions=sum(len(s.get("bank", [])) for s in skills_data),
            warnings=[],
        )
    except asyncio.TimeoutError:
        logger.error("导入操作超时")
        raise HTTPException(status_code=504, detail="导入超时，请稍后重试")
    except HTTPException:
        raise
    except Exception as e:
        logger.error(f"导入失败: {e}")
        await db.rollback()
        raise HTTPException(status_code=500, detail=f"导入失败: {str(e)}")


# ── API 端点 ──

@router.get(
    "/admin/knowledge",
    response_model=AdminKnowledgeListResponse,
)
async def list_knowledge(
    page: int = Query(1, ge=1, description="页码"),
    page_size: int = Query(20, ge=1, le=100, description="每页数量"),
    status: str | None = Query(None, description="按状态过滤"),
    keyword: str | None = Query(None, description="按名称/岗位关键词搜索"),
    db: AsyncSession = Depends(get_db),
):
    """列出所有知识库（分页）。"""
    try:
        query = select(AdminKnowledge)
        if status:
            query = query.where(AdminKnowledge.status == status)
        if keyword:
            kw = f"%{keyword}%"
            query = query.where(
                AdminKnowledge.name.ilike(kw) | AdminKnowledge.job_name.ilike(kw)
            )
        query = query.order_by(AdminKnowledge.updated_at.desc())

        from sqlalchemy import func
        count_stmt = select(func.count()).select_from(query.subquery())
        
        # 添加超时保护
        total = await asyncio.wait_for(
            db.execute(count_stmt),
            timeout=DATABASE_TIMEOUT
        )
        total = total.scalar() or 0

        query = query.offset((page - 1) * page_size).limit(page_size)
        rows_result = await asyncio.wait_for(
            db.execute(query),
            timeout=DATABASE_TIMEOUT
        )
        rows = rows_result.scalars().all()

        return AdminKnowledgeListResponse(
            data=[_build_item(r) for r in rows],
            total=total,
            page=page,
            page_size=page_size,
        )
    except asyncio.TimeoutError:
        logger.error("知识库列表查询超时")
        raise HTTPException(status_code=504, detail="查询超时，请稍后重试")
    except SQLAlchemyError as e:
        logger.error(f"知识库列表查询失败: {e}")
        raise DatabaseError(f"数据库查询失败: {str(e)}")


@router.get(
    "/admin/knowledge/stats",
    response_model=AdminKnowledgeStats,
    dependencies=[Depends(get_current_admin_user)],
)
async def get_stats(db: AsyncSession = Depends(get_db)):
    """返回知识库统计信息。"""
    from sqlalchemy import func

    total = (
        await db.execute(select(func.count(AdminKnowledge.id)))
    ).scalar() or 0

    published = (
        await db.execute(
            select(func.count(AdminKnowledge.id))
            .where(AdminKnowledge.status == "published")
        )
    ).scalar() or 0

    draft = (
        await db.execute(
            select(func.count(AdminKnowledge.id))
            .where(AdminKnowledge.status == "draft")
        )
    ).scalar() or 0

    archived = (
        await db.execute(
            select(func.count(AdminKnowledge.id))
            .where(AdminKnowledge.status == "archived")
        )
    ).scalar() or 0

    all_rows = (
        await db.execute(select(AdminKnowledge.skills_data))
    ).scalars().all()
    total_skills = sum(_skills_count(sd) for sd in all_rows)

    return AdminKnowledgeStats(
        total_knowledge_bases=total,
        published_count=published,
        draft_count=draft,
        archived_count=archived,
        total_skills=total_skills,
    )


@router.post(
    "/admin/knowledge",
    response_model=AdminKnowledgeDetail,
    status_code=201,
    dependencies=[Depends(get_current_admin_user)],
)
async def create_knowledge(
    payload: AdminKnowledgeCreate,
    db: AsyncSession = Depends(get_db),
):
    """创建空知识库。"""
    knowledge = AdminKnowledge(
        name=payload.name,
        description=payload.description,
        job_id=payload.job_id,
        job_name=payload.job_name,
        status="draft",
    )
    db.add(knowledge)
    await db.flush()
    await db.refresh(knowledge)
    return _build_detail(knowledge)


@router.get(
    "/admin/knowledge/{knowledge_id}",
    response_model=AdminKnowledgeDetail,
    dependencies=[Depends(get_current_admin_user)],
)
async def get_knowledge(
    knowledge_id: UUID,
    db: AsyncSession = Depends(get_db),
):
    """获取知识库详情。"""
    row = (
        await db.execute(
            select(AdminKnowledge).where(AdminKnowledge.id == knowledge_id)
        )
    ).scalar_one_or_none()
    if not row:
        raise HTTPException(status_code=404, detail="知识库不存在")
    return _build_detail(row)


@router.put(
    "/admin/knowledge/{knowledge_id}",
    response_model=AdminKnowledgeDetail,
    dependencies=[Depends(get_current_admin_user)],
)
async def update_knowledge(
    knowledge_id: UUID,
    payload: AdminKnowledgeUpdate,
    db: AsyncSession = Depends(get_db),
):
    """更新知识库元信息。"""
    row = (
        await db.execute(
            select(AdminKnowledge).where(AdminKnowledge.id == knowledge_id)
        )
    ).scalar_one_or_none()
    if not row:
        raise HTTPException(status_code=404, detail="知识库不存在")

    update_data = payload.model_dump(exclude_unset=True)
    if update_data:
        update_data["updated_at"] = _now()
        await db.execute(
            update(AdminKnowledge)
            .where(AdminKnowledge.id == knowledge_id)
            .values(**update_data)
        )
        await db.flush()
        await db.refresh(row)

    return _build_detail(row)


@router.delete(
    "/admin/knowledge/{knowledge_id}",
    status_code=204,
    dependencies=[Depends(get_current_admin_user)],
)
async def delete_knowledge(
    knowledge_id: UUID,
    cascade: bool = Query(False, description="是否级联删除所有子资源"),
    db: AsyncSession = Depends(get_db),
):
    """删除知识库。"""
    row = (
        await db.execute(
            select(AdminKnowledge).where(AdminKnowledge.id == knowledge_id)
        )
    ).scalar_one_or_none()
    if not row:
        raise HTTPException(status_code=404, detail="知识库不存在")

    await db.delete(row)
    await db.flush()


@router.post(
    "/admin/knowledge/{knowledge_id}/import",
    response_model=ImportResult,
    dependencies=[Depends(get_current_admin_user)],
)
async def import_knowledge(
    knowledge_id: UUID,
    file: UploadFile,
    db: AsyncSession = Depends(get_db),
):
    """导入知识数据（根据文件后缀自动识别格式）。

    支持格式：
    - .json -> graph_v1.json 结构
    - .xlsx/.xls -> Excel（Skills/Modules/Questions 三个工作表）
    - .csv -> CSV（id, name, target_level, priority）
    - .yaml/.yml -> YAML
    """
    row = (
        await db.execute(
            select(AdminKnowledge).where(AdminKnowledge.id == knowledge_id)
        )
    ).scalar_one_or_none()
    if not row:
        raise HTTPException(status_code=404, detail="知识库不存在")

    content = await file.read()
    ext = _parse_file_extension(file.filename or "")

    # 根据扩展名解析
    if ext == "json":
        data = await _parse_json_file(content)
    elif ext in ("yaml", "yml"):
        data = await _parse_yaml_file(content)
    elif ext in ("csv",):
        data = await _parse_csv_file(content)
    elif ext in ("xlsx", "xls"):
        data = await _parse_excel_file(content)
    else:
        raise HTTPException(
            status_code=400,
            detail=f"不支持的文件格式: .{ext}（支持 json, yaml, csv, xlsx/xls）",
        )

    # 提取 skills 数据
    skills_data = data.get("skills", [])

    # 更新知识库数据
    row.skills_data = skills_data

    # 如果是 graph JSON 格式，额外处理 meta 和 levels
    if ext == "json" and "meta" in data:
        row.meta_data = data["meta"]
    if ext == "json" and "levels" in data:
        row.levels_data = data["levels"]

    row.updated_at = _now()
    await db.flush()

    # 计算导入统计
    if ext == "json":
        result = await _import_graph_json(skills_data)
    else:
        result = await _import_parsed(data)

    return result


@router.get(
    "/admin/knowledge/{knowledge_id}/export",
    dependencies=[Depends(get_current_admin_user)],
)
async def export_knowledge(
    knowledge_id: UUID,
    format: Literal["json", "excel", "csv"] = Query("json", description="导出格式"),
    db: AsyncSession = Depends(get_db),
):
    """导出知识数据。"""
    row = (
        await db.execute(
            select(AdminKnowledge).where(AdminKnowledge.id == knowledge_id)
        )
    ).scalar_one_or_none()
    if not row:
        raise HTTPException(status_code=404, detail="知识库不存在")

    skills_data = row.skills_data if isinstance(row.skills_data, list) else []

    if format == "json":
        output = {
            "meta": row.meta_data or {},
            "levels": row.levels_data or {},
            "skills": skills_data,
        }
        return JSONResponse(
            content=output,
            media_type="application/json",
            headers={"Content-Disposition": _attachment_header(f"{row.name}_export.json")},
        )

    elif format == "csv":
        output = io.StringIO()
        writer = csv.DictWriter(
            output,
            fieldnames=["id", "name", "target_level", "priority", "modules", "bank"],
        )
        writer.writeheader()
        for skill in skills_data:
            writer.writerow({
                "id": skill.get("id", ""),
                "name": skill.get("name", ""),
                "target_level": skill.get("target_level", 1),
                "priority": skill.get("priority", 50),
                "modules": len(skill.get("modules", [])),
                "bank": len(skill.get("bank", [])),
            })
        return JSONResponse(
            content=output.getvalue(),
            media_type="text/csv",
            headers={"Content-Disposition": _attachment_header(f"{row.name}_export.csv")},
        )

    elif format == "excel":
        try:
            from openpyxl import Workbook
        except ImportError:
            raise HTTPException(status_code=500, detail="openpyxl 未安装")

        wb = Workbook()
        ws_skills = wb.active
        ws_skills.title = "Skills"
        ws_skills.append(["id", "name", "target_level", "priority"])
        for skill in skills_data:
            ws_skills.append([
                skill.get("id", ""),
                skill.get("name", ""),
                skill.get("target_level", 1),
                skill.get("priority", 50),
            ])

        # 如果有模块和场景，写入对应工作表
        has_modules = any(skill.get("modules") for skill in skills_data)
        has_questions = any(skill.get("bank") for skill in skills_data)

        if has_modules:
            ws_modules = wb.create_sheet("Modules")
            ws_modules.append(["skill_id", "id", "title", "min_level", "target_level"])
            for skill in skills_data:
                for mod in skill.get("modules", []):
                    ws_modules.append([
                        skill.get("id", ""),
                        mod.get("id", ""),
                        mod.get("title", ""),
                        mod.get("min_level", 1),
                        mod.get("target_level", 1),
                    ])

        if has_questions:
            ws_questions = wb.create_sheet("Questions")
            ws_questions.append(["skill_id", "id", "scene", "difficulty"])
            for skill in skills_data:
                for q in skill.get("bank", []):
                    ws_questions.append([
                        skill.get("id", ""),
                        q.get("id", ""),
                        q.get("scene", ""),
                        q.get("difficulty", 1),
                    ])

        import tempfile
        excel_file = tempfile.NamedTemporaryFile(suffix=".xlsx", delete=False)
        wb.save(excel_file.name)
        excel_file.close()

        from fastapi.responses import FileResponse
        # FileResponse 会依据 filename 自动生成兼容非 ASCII 的 Content-Disposition
        return FileResponse(
            excel_file.name,
            media_type="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
            filename=f"{row.name}_export.xlsx",
        )


@router.get(
    "/admin/knowledge/{knowledge_id}/skills",
    response_model=list[dict],
    dependencies=[Depends(get_current_admin_user)],
)
async def list_skills(
    knowledge_id: UUID,
    db: AsyncSession = Depends(get_db),
):
    """列出所有技能。"""
    row = (
        await db.execute(
            select(AdminKnowledge).where(AdminKnowledge.id == knowledge_id)
        )
    ).scalar_one_or_none()
    if not row:
        raise HTTPException(status_code=404, detail="知识库不存在")

    skills_data = row.skills_data if isinstance(row.skills_data, list) else []
    return skills_data


@router.put(
    "/admin/knowledge/{knowledge_id}/skills",
    dependencies=[Depends(get_current_admin_user)],
)
async def batch_update_skills(
    knowledge_id: UUID,
    skills: list[dict],
    db: AsyncSession = Depends(get_db),
):
    """批量更新技能列表。"""
    row = (
        await db.execute(
            select(AdminKnowledge).where(AdminKnowledge.id == knowledge_id)
        )
    ).scalar_one_or_none()
    if not row:
        raise HTTPException(status_code=404, detail="知识库不存在")

    row.skills_data = skills
    row.updated_at = _now()
    await db.flush()

    return {"updated": len(skills)}


@router.put(
    "/admin/knowledge/{knowledge_id}/skills/{skill_id}",
    dependencies=[Depends(get_current_admin_user)],
)
async def update_skill(
    knowledge_id: UUID,
    skill_id: str,
    updates: dict[str, Any],
    db: AsyncSession = Depends(get_db),
):
    """编辑单个技能。"""
    row = (
        await db.execute(
            select(AdminKnowledge).where(AdminKnowledge.id == knowledge_id)
        )
    ).scalar_one_or_none()
    if not row:
        raise HTTPException(status_code=404, detail="知识库不存在")

    skills_data = row.skills_data if isinstance(row.skills_data, list) else []
    skill_map = {s["id"]: s for s in skills_data}

    if skill_id not in skill_map:
        raise HTTPException(status_code=404, detail=f"技能不存在: {skill_id}")

    skill_map[skill_id].update(updates)
    row.skills_data = list(skill_map.values())
    row.updated_at = _now()
    await db.flush()

    return {"updated": skill_id}


@router.delete(
    "/admin/knowledge/{knowledge_id}/skills/{skill_id}",
    status_code=204,
    dependencies=[Depends(get_current_admin_user)],
)
async def delete_skill(
    knowledge_id: UUID,
    skill_id: str,
    cascade: bool = Query(False, description="是否级联删除模块和场景"),
    db: AsyncSession = Depends(get_db),
):
    """删除技能。"""
    row = (
        await db.execute(
            select(AdminKnowledge).where(AdminKnowledge.id == knowledge_id)
        )
    ).scalar_one_or_none()
    if not row:
        raise HTTPException(status_code=404, detail="知识库不存在")

    skills_data = row.skills_data if isinstance(row.skills_data, list) else []
    skill_map = {s["id"]: s for s in skills_data}

    if skill_id not in skill_map:
        raise HTTPException(status_code=404, detail=f"技能不存在: {skill_id}")

    skill = skill_map[skill_id]

    # 检查是否有子资源
    has_modules = len(skill.get("modules", [])) > 0
    has_questions = len(skill.get("bank", [])) > 0

    if not cascade and (has_modules or has_questions):
        raise ConflictError(
            f"技能 {skill_id} 还有子资源（模块/场景），请先删除或使用 cascade=true 级联删除"
        )

    if cascade:
        skill["modules"] = []
        skill["bank"] = []

    del skill_map[skill_id]
    row.skills_data = list(skill_map.values())
    row.updated_at = _now()
    await db.flush()


@router.post(
    "/admin/knowledge/{knowledge_id}/skills/{skill_id}/modules",
    dependencies=[Depends(get_current_admin_user)],
)
async def add_module(
    knowledge_id: UUID,
    skill_id: str,
    module_data: dict,
    db: AsyncSession = Depends(get_db),
):
    """添加学习模块。"""
    row = (
        await db.execute(
            select(AdminKnowledge).where(AdminKnowledge.id == knowledge_id)
        )
    ).scalar_one_or_none()
    if not row:
        raise HTTPException(status_code=404, detail="知识库不存在")

    skills_data = row.skills_data if isinstance(row.skills_data, list) else []
    skill_map = {s["id"]: s for s in skills_data}

    if skill_id not in skill_map:
        raise HTTPException(status_code=404, detail=f"技能不存在: {skill_id}")

    skill = skill_map[skill_id]
    modules = skill.get("modules", [])
    modules.append(module_data)
    skill["modules"] = modules
    row.skills_data = list(skill_map.values())
    row.updated_at = _now()
    await db.flush()


@router.put(
    "/admin/knowledge/{knowledge_id}/skills/{skill_id}/modules",
    dependencies=[Depends(get_current_admin_user)],
)
async def batch_update_modules(
    knowledge_id: UUID,
    skill_id: str,
    modules: list[dict],
    db: AsyncSession = Depends(get_db),
):
    """批量更新模块列表。"""
    row = (
        await db.execute(
            select(AdminKnowledge).where(AdminKnowledge.id == knowledge_id)
        )
    ).scalar_one_or_none()
    if not row:
        raise HTTPException(status_code=404, detail="知识库不存在")

    skills_data = row.skills_data if isinstance(row.skills_data, list) else []
    skill_map = {s["id"]: s for s in skills_data}

    if skill_id not in skill_map:
        raise HTTPException(status_code=404, detail=f"技能不存在: {skill_id}")

    skill_map[skill_id]["modules"] = modules
    row.skills_data = list(skill_map.values())
    row.updated_at = _now()
    await db.flush()

    return {"updated": len(modules)}


@router.delete(
    "/admin/knowledge/{knowledge_id}/skills/{skill_id}/modules/{module_id}",
    status_code=204,
    dependencies=[Depends(get_current_admin_user)],
)
async def delete_module(
    knowledge_id: UUID,
    skill_id: str,
    module_id: str,
    db: AsyncSession = Depends(get_db),
):
    """删除学习模块。"""
    row = (
        await db.execute(
            select(AdminKnowledge).where(AdminKnowledge.id == knowledge_id)
        )
    ).scalar_one_or_none()
    if not row:
        raise HTTPException(status_code=404, detail="知识库不存在")

    skills_data = row.skills_data if isinstance(row.skills_data, list) else []
    skill_map = {s["id"]: s for s in skills_data}

    if skill_id not in skill_map:
        raise HTTPException(status_code=404, detail=f"技能不存在: {skill_id}")

    modules = skill_map[skill_id].get("modules", [])
    skill_map[skill_id]["modules"] = [m for m in modules if m.get("id") != module_id]
    row.skills_data = list(skill_map.values())
    row.updated_at = _now()
    await db.flush()


@router.post(
    "/admin/knowledge/{knowledge_id}/skills/{skill_id}/bank",
    dependencies=[Depends(get_current_admin_user)],
)
async def add_question(
    knowledge_id: UUID,
    skill_id: str,
    question_data: dict,
    db: AsyncSession = Depends(get_db),
):
    """添加测评场景。"""
    row = (
        await db.execute(
            select(AdminKnowledge).where(AdminKnowledge.id == knowledge_id)
        )
    ).scalar_one_or_none()
    if not row:
        raise HTTPException(status_code=404, detail="知识库不存在")

    skills_data = row.skills_data if isinstance(row.skills_data, list) else []
    skill_map = {s["id"]: s for s in skills_data}

    if skill_id not in skill_map:
        raise HTTPException(status_code=404, detail=f"技能不存在: {skill_id}")

    skill = skill_map[skill_id]
    bank = skill.get("bank", [])
    bank.append(question_data)
    skill["bank"] = bank
    row.skills_data = list(skill_map.values())
    row.updated_at = _now()
    await db.flush()


@router.put(
    "/admin/knowledge/{knowledge_id}/skills/{skill_id}/bank",
    dependencies=[Depends(get_current_admin_user)],
)
async def batch_update_questions(
    knowledge_id: UUID,
    skill_id: str,
    questions: list[dict],
    db: AsyncSession = Depends(get_db),
):
    """批量更新场景列表。"""
    row = (
        await db.execute(
            select(AdminKnowledge).where(AdminKnowledge.id == knowledge_id)
        )
    ).scalar_one_or_none()
    if not row:
        raise HTTPException(status_code=404, detail="知识库不存在")

    skills_data = row.skills_data if isinstance(row.skills_data, list) else []
    skill_map = {s["id"]: s for s in skills_data}

    if skill_id not in skill_map:
        raise HTTPException(status_code=404, detail=f"技能不存在: {skill_id}")

    skill_map[skill_id]["bank"] = questions
    row.skills_data = list(skill_map.values())
    row.updated_at = _now()
    await db.flush()

    return {"updated": len(questions)}


@router.delete(
    "/admin/knowledge/{knowledge_id}/skills/{skill_id}/bank/{question_id}",
    status_code=204,
    dependencies=[Depends(get_current_admin_user)],
)
async def delete_question(
    knowledge_id: UUID,
    skill_id: str,
    question_id: str,
    db: AsyncSession = Depends(get_db),
):
    """删除测评场景。"""
    row = (
        await db.execute(
            select(AdminKnowledge).where(AdminKnowledge.id == knowledge_id)
        )
    ).scalar_one_or_none()
    if not row:
        raise HTTPException(status_code=404, detail="知识库不存在")

    skills_data = row.skills_data if isinstance(row.skills_data, list) else []
    skill_map = {s["id"]: s for s in skills_data}

    if skill_id not in skill_map:
        raise HTTPException(status_code=404, detail=f"技能不存在: {skill_id}")

    bank = skill_map[skill_id].get("bank", [])
    skill_map[skill_id]["bank"] = [q for q in bank if q.get("id") != question_id]
    row.skills_data = list(skill_map.values())
    row.updated_at = _now()
    await db.flush()


@router.post(
    "/admin/knowledge/{knowledge_id}/publish",
    response_model=AdminKnowledgeDetail,
    dependencies=[Depends(get_current_admin_user)],
)
async def publish_knowledge(
    knowledge_id: UUID,
    db: AsyncSession = Depends(get_db),
):
    """发布知识库（status -> published）。"""
    row = (
        await db.execute(
            select(AdminKnowledge).where(AdminKnowledge.id == knowledge_id)
        )
    ).scalar_one_or_none()
    if not row:
        raise HTTPException(status_code=404, detail="知识库不存在")

    # 校验
    if not row.skills_data or (isinstance(row.skills_data, list) and len(row.skills_data) == 0):
        raise ConflictError("知识库没有数据，无法发布")

    await db.execute(
        update(AdminKnowledge)
        .where(AdminKnowledge.id == knowledge_id)
        .values(status="published", updated_at=_now())
    )
    await db.commit()
    
    # 重新查询以获取最新状态
    result = await db.execute(
        select(AdminKnowledge).where(AdminKnowledge.id == knowledge_id)
    )
    row = result.scalar_one()
    return _build_detail(row)


@router.post(
    "/admin/knowledge/{knowledge_id}/archive",
    response_model=AdminKnowledgeDetail,
    dependencies=[Depends(get_current_admin_user)],
)
async def archive_knowledge(
    knowledge_id: UUID,
    db: AsyncSession = Depends(get_db),
):
    """归档知识库（status -> archived）。"""
    row = (
        await db.execute(
            select(AdminKnowledge).where(AdminKnowledge.id == knowledge_id)
        )
    ).scalar_one_or_none()
    if not row:
        raise HTTPException(status_code=404, detail="知识库不存在")

    await db.execute(
        update(AdminKnowledge)
        .where(AdminKnowledge.id == knowledge_id)
        .values(status="archived", updated_at=_now())
    )
    await db.commit()
    
    result = await db.execute(
        select(AdminKnowledge).where(AdminKnowledge.id == knowledge_id)
    )
    row = result.scalar_one()
    return _build_detail(row)
