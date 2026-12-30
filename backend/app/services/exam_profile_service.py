"""高考考情数据服务：读取 knowledge/layer3_考点考情表.csv（当前仅新高考 II 卷 XGK-2 54 个考点）。

供 M1 出题（L3/L4 对齐考法）与 M3 教案生成（高考考情分析环节）引用。
无数据时返回空，调用方不得编造考情。
"""

from __future__ import annotations

import csv
import logging
from functools import lru_cache
from pathlib import Path
from typing import Any

logger = logging.getLogger(__name__)

BACKEND_DIR = Path(__file__).resolve().parents[2]


def _csv_path() -> Path | None:
    for base in (BACKEND_DIR.parents[2], BACKEND_DIR.parents[1]):
        candidate = base / "knowledge" / "layer3_考点考情表.csv"
        if candidate.exists():
            return candidate
    return None


@lru_cache(maxsize=1)
def _load() -> dict[str, dict[str, Any]]:
    path = _csv_path()
    if path is None:
        logger.info("未找到 layer3_考点考情表.csv，考情数据为空")
        return {}
    profiles: dict[str, dict[str, Any]] = {}
    with path.open(encoding="utf-8-sig") as fh:
        for row in csv.DictReader(fh):
            code = (row.get("point_code") or "").strip()
            if not code:
                continue
            profiles[code] = {
                "paper_code": row.get("paper_code") or "",
                "point_code": code,
                "freq": row.get("freq") or "",
                "freq_stat": row.get("freq_stat") or "",
                "appear_years": row.get("appear_years") or "",
                "typical_type": row.get("typical_type") or "",
                "typical_level": row.get("typical_level") or "",
                "exam_angle": row.get("exam_angle") or "",
                "score_avg": row.get("score_avg") or "",
            }
    return profiles


def get_profile(point_code: str) -> dict[str, Any] | None:
    return _load().get((point_code or "").strip())


def get_profiles(point_codes: list[str] | None) -> list[dict[str, Any]]:
    profiles = _load()
    return [profiles[c] for c in (point_codes or []) if c in profiles]


def _db_row_to_dict(row: Any) -> dict[str, Any]:
    return {
        "paper_code": row.paper_code or "",
        "point_code": row.point_code or "",
        "freq": row.freq or "",
        "freq_stat": row.freq_stat or "",
        "appear_years": row.appear_years or "",
        "typical_type": row.typical_type or "",
        "typical_level": row.typical_level or "",
        "exam_angle": row.exam_angle or "",
        "score_avg": row.score_avg or "",
    }


async def get_profiles_from_db(session: Any, point_codes: list[str] | None) -> list[dict[str, Any]]:
    """优先从 exam_profiles 表读取考情（t5 入 DB）；表不存在/无数据返回空列表。"""
    codes = [c for c in (point_codes or []) if c]
    if not codes:
        return []
    from sqlalchemy import select

    from app.models.curriculum import ExamProfile

    try:
        rows = (await session.scalars(select(ExamProfile).where(ExamProfile.point_code.in_(codes)))).all()
    except Exception as exc:  # noqa: BLE001
        logger.info("exam_profiles 表不可用，回退 CSV 考情：%s", exc)
        return []
    return [_db_row_to_dict(r) for r in rows]


async def format_for_prompt(
    session: Any, point_codes: list[str] | None, names: dict[str, str] | None = None
) -> str:
    """把考情拼成 prompt 文本（优先 DB，回退 CSV）；无数据返回空字符串。"""
    rows = await get_profiles_from_db(session, point_codes)
    if not rows:
        rows = get_profiles(point_codes)
    if not rows:
        return ""
    names = names or {}
    lines = []
    for p in rows:
        name = names.get(p["point_code"], "")
        lines.append(
            f"- {p['point_code']}{('（' + name + '）') if name else ''}："
            f"卷种 {p['paper_code']}，考频 {p['freq']}（{p['freq_stat']}），"
            f"出现年份 {p['appear_years']}，常见题型 {p['typical_type']}，"
            f"常见难度 {p['typical_level']}，平均分值 {p['score_avg']}，"
            f"常见考查角度：{p['exam_angle']}"
        )
    return "\n".join(lines)
