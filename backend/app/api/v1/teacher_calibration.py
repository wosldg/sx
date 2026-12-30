"""教师绩效校准工作台 API：数据持久化到项目后端数据库，按登录用户隔离。"""

from __future__ import annotations

import json
from datetime import datetime
from pathlib import Path
from typing import Any, Optional
from uuid import UUID

from fastapi import APIRouter
from pydantic import BaseModel, Field
from sqlalchemy import delete, select

from app.api.dependencies import CurrentUser, SessionDependency
from app.core.errors import ConflictError, NotFoundError
from app.models.teacher_calibration import (
    TeacherCalibrationAdjustment,
    TeacherCalibrationMeeting,
    TeacherCalibrationScore,
    TeacherCalibrationSetting,
)

router = APIRouter(prefix="/teacher-calibration", tags=["teacher-calibration"])

SEED_FILE = Path(__file__).resolve().parents[2] / "services" / "teacher_calibration_seed.json"

GRADES = ("S", "A", "B", "C")


def _now_label() -> str:
    return datetime.now().strftime("%Y-%m-%d %H:%M")


def _require_teacher(user: CurrentUser) -> None:
    if user.role not in ("teacher", "admin"):
        raise ConflictError("teacher_required", "只有教师可以访问绩效校准模块")


def _load_seed() -> dict[str, list[dict[str, Any]]]:
    if not SEED_FILE.exists():
        return {"scores": [], "adjustments": [], "meeting": [], "settings": []}
    return json.loads(SEED_FILE.read_text(encoding="utf-8"))


def _score_from_dict(data: dict[str, Any], owner_id: UUID, existing: Optional[TeacherCalibrationScore] = None) -> TeacherCalibrationScore:
    obj = existing or TeacherCalibrationScore(owner_id=owner_id)
    mapping = {
        "姓名": "name",
        "部门": "department",
        "岗位": "position",
        "初评分数": "raw_score",
        "初评等级": "raw_grade",
        "校准后分数": "final_score",
        "校准后等级": "final_grade",
        "初评评语": "comment",
        "数据来源": "source",
        "评定期次": "period",
    }
    for key, attr in mapping.items():
        if key in data:
            setattr(obj, attr, data[key])
    if obj.raw_grade not in GRADES:
        obj.raw_grade = "B"
    if obj.final_grade not in GRADES:
        obj.final_grade = obj.raw_grade
    return obj


def _adjustment_from_dict(data: dict[str, Any], owner_id: UUID, existing: Optional[TeacherCalibrationAdjustment] = None) -> TeacherCalibrationAdjustment:
    obj = existing or TeacherCalibrationAdjustment(owner_id=owner_id)
    mapping = {
        "教师姓名": "teacher_name",
        "部门": "department",
        "调整前等级": "from_grade",
        "调整后等级": "to_grade",
        "调整前分数": "from_score",
        "调整后分数": "to_score",
        "调整理由": "reason",
        "操作人": "operator",
        "调整时间": "adjusted_at",
        "数据来源": "source",
    }
    for key, attr in mapping.items():
        if key in data:
            setattr(obj, attr, data[key])
    return obj


def _meeting_from_dict(data: dict[str, Any], owner_id: UUID, existing: Optional[TeacherCalibrationMeeting] = None) -> TeacherCalibrationMeeting:
    obj = existing or TeacherCalibrationMeeting(owner_id=owner_id)
    mapping = {
        "议题对象": "subject",
        "部门": "department",
        "议题类型": "topic_type",
        "数据依据": "evidence",
        "建议动作": "action",
        "讨论状态": "status",
        "会议结论": "conclusion",
        "关联教师": "teacher_name",
        "创建时间": "created_label",
        "数据来源": "source",
    }
    for key, attr in mapping.items():
        if key in data:
            setattr(obj, attr, data[key])
    return obj


def _apply_setting(obj: TeacherCalibrationSetting, data: dict[str, Any]) -> TeacherCalibrationSetting:
    mapping = {
        "配置名称": "config_name",
        "评定期次": "period",
        "校准会日期": "meeting_date",
        "署名": "signature",
        "指导比例S": "ratio_s",
        "指导比例A": "ratio_a",
        "指导比例B": "ratio_b",
        "指导比例C": "ratio_c",
        "异常阈值": "anomaly_threshold",
        "扎堆阈值": "cluster_threshold",
        "演示状态": "demo_state",
        "个人备注": "note",
        "更新时间": "updated_label",
    }
    for key, attr in mapping.items():
        if key in data:
            setattr(obj, attr, data[key])
    obj.updated_label = _now_label()
    return obj


def _with_id(obj: Any) -> dict[str, Any]:
    result = obj.to_dict()
    result["id"] = str(obj.id)
    return result


