"""教师端「学情数据分析」工作台在线数据 API。

四类数据分别对应四张表，页面所有新增/修改/删除即时写回数据库，
保证换设备或换浏览器打开时数据仍在。
"""

from __future__ import annotations

import logging
from datetime import datetime
from typing import Any, Literal
from uuid import UUID

from fastapi import APIRouter, HTTPException, Query
from pydantic import BaseModel, Field
from sqlalchemy import delete, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.dependencies import CurrentUser, SessionDependency
from app.models.analytics_workbench import (
    AnalyticsKnowledgeStat,
    AnalyticsRawRecord,
    AnalyticsWorkbenchReport,
    AnalyticsWorkbenchSetting,
)

router = APIRouter(prefix="/analytics/workbench", tags=["Analytics Workbench"])
logger = logging.getLogger(__name__)

EntityKey = Literal["records", "knowledge", "reports", "settings"]
MAX_BATCH = 1000

ENTITY_MODELS: dict[EntityKey, type] = {
    "records": AnalyticsRawRecord,
    "knowledge": AnalyticsKnowledgeStat,
    "reports": AnalyticsWorkbenchReport,
    "settings": AnalyticsWorkbenchSetting,
}

# 每个实体的可写字段（与前端 TypeScript 接口一一对应）
ENTITY_FIELDS: dict[EntityKey, tuple[str, ...]] = {
    "records": (
        "period", "data_type", "student_name", "class_name", "point_code",
        "knowledge_name", "theme", "score_rate", "attendance_rate", "note",
        "source", "recorded_at",
    ),
    "knowledge": (
        "period", "point_code", "knowledge_name", "theme", "mastery",
        "prev_mastery", "delta", "weak_level", "remedy_advice", "remedy_status",
        "source", "updated_label",
    ),
    "reports": (
        "title", "period", "compare_period", "class_name", "class_avg",
        "prev_avg", "improvement", "weak_count", "improved_count",
        "tier_summary", "body", "author", "generated_at", "source",
    ),
    "settings": (
        "config_name", "teacher_name", "class_name", "current_period",
        "compare_period", "weak_line", "watch_line", "extend_line",
        "basic_line", "attendance_warn_line", "note", "demo_state",
        "updated_label",
    ),
}

NUMERIC_FIELDS = {
    "score_rate", "attendance_rate", "mastery", "prev_mastery", "delta",
    "class_avg", "prev_avg", "improvement", "weak_count", "improved_count",
    "weak_line", "watch_line", "extend_line", "basic_line", "attendance_warn_line",
}

# 兼容旧工作台中文字段名，方便迁移已有数据
ALIASES: dict[str, str] = {
    "期次": "period", "数据类型": "data_type", "学生姓名": "student_name",
    "班级": "class_name", "考点编码": "point_code", "知识点": "knowledge_name",
    "主题": "theme", "得分率": "score_rate", "出勤率": "attendance_rate",
    "备注": "note", "数据来源": "source", "录入时间": "recorded_at",
    "本次掌握度": "mastery", "上次掌握度": "prev_mastery", "改善": "delta",
    "薄弱等级": "weak_level", "补讲建议": "remedy_advice", "补讲状态": "remedy_status",
    "更新时间": "updated_label", "报告标题": "title", "对比期次": "compare_period",
    "班级均分": "class_avg", "上期均分": "prev_avg", "提升": "improvement",
    "薄弱考点数": "weak_count", "改善考点数": "improved_count",
    "分层摘要": "tier_summary", "报告正文": "body", "署名": "author",
    "生成时间": "generated_at", "配置名称": "config_name", "教师署名": "teacher_name",
    "当前期次": "current_period", "薄弱线": "weak_line", "关注线": "watch_line",
    "拓展线": "extend_line", "基础线": "basic_line", "出勤预警线": "attendance_warn_line",
    "个人备注": "note", "演示状态": "demo_state",
}


class SeedPayload(BaseModel):
    settings: dict[str, Any] = Field(default_factory=dict)
    records: list[dict[str, Any]] = Field(default_factory=list)
    knowledge: list[dict[str, Any]] = Field(default_factory=list)
    reports: list[dict[str, Any]] = Field(default_factory=list)


def _now_label() -> str:
    return datetime.now().strftime("%Y-%m-%d %H:%M:%S")


def _serialize(row: Any, fields: tuple[str, ...]) -> dict[str, Any]:
    out: dict[str, Any] = {"id": str(row.id)}
    for f in fields:
        out[f] = getattr(row, f, None)
    out["created_at"] = row.created_at.isoformat() if row.created_at else None
    out["updated_at"] = row.updated_at.isoformat() if row.updated_at else None
    return out


def _normalize(entity: EntityKey, raw: dict[str, Any]) -> dict[str, Any]:
    """规整字段：别名映射、类型转换、剔除未知字段。"""
    allowed = ENTITY_FIELDS[entity]
    mapped: dict[str, Any] = {}
    for key, value in raw.items():
        name = ALIASES.get(key, key)
        if name not in allowed:
            continue
        if name in NUMERIC_FIELDS:
            if value is None or value == "":
                mapped[name] = None if name in {
                    "score_rate", "attendance_rate", "mastery", "prev_mastery",
                    "delta", "class_avg", "prev_avg", "improvement",
                } else 0
            else:
                try:
                    num = float(value)
                    mapped[name] = int(round(num)) if name in {"weak_count", "improved_count"} else num
                except (TypeError, ValueError):
                    mapped[name] = 0 if name in {"weak_count", "improved_count"} else None
        else:
            mapped[name] = "" if value is None else str(value)
    return mapped


def _owner(user: CurrentUser) -> str:
    return str(user.id)


async def _fetch_entity(
    session: AsyncSession, entity: EntityKey, owner: str,
    period: str | None = None, source: str | None = None,
) -> list[dict[str, Any]]:
    model = ENTITY_MODELS[entity]
    stmt = select(model).where(model.owner_id == owner)
    if period:
        stmt = stmt.where(model.period == period)
    if source:
        stmt = stmt.where(model.source == source)
    stmt = stmt.order_by(model.created_at.asc(), model.id.asc()).limit(MAX_BATCH)
    rows = (await session.execute(stmt)).scalars().all()
    return [_serialize(r, ENTITY_FIELDS[entity]) for r in rows]


def _check_entity(entity: str) -> EntityKey:
    if entity not in ENTITY_MODELS:
        raise HTTPException(status_code=404, detail=f"未知数据表: {entity}")
    return entity  # type: ignore[return-value]


@router.get("/bootstrap")
async def bootstrap(
    session: SessionDependency,
    current_user: CurrentUser,
) -> dict[str, Any]:
    """一次性读取四类在线数据，用于页面刷新与换设备打开。"""
    owner = _owner(current_user)
    return {
        "records": await _fetch_entity(session, "records", owner),
        "knowledge": await _fetch_entity(session, "knowledge", owner),
        "reports": await _fetch_entity(session, "reports", owner),
        "settings": await _fetch_entity(session, "settings", owner),
    }


@router.delete("/demo/purge")
async def purge_demo(
    session: SessionDependency,
    current_user: CurrentUser,
) -> dict[str, Any]:
    """仅清空标记为「演示」的数据，不动真实录入/导入记录。"""
    owner = _owner(current_user)
    total = 0
    for key, model in ENTITY_MODELS.items():
        if key == "settings":
            continue
        res = await session.execute(
            delete(model).where(model.owner_id == owner, model.source == "演示")
        )
        total += res.rowcount or 0
    await session.commit()
    return {"deleted": total}