async def _get_row(session: SessionDependency, model: Any, row_id: UUID, owner_id: UUID) -> Any:
    stmt = select(model).where(model.id == row_id, model.owner_id == owner_id)
    row = (await session.execute(stmt)).scalar_one_or_none()
    if row is None:
        raise NotFoundError("record_not_found", "记录不存在或已删除")
    return row


async def _ensure_seed(session: SessionDependency, owner_id: UUID) -> None:
    stmt = select(TeacherCalibrationSetting).where(TeacherCalibrationSetting.owner_id == owner_id)
    setting = (await session.execute(stmt)).scalar_one_or_none()
    if setting is not None:
        return
    seed = _load_seed()
    default_settings = seed.get("settings") or [{
        "配置名称": "个人设置",
        "评定期次": "2026秋季学期·期末绩效校准",
        "校准会日期": "",
        "署名": "数学教研组长",
        "指导比例S": 10,
        "指导比例A": 30,
        "指导比例B": 50,
        "指导比例C": 10,
        "异常阈值": 8,
        "扎堆阈值": 60,
        "演示状态": "演示中",
        "个人备注": "",
        "更新时间": _now_label(),
    }]
    setting = _apply_setting(TeacherCalibrationSetting(owner_id=owner_id), default_settings[0])
    session.add(setting)
    for item in seed.get("scores", []):
        session.add(_score_from_dict(item, owner_id))
    for item in seed.get("adjustments", []):
        session.add(_adjustment_from_dict(item, owner_id))
    for item in seed.get("meeting", []):
        session.add(_meeting_from_dict(item, owner_id))
    await session.commit()


class BatchScoresPayload(BaseModel):
    rows: list[dict[str, Any]] = Field(default_factory=list)


class SettingsPayload(BaseModel):
    payload: dict[str, Any] = Field(default_factory=dict)


@router.get("/bootstrap")
async def bootstrap(
    session: SessionDependency,
    current_user: CurrentUser,
) -> dict[str, Any]:
    _require_teacher(current_user)
    owner_id = current_user.id
    await _ensure_seed(session, owner_id)
    scores = (await session.execute(
        select(TeacherCalibrationScore).where(TeacherCalibrationScore.owner_id == owner_id)
    )).scalars().all()
    adjustments = (await session.execute(
        select(TeacherCalibrationAdjustment).where(TeacherCalibrationAdjustment.owner_id == owner_id)
    )).scalars().all()
    meeting = (await session.execute(
        select(TeacherCalibrationMeeting).where(TeacherCalibrationMeeting.owner_id == owner_id)
    )).scalars().all()
    setting = (await session.execute(
        select(TeacherCalibrationSetting).where(TeacherCalibrationSetting.owner_id == owner_id)
    )).scalar_one()
    return {
        "scores": [_with_id(x) for x in scores],
        "adjustments": [_with_id(x) for x in adjustments],
        "meeting": [_with_id(x) for x in meeting],
        "settings": setting.to_dict(),
    }


@router.post("/scores")
async def upsert_scores(
    payload: BatchScoresPayload,
    session: SessionDependency,
    current_user: CurrentUser,
) -> dict[str, Any]:
    _require_teacher(current_user)
    owner_id = current_user.id
    await _ensure_seed(session, owner_id)
    existing = (await session.execute(
        select(TeacherCalibrationScore).where(TeacherCalibrationScore.owner_id == owner_id)
    )).scalars().all()
    by_key = {(x.name, x.department): x for x in existing}
    created = 0
    updated = 0
    for item in payload.rows:
        name = str(item.get("姓名", "")).strip()
        department = str(item.get("部门", "")).strip()
        if not name or not department:
            continue
        key = (name, department)
        row = by_key.get(key)
        if row is None:
            row = _score_from_dict(item, owner_id)
            session.add(row)
            by_key[key] = row
            created += 1
        else:
            _score_from_dict(item, owner_id, row)
            updated += 1
    await session.commit()
    return {"created": created, "updated": updated}


@router.patch("/scores/{score_id}")
async def patch_score(
    score_id: UUID,
    payload: dict[str, Any],
    session: SessionDependency,
    current_user: CurrentUser,
) -> dict[str, Any]:
    _require_teacher(current_user)
    row = await _get_row(session, TeacherCalibrationScore, score_id, current_user.id)
    _score_from_dict(payload, current_user.id, row)
    await session.commit()
    return _with_id(row)


@router.delete("/scores/{score_id}", status_code=204)
async def delete_score(
    score_id: UUID,
    session: SessionDependency,
    current_user: CurrentUser,
) -> None:
    _require_teacher(current_user)
    row = await _get_row(session, TeacherCalibrationScore, score_id, current_user.id)
    await session.delete(row)
    await session.commit()