@router.post("/seed")
async def seed_demo(
    payload: SeedPayload,
    session: SessionDependency,
    current_user: CurrentUser,
) -> dict[str, Any]:
    """首次打开且无任何设置时写入演示数据；已有数据时幂等跳过。"""
    owner = _owner(current_user)
    exists = await session.execute(
        select(AnalyticsWorkbenchSetting.id).where(
            AnalyticsWorkbenchSetting.owner_id == owner
        ).limit(1)
    )
    if exists.scalar_one_or_none() is not None:
        return {"seeded": False, "counts": {}}

    counts: dict[str, int] = {}
    for key, rows in (
        ("settings", [payload.settings] if payload.settings else []),
        ("records", payload.records),
        ("knowledge", payload.knowledge),
        ("reports", payload.reports),
    ):
        model = ENTITY_MODELS[key]
        objs = [model(owner_id=owner, **_normalize(key, r)) for r in rows[:MAX_BATCH]]
        session.add_all(objs)
        counts[key] = len(objs)
    await session.commit()
    return {"seeded": True, "counts": counts}


@router.get("/{entity}")
async def list_entity(
    entity: str,
    session: SessionDependency,
    current_user: CurrentUser,
    period: str | None = Query(default=None),
    source: str | None = Query(default=None),
) -> dict[str, Any]:
    key = _check_entity(entity)
    items = await _fetch_entity(session, key, _owner(current_user), period=period, source=source)
    return {"total": len(items), "items": items}


@router.post("/{entity}")
async def create_entity(
    entity: str,
    payload: dict[str, Any] | list[dict[str, Any]],
    session: SessionDependency,
    current_user: CurrentUser,
) -> dict[str, Any]:
    """新增单条或批量导入（即时写回线上表）。"""
    key = _check_entity(entity)
    model = ENTITY_MODELS[key]
    rows_in = payload if isinstance(payload, list) else [payload]
    if not rows_in or len(rows_in) > MAX_BATCH:
        raise HTTPException(status_code=400, detail=f"单次写入条数须在 1~{MAX_BATCH} 之间")

    owner = _owner(current_user)
    created = []
    for raw in rows_in:
        if not isinstance(raw, dict):
            raise HTTPException(status_code=400, detail="每条记录必须是对象")
        props = _normalize(key, raw)
        if key == "records" and not props.get("recorded_at"):
            props["recorded_at"] = _now_label()
        if key == "knowledge" and not props.get("updated_label"):
            props["updated_label"] = _now_label()
        if key == "reports" and not props.get("generated_at"):
            props["generated_at"] = _now_label()
        if key == "settings" and not props.get("updated_label"):
            props["updated_label"] = _now_label()
        obj = model(owner_id=owner, **props)
        session.add(obj)
        created.append(obj)
    await session.commit()
    for obj in created:
        await session.refresh(obj)
    return {"total": len(created), "items": [_serialize(o, ENTITY_FIELDS[key]) for o in created]}


@router.patch("/{entity}/{record_id}")
async def update_entity(
    entity: str,
    record_id: UUID,
    payload: dict[str, Any],
    session: SessionDependency,
    current_user: CurrentUser,
) -> dict[str, Any]:
    key = _check_entity(entity)
    model = ENTITY_MODELS[key]
    stmt = select(model).where(model.id == record_id, model.owner_id == _owner(current_user))
    obj = (await session.execute(stmt)).scalar_one_or_none()
    if obj is None:
        raise HTTPException(status_code=404, detail="记录不存在或无权修改")
    for name, value in _normalize(key, payload).items():
        setattr(obj, name, value)
    if key == "settings":
        obj.updated_label = _now_label()
    elif key == "knowledge":
        obj.updated_label = _now_label()
    await session.commit()
    await session.refresh(obj)
    return _serialize(obj, ENTITY_FIELDS[key])


@router.delete("/{entity}/{record_id}")
async def delete_entity(
    entity: str,
    record_id: UUID,
    session: SessionDependency,
    current_user: CurrentUser,
) -> dict[str, Any]:
    key = _check_entity(entity)
    model = ENTITY_MODELS[key]
    stmt = select(model).where(model.id == record_id, model.owner_id == _owner(current_user))
    obj = (await session.execute(stmt)).scalar_one_or_none()
    if obj is None:
        raise HTTPException(status_code=404, detail="记录不存在或无权删除")
    await session.delete(obj)
    await session.commit()
    return {"deleted": 1}