@router.post("/adjustments")
async def create_adjustment(
    payload: dict[str, Any],
    session: SessionDependency,
    current_user: CurrentUser,
) -> dict[str, Any]:
    _require_teacher(current_user)
    owner_id = current_user.id
    await _ensure_seed(session, owner_id)
    reason = str(payload.get("调整理由", "")).strip()
    if not reason:
        raise ConflictError("reason_required", "校准调整必须填写理由")
    name = str(payload.get("教师姓名", "")).strip()
    department = str(payload.get("部门", "")).strip()
    row = _adjustment_from_dict(
        {
            **payload,
            "操作人": payload.get("操作人") or "数学教研组长",
            "调整时间": payload.get("调整时间") or _now_label(),
            "数据来源": "真实数据",
        },
        owner_id,
    )
    session.add(row)
    score = (await session.execute(
        select(TeacherCalibrationScore).where(
            TeacherCalibrationScore.owner_id == owner_id,
            TeacherCalibrationScore.name == name,
            TeacherCalibrationScore.department == department,
        )
    )).scalar_one_or_none()
    if score is not None:
        score.final_grade = row.to_grade
        score.final_score = row.to_score
        score.source = "真实数据"
    await session.commit()
    return _with_id(row)


@router.patch("/adjustments/{record_id}")
async def patch_adjustment(
    record_id: UUID,
    payload: dict[str, Any],
    session: SessionDependency,
    current_user: CurrentUser,
) -> dict[str, Any]:
    _require_teacher(current_user)
    row = await _get_row(session, TeacherCalibrationAdjustment, record_id, current_user.id)
    _adjustment_from_dict(payload, current_user.id, row)
    await session.commit()
    return _with_id(row)


@router.delete("/adjustments/{record_id}", status_code=204)
async def delete_adjustment(
    record_id: UUID,
    session: SessionDependency,
    current_user: CurrentUser,
) -> None:
    _require_teacher(current_user)
    row = await _get_row(session, TeacherCalibrationAdjustment, record_id, current_user.id)
    await session.delete(row)
    await session.commit()


@router.post("/meeting")
async def create_meeting(
    payload: dict[str, Any],
    session: SessionDependency,
    current_user: CurrentUser,
) -> dict[str, Any]:
    _require_teacher(current_user)
    owner_id = current_user.id
    await _ensure_seed(session, owner_id)
    row = _meeting_from_dict(
        {
            **payload,
            "讨论状态": payload.get("讨论状态") or "待讨论",
            "创建时间": payload.get("创建时间") or _now_label(),
        },
        owner_id,
    )
    session.add(row)
    await session.commit()
    return _with_id(row)


@router.patch("/meeting/{record_id}")
async def patch_meeting(
    record_id: UUID,
    payload: dict[str, Any],
    session: SessionDependency,
    current_user: CurrentUser,
) -> dict[str, Any]:
    _require_teacher(current_user)
    row = await _get_row(session, TeacherCalibrationMeeting, record_id, current_user.id)
    _meeting_from_dict(payload, current_user.id, row)
    await session.commit()
    return _with_id(row)


@router.delete("/meeting/{record_id}", status_code=204)
async def delete_meeting(
    record_id: UUID,
    session: SessionDependency,
    current_user: CurrentUser,
) -> None:
    _require_teacher(current_user)
    row = await _get_row(session, TeacherCalibrationMeeting, record_id, current_user.id)
    await session.delete(row)
    await session.commit()


@router.put("/settings")
async def put_settings(
    payload: SettingsPayload,
    session: SessionDependency,
    current_user: CurrentUser,
) -> dict[str, Any]:
    _require_teacher(current_user)
    owner_id = current_user.id
    await _ensure_seed(session, owner_id)
    row = (await session.execute(
        select(TeacherCalibrationSetting).where(TeacherCalibrationSetting.owner_id == owner_id)
    )).scalar_one()
    _apply_setting(row, payload.payload)
    await session.commit()
    return row.to_dict()


@router.post("/clear-demo")
async def clear_demo(
    session: SessionDependency,
    current_user: CurrentUser,
) -> dict[str, Any]:
    _require_teacher(current_user)
    owner_id = current_user.id
    await _ensure_seed(session, owner_id)
    for model in (TeacherCalibrationScore, TeacherCalibrationAdjustment, TeacherCalibrationMeeting):
        await session.execute(
            delete(model).where(model.owner_id == owner_id, model.source == "演示")
        )
    setting = (await session.execute(
        select(TeacherCalibrationSetting).where(TeacherCalibrationSetting.owner_id == owner_id)
    )).scalar_one()
    setting.demo_state = "已清空"
    setting.updated_label = _now_label()
    await session.commit()
    return {"status": "ok", "settings": setting.to_dict()}
