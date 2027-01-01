"""M1 智能出题与组卷服务（粗版）。

粗版实现：
- 出题：优先调用大模型生成，失败时回退到题库选题 / 占位模板，保证流程可跑通；
- 去重：多维度相似度查重（题干/骨架/解析/答案/选项，见 similarity_service），覆盖生成、组卷、题库查重全链路；
- 难度预测：启发式占位（TODO 接入 ml/ 训练出的难度预测模型）；
- 组卷：随机 / 自定义，导出为 Markdown 文本（TODO 换 Word/PDF）。
"""

from __future__ import annotations

import asyncio
import difflib
import hashlib
import json
import logging
import random
import re
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Callable
from uuid import UUID

from sqlalchemy import func, or_, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import get_settings
from app.core.errors import ConflictError, NotFoundError
from app.models import (
    ClassMember,
    ExamPaper,
    MathKnowledgePoint,
    MathMethod,
    PaperAssignment,
    PaperQuestion,
    Question,
    SchoolClass,
    TextbookMapping,
)
from app.services import exam_profile_service
from app.services import paper_structure_service as structure_service
from app.services import similarity_service as sim_service

logger = logging.getLogger(__name__)

_PUNCT_RE = re.compile(r"[\s，。、；：？！,.;:?!（）()【】\[\]\"'“”‘’]")

# 可进入组卷题池的来源（generated 为旧值，兼容历史数据）
POOL_SOURCES = ("bank", "ai_generated", "generated")
QUESTION_TYPE_ORDER = {"单选": 1, "多选": 2, "填空": 3, "解答": 4, "选做": 5}
DIFFICULTY_LEVELS = ["L1", "L2", "L3", "L4"]
MAX_AI_PER_PAPER = 10

EDITION_ORDER = ["PEP-A-2019", "BNU-2019", "SHJ-2019", "XXJ-2019"]
BOOK_ORDER = [
    "必修第一册",
    "必修第二册",
    "必修第三册",
    "选择性必修第一册",
    "选择性必修第二册",
    "选择性必修第三册",
]
KIND_TO_CATEGORY = {"原创": "original", "变式": "variant", "压轴": "final"}

# 简化组卷：场景模板 → 难度比例（基础:提升:仿真:竞赛）
SCENE_RATIO: dict[str, dict[str, float]] = {
    "日常练习": {"L1": 7, "L2": 3},
    "单元检测": {"L1": 5, "L2": 4, "L3": 1},
    "高考模拟": {"L1": 3, "L2": 4, "L3": 3},
    "竞赛训练": {"L1": 1, "L2": 3, "L3": 4, "L4": 2},
}
# 各难度默认分值（题型不再与难度绑定，由「题型构成 × 难度比例」交叉分配）
DEFAULT_SCORE: dict[str, float] = {"L1": 5.0, "L2": 5.0, "L3": 10.0, "L4": 12.0}
# 场景模板 → 题型构成（权重）
SCENE_TYPE_MIX: dict[str, dict[str, float]] = {
    "日常练习": {"单选": 7, "填空": 3},
    "单元检测": {"单选": 5, "填空": 4, "解答": 1},
    "高考模拟": {"单选": 3, "填空": 4, "解答": 3},
    "竞赛训练": {"单选": 1, "填空": 3, "解答": 6},
}
# 题型 × 难度默认权重：难题向单选末位+解答倾斜，基础题向单选+填空倾斜
TYPE_DIFF_WEIGHTS: dict[str, dict[str, float]] = {
    "单选": {"L1": 5, "L2": 3, "L3": 2, "L4": 1},
    "多选": {"L1": 2, "L2": 3, "L3": 4, "L4": 2},
    "填空": {"L1": 3, "L2": 4, "L3": 3, "L4": 1},
    "解答": {"L1": 1, "L2": 2, "L3": 5, "L4": 4},
}
GRID_TYPES = ["单选", "多选", "填空", "解答"]


def _largest_remainder(total: int, weights: dict[str, float]) -> dict[str, int]:
    """按权重把 total 摊成整数（最大余数法，合计严格等于 total）。"""
    weight_sum = sum(weights.values())
    if total <= 0 or weight_sum <= 0:
        return {k: 0 for k in weights}
    raw = {k: total * v / weight_sum for k, v in weights.items()}
    counts = {k: int(v) for k, v in raw.items()}
    remainder = total - sum(counts.values())
    order = sorted(raw, key=lambda k: raw[k] - int(raw[k]), reverse=True)
    for i in range(remainder):
        counts[order[i % len(order)]] += 1
    return counts


def _ipf_matrix(
    row_targets: dict[str, int],
    col_targets: dict[str, int],
    weight: Callable[[str, str], float],
) -> dict[tuple[str, str], float]:
    """迭代比例拟合：求一个矩阵使行和≈题型构成、列和≈难度比例，且贴近权重分布。"""
    rows = [r for r in row_targets if row_targets[r] > 0]
    cols = [c for c in col_targets if col_targets[c] > 0]
    if not rows or not cols:
        return {}
    mat = {(r, c): max(weight(r, c), 0.0) for r in rows for c in cols}
    # 某行/列在权重里全为 0 时给均匀支撑，保证可行
    for r in rows:
        if not any(mat[(r, c)] > 0 for c in cols):
            for c in cols:
                mat[(r, c)] = 1.0
    for c in cols:
        if not any(mat[(r, c)] > 0 for r in rows):
            for r in rows:
                mat[(r, c)] = 1.0
    for _ in range(60):
        row_err = 0.0
        for r in rows:
            s = sum(mat[(r, c)] for c in cols)
            if s > 0:
                f = row_targets[r] / s
                row_err += abs(row_targets[r] - s)
                for c in cols:
                    mat[(r, c)] *= f
        col_err = 0.0
        for c in cols:
            s = sum(mat[(r, c)] for r in rows)
            if s > 0:
                f = col_targets[c] / s
                col_err += abs(col_targets[c] - s)
                for r in rows:
                    mat[(r, c)] *= f
        if row_err < 1e-6 and col_err < 1e-6:
            break
    return mat


def _integerize_grid(
    mat: dict[tuple[str, str], float],
    row_targets: dict[str, int],
    col_targets: dict[str, int],
) -> dict[tuple[str, str], int]:
    """向下取整后按最大余数补齐，行和/列和严格等于目标。"""
    rows = [r for r in row_targets if row_targets[r] > 0]
    cols = [c for c in col_targets if col_targets[c] > 0]
    counts = {(r, c): int(mat.get((r, c), 0.0)) for r in rows for c in cols}
    row_rem = {r: row_targets[r] - sum(counts[(r, c)] for c in cols) for r in rows}
    col_rem = {c: col_targets[c] - sum(counts[(r, c)] for r in rows) for c in cols}
    cells = sorted(
        ((r, c) for r in rows for c in cols),
        key=lambda rc: mat.get(rc, 0.0) - int(mat.get(rc, 0.0)),
        reverse=True,
    )
    for rc in cells:
        if all(v <= 0 for v in row_rem.values()):
            break
        if row_rem[rc[0]] > 0 and col_rem[rc[1]] > 0:
            counts[rc] += 1
            row_rem[rc[0]] -= 1
            col_rem[rc[1]] -= 1
    return counts


def allocate_type_diff_grid(
    total: int,
    diff_counts: dict[str, int],
    type_mix: dict[str, float],
    fixed: dict[tuple[str, str], int] | None = None,
) -> dict[tuple[str, str], int]:
    """交叉分配「题型 × 难度」：行和=题型构成、列和=难度比例，格内按权重倾斜。

    fixed 为教师手工指定的格子（优先保留），其余题量在剩余配额上自动摊分。
    """
    fixed = {
        (str(t), str(d)): int(n)
        for (t, d), n in (fixed or {}).items()
        if d in DIFFICULTY_LEVELS and int(n) > 0
    }
    types = [t for t in dict.fromkeys(list(type_mix) + [t for t, _ in fixed]) if t]
    type_counts = (
        _largest_remainder(total, {t: float(w) for t, w in type_mix.items() if float(w) > 0})
        if any(float(w) > 0 for w in type_mix.values())
        else {t: 0 for t in types}
    )
    row_rem = {t: int(type_counts.get(t, 0)) for t in types}
    col_rem = {d: int(diff_counts.get(d, 0)) for d in DIFFICULTY_LEVELS}
    for (t, d), n in fixed.items():
        row_rem[t] = max(0, row_rem.get(t, 0) - n)
        col_rem[d] = max(0, col_rem.get(d, 0) - n)

    grid: dict[tuple[str, str], int] = dict(fixed)
    remaining = total - sum(fixed.values())
    if remaining > 0 and any(v > 0 for v in row_rem.values()) and any(v > 0 for v in col_rem.values()):
        mat = _ipf_matrix(
            row_rem,
            col_rem,
            lambda t, d: TYPE_DIFF_WEIGHTS.get(t, {}).get(d, 0.0),
        )
        for rc, n in _integerize_grid(mat, row_rem, col_rem).items():
            if n > 0:
                grid[rc] = grid.get(rc, 0) + n
    return grid


def build_blueprint_from_quick(payload: dict[str, Any]) -> list[dict[str, Any]]:
    """把「知识点 + 总题量 + 场景模板」自动摊成细目表。

    难度比例与题型构成相互独立：先各自摊成整数，再按「题型 × 难度」权重矩阵
    交叉分配（难题可进单选、简单题可进解答），知识点在各格内轮转均分。
    """
    point_codes = [str(c) for c in (payload.get("point_codes") or []) if str(c).strip()]
    if not point_codes:
        raise ConflictError("no_points", "请至少选择一个知识点")
    total = int(payload.get("question_count") or 10)
    scene = str(payload.get("scene") or "单元检测")
    ratio = payload.get("difficulty_ratio") or SCENE_RATIO.get(scene, SCENE_RATIO["单元检测"])
    weights = {
        k: float(v)
        for k, v in ratio.items()
        if k in DIFFICULTY_LEVELS and float(v) > 0
    }
    if not weights:
        weights = dict(SCENE_RATIO["单元检测"])
    diff_counts = _largest_remainder(total, weights)

    type_mix = {
        str(t): float(w)
        for t, w in (
            payload.get("type_mix") or SCENE_TYPE_MIX.get(scene, SCENE_TYPE_MIX["单元检测"])
        ).items()
        if float(w) > 0
    }
    fixed: dict[tuple[str, str], int] = {}
    for t, dd in (payload.get("type_diff_grid") or {}).items():
        for d, n in (dd or {}).items():
            try:
                n = int(n)
            except (TypeError, ValueError):
                continue
            if n > 0:
                fixed[(str(t), str(d))] = fixed.get((str(t), str(d)), 0) + n

    grid = allocate_type_diff_grid(total, diff_counts, type_mix, fixed)

    level_config = payload.get("level_config") or {}
    slots_map: dict[tuple[str, str, str], int] = {}
    # 知识点在所有格子间全局轮转，避免多个格子各自从第 1 个知识点开始导致覆盖集中
    point_cursor = 0
    for (qtype, difficulty), count in grid.items():
        if count <= 0:
            continue
        for _ in range(count):
            key = (point_codes[point_cursor % len(point_codes)], qtype, difficulty)
            point_cursor += 1
            slots_map[key] = slots_map.get(key, 0) + 1

    def _cell_order(key: tuple[str, str, str]) -> tuple[int, int]:
        _, qtype, difficulty = key
        return (
            GRID_TYPES.index(qtype) if qtype in GRID_TYPES else 99,
            DIFFICULTY_LEVELS.index(difficulty) if difficulty in DIFFICULTY_LEVELS else 99,
        )

    blueprint: list[dict[str, Any]] = []
    for code, qtype, difficulty in sorted(slots_map, key=lambda k: (_cell_order(k), k[0])):
        custom = level_config.get(difficulty) or {}
        score = float(custom.get("score") or DEFAULT_SCORE.get(difficulty, 5.0))
        blueprint.append(
            {
                "point_code": code,
                "difficulty": difficulty,
                "question_type": qtype,
                "count": slots_map[(code, qtype, difficulty)],
                "score": score,
            }
        )
    return blueprint


def _normalize_stem(stem: str) -> str:
    return _PUNCT_RE.sub("", stem or "").lower()


def _stem_hash(stem: str) -> str:
    return hashlib.sha1(_normalize_stem(stem).encode("utf-8")).hexdigest()


def _extract_json(text: str) -> Any | None:
    cleaned = re.sub(r"^```(?:json)?\s*|\s*```$", "", text.strip(), flags=re.IGNORECASE)
    try:
        return json.loads(cleaned)
    except Exception:
        pass
    for left, right in (("[", "]"), ("{", "}")):
        start, end = cleaned.find(left), cleaned.rfind(right)
        if start >= 0 and end > start:
            try:
                return json.loads(cleaned[start : end + 1])
            except Exception:
                continue
    return None


async def _call_llm(
    prompt: str,
    system: str,
    timeout: float = 20.0,
    max_tokens: int = 1200,
) -> str | None:
    """调用现有大模型客户端；测试环境或调用失败时返回 None。"""
    if get_settings().environment == "test":
        return None
    try:
        from app.ai.client import ProfileAIClient

        client = ProfileAIClient()
        content = await asyncio.wait_for(
            client._complete(
                [
                    {"role": "system", "content": system},
                    {"role": "user", "content": prompt},
                ],
                max_tokens=max_tokens,
            ),
            timeout=timeout,
        )
        return content
    except Exception as exc:  # 粗版：任何异常都回退
        logger.warning("LLM 调用失败，使用本地回退逻辑: %s", type(exc).__name__)
        return None


def _template_question(
    point_name: str, difficulty: str, question_type: str, kind: str, seq: int = 0
) -> dict:
    """占位模板题（无题库可用且大模型不可用时兜底）。"""
    return {
        "stem": f"【{kind}·{difficulty}】关于「{point_name}」的{question_type}题 #{seq + 1}（占位模板，待接入模型生成）",
        "options": ["A. 选项一", "B. 选项二", "C. 选项三", "D. 选项四"] if question_type in {"单选", "多选"} else [],
        "answer": "A" if question_type in {"单选", "多选"} else "略",
        "solution": f"占位解析：围绕考点「{point_name}」按标准步骤求解。",
    }


async def _filter_novel_items(
    session: AsyncSession,
    items: list[dict[str, Any]],
    *,
    question_type: str | None = None,
    point_code: str | None = None,
    threshold: float | None = None,
    extra_profiles: list[sim_service.QuestionProfile] | None = None,
    index: sim_service.BankIndex | None = None,
) -> tuple[list[dict[str, Any]], list[dict[str, Any]]]:
    """过滤与全题库/同批已保留题目重复或雷同的生成题（多维度相似度，占位题不参与）。"""
    threshold = sim_service.dedup_threshold() if threshold is None else threshold
    bank_index = index if index is not None else await sim_service.get_bank_index(session)
    kept: list[dict[str, Any]] = []
    kept_profiles: list[sim_service.QuestionProfile] = list(extra_profiles or [])
    duplicates: list[dict[str, Any]] = []
    for item in items:
        prof = sim_service.profile_from_item(
            item, question_type=question_type, point_code=point_code
        )
        if prof.placeholder:
            kept.append(item)
            kept_profiles.append(prof)
            continue
        dup = bool(bank_index.find_similar(prof, threshold=threshold, limit=1))
        if not dup:
            for kprof in kept_profiles:
                if kprof.placeholder:
                    continue
                if sim_service.is_duplicate(sim_service.similarity(prof, kprof), threshold):
                    dup = True
                    break
        if dup:
            duplicates.append(item)
        else:
            kept.append(item)
            kept_profiles.append(prof)
    return kept, duplicates


async def generate_questions(
    session: AsyncSession,
    payload: dict[str, Any],
    user_id: UUID | None = None,
) -> list[Question]:
    """生成试题并入库（review_status=pending）。"""
    point_codes: list[str] = payload.get("point_codes") or []
    difficulty: str = payload.get("difficulty", "L2")
    question_type: str = payload.get("question_type", "单选")
    count: int = int(payload.get("count", 1))
    scene: str = payload.get("scene", "日常练习")
    kind: str = payload.get("kind", "原创")

    point_names: dict[str, str] = {}
    kp_lines: list[str] = []
    if point_codes:
        rows = (
            await session.scalars(
                select(MathKnowledgePoint).where(MathKnowledgePoint.point_code.in_(point_codes))
            )
        ).all()
        point_names = {row.point_code: row.name for row in rows}
        for row in rows:
            kp_lines.append(
                f"- {row.point_code} {row.name}：{row.definition or row.standard or ''}"
                f"（课标：{row.standard or '-'}；素养：{'、'.join(row.literacy or []) or '-'}；"
                f"关键词：{'、'.join(row.keywords or []) or '-'}）"
            )
    point_desc = "、".join(f"{code}({name})" for code, name in point_names.items()) or "高中数学综合"

    method_lines: list[str] = []
    if point_codes:
        methods = (
            await session.scalars(
                select(MathMethod)
                .where(MathMethod.point_code.in_(point_codes), MathMethod.quality_flag == "ok")
                .limit(9)
            )
        ).all()
        method_lines = [
            f"- [{m.title}] {(m.description or '')[:140]}（失效提醒：{(m.fix_advice or '')[:70]}）"
            for m in methods
        ]

    exam_text = await exam_profile_service.format_for_prompt(session, point_codes, point_names)
    extra_blocks: list[str] = []
    if kp_lines:
        extra_blocks.append("【考点资料（题干与解析须严格落在这些考点内，不超纲）】\n" + "\n".join(kp_lines))
    if method_lines:
        extra_blocks.append("【解题方法参考（借鉴思路，不要照搬表述）】\n" + "\n".join(method_lines))
    if exam_text:
        extra_blocks.append(
            "【高考考情（新高考 II 卷；生成 L3 高考仿真题时题型、难度与考查角度须对齐）】\n" + exam_text
        )
    extra_text = ("\n\n" + "\n\n".join(extra_blocks)) if extra_blocks else ""

    generated: list[dict] = []
    dedup_discarded: list[str] = []
    # 生成 + 查重：与全题库/同批已保留题目多维度比对，重复或雷同（≥ 阈值）自动重新生成（最多 2 轮）
    for _round in range(2):
        need = count - len(generated)
        if need <= 0:
            break
        avoid_hint = ""
        if dedup_discarded:
            avoid_hint = (
                "\n\n【查重提醒】以下已有题目与已生成题目重复/雷同，新题必须明显不同（换情境、换条件、换设问）：\n"
                + "\n".join(f"- {s[:80]}" for s in dedup_discarded[-3:])
            )
        raw = await _call_llm(
            prompt=(
                f"请为高中数学「{point_desc}」生成 {need} 道{kind}题，"
                f"题型：{question_type}，难度：{difficulty}（L1基础/L2提升/L3高考仿真/L4学科竞赛），场景：{scene}。"
                f"{extra_text}{avoid_hint}\n"
                "答案与解析须逐步正确，公式用 LaTeX（$...$）。"
                '仅返回 JSON 数组，每项包含字段：{"stem","options","answer","solution","point_code"}。'
            ),
            system="你是高中数学命题专家，输出必须为合法 JSON，不要输出多余文字。",
            timeout=90.0,
            max_tokens=min(4000, 800 + 900 * need),
        )
        parsed = _extract_json(raw) if raw else None
        round_items: list[dict] = []
        if isinstance(parsed, list):
            for item in parsed[:need]:
                if isinstance(item, dict) and item.get("stem"):
                    round_items.append(
                        {
                            "stem": str(item.get("stem")),
                            "options": item.get("options") or [],
                            "answer": item.get("answer"),
                            "solution": item.get("solution"),
                            "point_code": item.get("point_code") or (point_codes[0] if point_codes else None),
                        }
                    )
        if not round_items:
            break
        novel, dups = await _filter_novel_items(
            session,
            round_items,
            question_type=question_type,
            point_code=point_codes[0] if point_codes else None,
        )
        generated.extend(novel)
        dedup_discarded.extend(str(d.get("stem") or "")[:120] for d in dups)
        if not dups:
            break

    source_tag = "llm"
    if len(generated) < count:
        source_tag = "bank"
        remaining = count - len(generated)
        stmt = select(Question).where(Question.source == "bank", Question.quality_flag == "ok")
        if point_codes:
            stmt = stmt.where(Question.point_code.in_(point_codes))
        if question_type:
            stmt = stmt.where(Question.question_type == question_type)
        bank_rows = list((await session.scalars(stmt.limit(remaining * 6))).all())
        used_hashes = {_stem_hash(str(it.get("stem") or "")) for it in generated}
        used_profiles = [
            sim_service.profile_from_item(it, question_type=question_type) for it in generated
        ]
        for row in _take_unique(bank_rows, remaining, used_hashes, used_profiles):
            # 回退题库时直接复用原题，不再复制成新的 generated 记录，避免重复题污染题池
            generated.append(
                {
                    "stem": row.stem,
                    "options": row.options or [],
                    "answer": row.answer,
                    "solution": row.solution,
                    "point_code": row.point_code,
                    "_existing": row,
                }
            )

    if len(generated) < count:
        source_tag = "template"
        first_code = point_codes[0] if point_codes else None
        first_name = point_names.get(first_code or "", "高中数学综合")
        while len(generated) < count:
            item = _template_question(first_name, difficulty, question_type, kind, len(generated))
            item["point_code"] = first_code
            generated.append(item)

    created: list[Question] = []
    for item in generated[:count]:
        existing = item.get("_existing")
        if existing is not None:
            created.append(existing)
            continue
        question = Question(
            stem=item["stem"],
            options=item.get("options") or [],
            answer=item.get("answer"),
            solution=item.get("solution"),
            question_type=question_type,
            difficulty=difficulty,
            point_code=item.get("point_code"),
            source="ai_generated",
            question_category=KIND_TO_CATEGORY.get(kind),
            review_status="pending",
            dedup_hash=_stem_hash(item["stem"]),
            content=None,
            source_meta={
                "kind": kind,
                "scene": scene,
                "fallback": source_tag,
                "dedup_discarded": len(dedup_discarded),
            },
            created_by=user_id,
        )
        session.add(question)
        created.append(question)
    await session.commit()
    for q in created:
        await session.refresh(q)
    return created


async def list_questions(
    session: AsyncSession,
    *,
    review_status: str | None = None,
    point_code: str | None = None,
    limit: int = 50,
) -> tuple[int, list[Question]]:
    stmt = select(Question).order_by(Question.created_at.desc()).limit(limit)
    if review_status:
        stmt = stmt.where(Question.review_status == review_status)
    if point_code:
        stmt = stmt.where(Question.point_code == point_code)
    rows = list((await session.scalars(stmt)).all())
    return len(rows), rows


async def review_question(
    session: AsyncSession, question_id: UUID, decision: str, comment: str | None = None
) -> Question:
    question = await session.get(Question, question_id)
    if question is None:
        raise NotFoundError("question_not_found", "试题不存在")
    question.review_status = "approved" if decision == "approve" else "rejected"
    question.review_comment = comment
    await session.commit()
    await session.refresh(question)
    return question


# ---------- 题目质检：大模型一审 + 人工抽检二审 ----------


async def _paper_ai_questions(session: AsyncSession, paper_id: UUID) -> list[Question]:
    """试卷内的 AI 生成题（含旧值 generated）。"""
    await get_paper(session, paper_id)
    return list(
        (
            await session.scalars(
                select(Question)
                .join(PaperQuestion, PaperQuestion.question_id == Question.id)
                .where(
                    PaperQuestion.paper_id == paper_id,
                    Question.source.in_(("ai_generated", "generated")),
                )
            )
        ).all()
    )


async def llm_review_paper(session: AsyncSession, paper_id: UUID) -> dict[str, int]:
    """大模型一审：逐题检查答案/解析/考点/格式，ok 自动通过，needs_review 留待人工抽检。"""
    questions = await _paper_ai_questions(session, paper_id)
    targets = [q for q in questions if q.llm_review_status is None]
    summary = {"reviewed": 0, "ok": 0, "needs_review": 0, "failed": 0, "approved": 0}
    if not targets:
        return summary
    codes = {q.point_code for q in targets if q.point_code}
    kp_map: dict[str, MathKnowledgePoint] = {}
    if codes:
        rows = (
            await session.scalars(
                select(MathKnowledgePoint).where(MathKnowledgePoint.point_code.in_(codes))
            )
        ).all()
        kp_map = {r.point_code: r for r in rows}
    for q in targets:
        kp = kp_map.get(q.point_code or "")
        kp_text = (
            f"{kp.point_code} {kp.name}：{(kp.definition or kp.standard or '')[:150]}"
            if kp
            else (q.point_code or "综合")
        )
        options_text = (
            "\n".join(f"{chr(65 + i)}. {opt}" for i, opt in enumerate(q.options or []))
            or "无"
        )
        raw = await _call_llm(
            prompt=(
                f"考点：{kp_text}\n"
                f"题型：{q.question_type}，难度：{q.difficulty}\n"
                f"题干：{q.stem}\n"
                f"选项：\n{options_text}\n"
                f"答案：{q.answer or '无'}\n"
                f"解析：{(q.solution or '无')[:600]}\n"
                "请检查：1) 答案是否正确；2) 解析步骤是否正确且与答案一致；"
                "3) 题目内容是否落在该考点内、不超纲；4) 公式与格式是否有明显错误。"
                '仅返回 JSON：{"verdict": "ok" 或 "needs_review", "issues": ["问题简述"]}'
            ),
            system="你是高中数学命题质检员，严格但公正，只有确实存在错误才判 needs_review。输出必须为合法 JSON。",
            timeout=60.0,
            max_tokens=500,
        )
        summary["reviewed"] += 1
        verdict, issues = "failed", []
        if raw:
            parsed = _extract_json(raw)
            if isinstance(parsed, dict) and parsed.get("verdict") in ("ok", "needs_review"):
                verdict = str(parsed["verdict"])
                issues = [str(i) for i in (parsed.get("issues") or []) if str(i).strip()][:5]
        q.llm_review_status = verdict
        if verdict == "ok":
            q.review_status = "approved"
            q.review_comment = "大模型一审通过"
            q.llm_review_comment = None
            summary["ok"] += 1
            summary["approved"] += 1
        elif verdict == "needs_review":
            q.llm_review_comment = "；".join(issues) or "大模型标记存疑"
            summary["needs_review"] += 1
        else:
            q.llm_review_comment = "大模型审核不可用，需人工复核"
            summary["failed"] += 1
    await session.commit()
    return summary


async def spot_check_sample(session: AsyncSession, paper_id: UUID, n: int = 3) -> list[Question]:
    """人工抽检抽样：优先大模型标记/未通过的题，不足时从已通过题中随机补足。"""
    n = max(1, min(int(n), 10))
    questions = await _paper_ai_questions(session, paper_id)
    flagged = [
        q
        for q in questions
        if q.llm_review_status in ("needs_review", "failed") or q.review_status != "approved"
    ]
    rest = [q for q in questions if q not in flagged]
    sample = flagged[:n]
    if len(sample) < n and rest:
        sample.extend(random.sample(rest, min(n - len(sample), len(rest))))
    return sample


async def apply_spot_check(
    session: AsyncSession, paper_id: UUID, passed: bool, comment: str | None = None
) -> dict[str, Any]:
    """抽检结论：通过 → 批量通过该卷剩余待审核 AI 题；不通过 → 保持待审核逐题人工审。"""
    await get_paper(session, paper_id)
    pending = [
        q for q in await _paper_ai_questions(session, paper_id) if q.review_status == "pending"
    ]
    approved = 0
    if passed:
        for q in pending:
            q.review_status = "approved"
            q.review_comment = (comment or "人工抽检通过，批量放行")[:300]
        approved = len(pending)
        await session.commit()
    return {
        "passed": passed,
        "approved": approved,
        "remaining_pending": 0 if passed else len(pending),
    }


async def dedup_questions(session: AsyncSession, question_ids: list[UUID]) -> dict:
    """多维度查重：题干/骨架/解析/答案/选项综合相似度 ≥ 阈值（默认 0.8）视为重复。

    - question_ids 为空：对全题库查重（倒排索引召回候选 + 精算）；
    - 传入 question_ids：仅在给定题目集合内两两查重。
    返回 duplicate_groups（[保留题, 重复题]）、kept_ids、matches（含各维度得分明细）。
    """
    threshold = sim_service.dedup_threshold()
    matches: list[dict[str, Any]] = []

    def _match(
        kept_id: UUID,
        dup_id: UUID,
        sim: dict[str, Any],
        kept_stem: str = "",
        dup_stem: str = "",
    ) -> dict[str, Any]:
        return {
            "kept_id": kept_id,
            "duplicate_id": dup_id,
            "total": float(sim.get("total") or 0.0),
            "stem": float(sim.get("stem") or 0.0),
            "skeleton": float(sim.get("skeleton") or 0.0),
            "solution": sim.get("solution"),
            "answer": sim.get("answer"),
            "options": sim.get("options"),
            "exact": bool(sim.get("exact")),
            "kept_stem": (kept_stem or "")[:160],
            "duplicate_stem": (dup_stem or "")[:160],
        }

    if question_ids:
        rows = list(
            (await session.scalars(select(Question).where(Question.id.in_(question_ids)))).all()
        )
        order = {qid: idx for idx, qid in enumerate(question_ids)}
        rows.sort(key=lambda r: order.get(r.id, len(order)))
        kept: list[Question] = []
        kept_profiles: list[sim_service.QuestionProfile] = []
        duplicate_groups: list[list[UUID]] = []
        rep_of: dict[UUID, UUID] = {}
        for row in rows:
            prof = sim_service.profile_from_question(row)
            matched_rep: UUID | None = None
            best_sim: dict[str, Any] | None = None
            if not prof.placeholder:
                for krow, kprof in zip(kept, kept_profiles):
                    sim = sim_service.similarity(prof, kprof)
                    if sim_service.is_duplicate(sim, threshold):
                        matched_rep = rep_of.get(krow.id, krow.id)
                        best_sim = sim
                        break
            if matched_rep is None:
                kept.append(row)
                kept_profiles.append(prof)
                rep_of[row.id] = row.id
            else:
                duplicate_groups.append([matched_rep, row.id])
                kept_row = next((k for k in kept if k.id == matched_rep), None)
                matches.append(
                    _match(
                        matched_rep,
                        row.id,
                        best_sim or {"total": 1.0, "exact": True},
                        kept_row.stem if kept_row else "",
                        row.stem,
                    )
                )
        return {
            "duplicate_groups": duplicate_groups,
            "kept_ids": [row.id for row in kept],
            "threshold": threshold,
            "matches": matches,
        }

    # 全题库查重（CPU 密集计算放到线程池，避免阻塞事件循环）
    rows = list(
        (
            await session.scalars(
                select(Question).order_by(Question.created_at.asc(), Question.id.asc())
            )
        ).all()
    )
    index = await sim_service.get_bank_index(session)
    kept_ids, duplicate_groups, matches = await asyncio.to_thread(
        _scan_bank_duplicates, rows, index, threshold, _match
    )
    return {
        "duplicate_groups": duplicate_groups,
        "kept_ids": kept_ids,
        "threshold": threshold,
        "matches": matches,
    }


def _scan_bank_duplicates(
    rows: list[Question],
    index: sim_service.BankIndex,
    threshold: float,
    match_builder: Callable[..., dict[str, Any]],
) -> tuple[list[UUID], list[list[UUID]], list[dict[str, Any]]]:
    """全题库查重扫描：每行用倒排索引找最相似候选，命中已处理题则并入其代表组。"""
    rep_of: dict[UUID, UUID] = {}
    groups: dict[UUID, list[UUID]] = {}
    kept_ids: list[UUID] = []
    matches: list[dict[str, Any]] = []
    stem_of = {row.id: (row.stem or "") for row in rows}
    for row in rows:
        prof = sim_service.profile_from_question(row)
        matched_rep: UUID | None = None
        best_sim: dict[str, Any] | None = None
        if not prof.placeholder:
            found = index.find_similar(
                prof, threshold=threshold, limit=3, exclude_ids={str(row.id)}
            )
            for m in found:
                cid = m.get("question_id")
                if not cid:
                    continue
                try:
                    cid_uuid = UUID(str(cid))
                except ValueError:
                    continue
                matched_rep = rep_of.get(cid_uuid, cid_uuid)
                best_sim = m
                break
        if matched_rep is None or matched_rep == row.id:
            kept_ids.append(row.id)
            rep_of[row.id] = row.id
        else:
            rep_of[row.id] = matched_rep
            groups.setdefault(matched_rep, []).append(row.id)
            matches.append(
                match_builder(
                    matched_rep,
                    row.id,
                    best_sim or {"total": 1.0, "exact": True},
                    stem_of.get(matched_rep, ""),
                    row.stem,
                )
            )
    duplicate_groups = [[rep, *members] for rep, members in groups.items()]
    return kept_ids, duplicate_groups, matches


_DIFFICULTY_BUNDLE: Any | None = None
_DIFFICULTY_BUNDLE_CHECKED = False


def _load_difficulty_bundle() -> Any | None:
    """加载 ml/weights/difficulty_baseline.joblib（训练脚本产物），不存在则返回 None。"""
    global _DIFFICULTY_BUNDLE, _DIFFICULTY_BUNDLE_CHECKED
    if _DIFFICULTY_BUNDLE_CHECKED:
        return _DIFFICULTY_BUNDLE
    _DIFFICULTY_BUNDLE_CHECKED = True
    from app.core.paths import project_root

    weight_path = project_root() / "ml" / "weights" / "difficulty_baseline.joblib"
    if not weight_path.exists():
        return None
    try:
        import joblib

        _DIFFICULTY_BUNDLE = joblib.load(weight_path)
    except Exception as exc:
        logger.warning("难度预测模型加载失败，回退启发式: %s", type(exc).__name__)
        _DIFFICULTY_BUNDLE = None
    return _DIFFICULTY_BUNDLE


def predict_difficulty_heuristic(
    stem: str, options: list[str] | None = None, solution: str | None = None
) -> dict:
    """难度预测：优先加载 ml/ 训练出的基线模型，失败时回退启发式占位。"""
    text = f"{stem or ''} {' '.join(options or [])} {solution or ''}"
    bundle = _load_difficulty_bundle()
    if bundle is not None:
        try:
            vec = bundle["vectorizer"].transform([text])
            pred = bundle["model"].predict(vec)[0]
            confidence = 0.0
            if hasattr(bundle["model"], "predict_proba"):
                proba = bundle["model"].predict_proba(vec)[0]
                confidence = round(float(max(proba)), 3)
            return {"difficulty": str(pred), "confidence": confidence, "model": "tfidf_char_lr_baseline"}
        except Exception as exc:
            logger.warning("难度预测模型推理失败，回退启发式: %s", type(exc).__name__)
    score = 0
    length = len(text)
    if length > 80:
        score += 1
    if length > 160:
        score += 2
    for kw in ("证明", "取值范围", "恒成立", "最值", "导数", "圆锥曲线", "数列", "立体几何"):
        if kw in text:
            score += 1
    if score <= 0:
        level = "L1"
    elif score <= 2:
        level = "L2"
    elif score <= 4:
        level = "L3"
    else:
        level = "L4"
    return {"difficulty": level, "confidence": 0.3, "model": "heuristic-stub"}


MAX_STRUCTURE_REPAIRS = 8


def _resolve_structure_targets(
    payload: dict[str, Any],
    blueprint: list[dict[str, Any]],
    mode: str,
    entries_count: int,
) -> dict[str, Any]:
    """推导结构校验目标：优先用教师设置（知识点范围/难度比例/题型构成/题量），否则由细目表或场景推导。"""
    scene = str(payload.get("scene") or "单元检测")
    if mode == "custom":
        return {
            "point_codes": [],
            "difficulty_ratio": None,
            "type_mix": None,
            "question_count": entries_count,
            "scene": scene,
        }
    point_codes = [str(c) for c in (payload.get("point_codes") or []) if str(c).strip()]
    if not point_codes and blueprint:
        point_codes = list(dict.fromkeys(str(s["point_code"]) for s in blueprint))

    difficulty_ratio = payload.get("difficulty_ratio")
    if not difficulty_ratio:
        if blueprint:
            diff_counts: dict[str, int] = {}
            for slot in blueprint:
                level = str(slot.get("difficulty"))
                diff_counts[level] = diff_counts.get(level, 0) + int(slot.get("count", 1))
            difficulty_ratio = diff_counts
        elif payload.get("difficulty"):
            difficulty_ratio = {str(payload["difficulty"]): 1}
        else:
            difficulty_ratio = None

    type_mix = payload.get("type_mix")
    if not type_mix and blueprint:
        type_counts: dict[str, int] = {}
        for slot in blueprint:
            qtype = str(slot.get("question_type"))
            type_counts[qtype] = type_counts.get(qtype, 0) + int(slot.get("count", 1))
        type_mix = type_counts

    # 细目表模式下细目表合计即目标题量（简化组卷的 blueprint 也是按 question_count 摊出的）
    if blueprint:
        target_count = sum(int(slot.get("count", 1)) for slot in blueprint)
    else:
        target_count = payload.get("question_count")
        if target_count is None:
            target_count = entries_count
    return {
        "point_codes": point_codes,
        "difficulty_ratio": difficulty_ratio,
        "type_mix": type_mix,
        "question_count": int(target_count) if target_count else None,
        "scene": scene,
    }


def _structure_records(entries: list[dict[str, Any]]) -> list[dict[str, Any]]:
    return [
        {
            "point_code": e["question"].point_code,
            "difficulty": e["question"].difficulty,
            "question_type": e["question"].question_type,
            "score": e["score"],
        }
        for e in entries
    ]


def _structure_counts(entries: list[dict[str, Any]], field: str) -> dict[str, int]:
    counts: dict[str, int] = {}
    for entry in entries:
        key = str(getattr(entry["question"], field) or "")
        counts[key] = counts.get(key, 0) + 1
    return counts


async def _repair_structure(
    session: AsyncSession,
    entries: list[dict[str, Any]],
    targets: dict[str, Any],
    *,
    used_ids: set[UUID],
    used_hashes: set[str],
    used_profiles: list[sim_service.QuestionProfile],
    exclude_used_by: UUID | None = None,
    max_rounds: int = 3,
    max_repairs: int = MAX_STRUCTURE_REPAIRS,
) -> list[dict[str, Any]]:
    """按结构校验结果自动补题/换题（只从目标知识点题池取题，保持卷内查重）。"""
    repairs: list[dict[str, Any]] = []
    target_points = list(
        dict.fromkeys(str(c) for c in (targets.get("point_codes") or []) if str(c).strip())
    )
    diff_target = structure_service.normalize_ratio(targets.get("difficulty_ratio"))
    type_target = structure_service.normalize_ratio(targets.get("type_mix"))
    raw_count = targets.get("question_count")
    target_count = int(raw_count) if raw_count else None
    fallback_scores = dict(DEFAULT_SCORE)

    async def _find_candidate(
        *, point_code: str, difficulty: str | None = None, question_type: str | None = None
    ) -> Question | None:
        rows = await _query_pool(
            session,
            point_code=point_code,
            difficulty=difficulty,
            question_type=question_type,
            exclude_ids=used_ids,
            exclude_used_by=exclude_used_by,
            limit=16,
        )
        picked = _take_unique(rows, 1, used_hashes, used_profiles)
        return picked[0] if picked else None

    def _imbalances(field: str, target: dict[str, float]) -> tuple[list[str], list[str]]:
        if not target or not entries:
            return [], []
        total_now = len(entries)
        return structure_service.level_imbalances(
            _structure_counts(entries, field),
            target,
            total=total_now,
            tolerance=structure_service.effective_tolerance(total_now),
        )

    for _round in range(max_rounds):
        if len(repairs) >= max_repairs:
            break
        made = 0

        # （1）知识点覆盖：为未覆盖的目标知识点补题（优先补到不足的难度）
        # 覆盖目标 = min(目标知识点数, 当前题量)：题量足够时要求每个知识点至少 1 题，
        # 题量不足时要求题目均摊到不同知识点，避免多题扎堆在同一知识点。
        actual_points = {
            str(e["question"].point_code) for e in entries if e["question"].point_code
        }
        diff_deficits, _ = _imbalances("difficulty", diff_target)
        preferred_diff = diff_deficits[0] if diff_deficits else None
        for code in target_points:
            if len(repairs) >= max_repairs:
                break
            if code in actual_points:
                continue
            covered_now = len(actual_points & set(target_points))
            expected_now = min(len(target_points), len(entries))
            if covered_now >= expected_now:
                break
            cand = await _find_candidate(point_code=code, difficulty=preferred_diff)
            if cand is None and preferred_diff:
                cand = await _find_candidate(point_code=code)
            if cand is None:
                continue
            used_ids.add(cand.id)
            entries.append(
                {
                    "question": cand,
                    "score": fallback_scores.get(cand.difficulty, 5.0),
                    "section": cand.question_type,
                }
            )
            actual_points.add(code)
            repairs.append(
                {
                    "action": "add",
                    "reason": "point_uncovered",
                    "point_code": code,
                    "question_id": str(cand.id),
                    "difficulty": cand.difficulty,
                    "question_type": cand.question_type,
                }
            )
            made += 1

        # （2）难度失衡：用富余难度题替换不足难度题（同知识点优先，保持知识点覆盖）
        if diff_target and entries and len(repairs) < max_repairs:
            deficits, _ = _imbalances("difficulty", diff_target)
            for deficit in deficits:
                while len(repairs) < max_repairs:
                    cur_deficits, cur_excesses = _imbalances("difficulty", diff_target)
                    if deficit not in cur_deficits or not cur_excesses:
                        break
                    replaced = False
                    for idx, entry in enumerate(entries):
                        q = entry["question"]
                        if str(q.difficulty) not in cur_excesses:
                            continue
                        point = str(q.point_code or "")
                        if not point:
                            continue
                        cand = await _find_candidate(
                            point_code=point, difficulty=deficit, question_type=q.question_type
                        )
                        if cand is None:
                            cand = await _find_candidate(point_code=point, difficulty=deficit)
                        if cand is None:
                            continue
                        old = entries.pop(idx)
                        used_ids.add(cand.id)
                        entries.append(
                            {"question": cand, "score": old["score"], "section": cand.question_type}
                        )
                        repairs.append(
                            {
                                "action": "replace",
                                "reason": "difficulty",
                                "point_code": point,
                                "from_question_id": str(q.id),
                                "to_question_id": str(cand.id),
                                "from_difficulty": q.difficulty,
                                "to_difficulty": cand.difficulty,
                            }
                        )
                        made += 1
                        replaced = True
                        break
                    if not replaced:
                        break

        # （3）题型失衡：同知识点换题型（优先保持难度不变）
        if type_target and entries and len(repairs) < max_repairs:
            deficits, _ = _imbalances("question_type", type_target)
            for deficit in deficits:
                while len(repairs) < max_repairs:
                    cur_deficits, cur_excesses = _imbalances("question_type", type_target)
                    if deficit not in cur_deficits or not cur_excesses:
                        break
                    replaced = False
                    for idx, entry in enumerate(entries):
                        q = entry["question"]
                        if str(q.question_type) not in cur_excesses:
                            continue
                        point = str(q.point_code or "")
                        if not point:
                            continue
                        cand = await _find_candidate(
                            point_code=point, difficulty=q.difficulty, question_type=deficit
                        )
                        if cand is None:
                            cand = await _find_candidate(point_code=point, question_type=deficit)
                        if cand is None:
                            continue
                        old = entries.pop(idx)
                        used_ids.add(cand.id)
                        entries.append(
                            {"question": cand, "score": old["score"], "section": cand.question_type}
                        )
                        repairs.append(
                            {
                                "action": "replace",
                                "reason": "question_type",
                                "point_code": point,
                                "from_question_id": str(q.id),
                                "to_question_id": str(cand.id),
                                "from_type": q.question_type,
                                "to_type": cand.question_type,
                            }
                        )
                        made += 1
                        replaced = True
                        break
                    if not replaced:
                        break

        # （4）题量不足：从目标知识点继续补题
        if target_count and len(entries) < target_count and len(repairs) < max_repairs:
            missing = min(target_count - len(entries), max_repairs - len(repairs))
            search_points = target_points or list(
                dict.fromkeys(
                    str(e["question"].point_code)
                    for e in entries
                    if e["question"].point_code
                )
            )
            diff_deficits, _ = _imbalances("difficulty", diff_target)
            type_deficits, _ = _imbalances("question_type", type_target)
            for i in range(missing):
                cand: Question | None = None
                for point in search_points:
                    cand = await _find_candidate(
                        point_code=point,
                        difficulty=diff_deficits[i % len(diff_deficits)]
                        if diff_deficits
                        else None,
                        question_type=type_deficits[i % len(type_deficits)]
                        if type_deficits
                        else None,
                    )
                    if cand is None:
                        cand = await _find_candidate(point_code=point)
                    if cand is not None:
                        break
                if cand is None:
                    break
                used_ids.add(cand.id)
                entries.append(
                    {
                        "question": cand,
                        "score": fallback_scores.get(cand.difficulty, 5.0),
                        "section": cand.question_type,
                    }
                )
                repairs.append(
                    {
                        "action": "add",
                        "reason": "question_count_short",
                        "point_code": cand.point_code,
                        "question_id": str(cand.id),
                        "difficulty": cand.difficulty,
                        "question_type": cand.question_type,
                    }
                )
                made += 1

        if made == 0:
            break
    return repairs


async def generate_paper(
    session: AsyncSession,
    payload: dict[str, Any],
    user_id: UUID | None = None,
    progress: dict[str, Any] | None = None,
) -> ExamPaper:
    """组卷：细目表（blueprint）/ 随机（random）/ 自定义（custom）。

    细目表模式按「知识点 × 难度 × 题型」精确匹配题池，不足格按来源模式处理：
    - fast（极速）：只用题库，缺口写入 fill_report；
    - hybrid（混合）：缺口由 AI 生成 pending 题（入卷待审核），AI 不可用则按降级顺序补位；
    - new（新题）：优先 AI 生成，AI 不可用回落题库。
    """
    mode = payload.get("mode", "random")
    blueprint = payload.get("blueprint") or []
    source_mode = payload.get("source_mode") or "hybrid"
    total_score_in = float(payload.get("total_score", 100.0))
    if blueprint:
        mode = "blueprint"

    entries: list[dict[str, Any]] = []  # {question, score, section}
    structure_extra: dict[str, Any] = {}

    if mode == "custom":
        question_ids: list[UUID] = payload.get("question_ids") or []
        if not question_ids:
            raise ConflictError("no_questions", "自定义组卷需要提供题目列表")
        rows = list((await session.scalars(select(Question).where(Question.id.in_(question_ids)))).all())
        by_id = {row.id: row for row in rows}
        selected = [by_id[qid] for qid in question_ids if qid in by_id]
        if not selected:
            raise ConflictError("no_questions", "所选试题不存在")
        per_score = round(total_score_in / len(selected), 1)
        entries = [{"question": q, "score": per_score, "section": q.question_type} for q in selected]
        structure_extra = {"mode": "custom", "per_score": per_score}
    elif mode == "blueprint":
        used_ids: set[UUID] = set()
        used_hashes: set[str] = set()
        used_profiles: list[sim_service.QuestionProfile] = []
        total_slots = len(blueprint)
        if progress is not None:
            progress["total"] = total_slots
            progress["done"] = 0
        ai_budget = (
            sum(max(0, int(s.get("count", 1))) for s in blueprint)
            if source_mode == "new"
            else MAX_AI_PER_PAPER
        )
        fill_report: list[dict[str, Any]] = []
        pending_ai: list[str] = []

        # new 模式（AI 优先）：先并行调用大模型生成各格题目，再落库组卷
        ai_items_by_slot: dict[int, list[dict[str, Any]]] = {}
        if source_mode == "new":
            point_codes_needed = {str(s["point_code"]) for s in blueprint}
            kp_rows = list(
                (
                    await session.scalars(
                        select(MathKnowledgePoint).where(
                            MathKnowledgePoint.point_code.in_(point_codes_needed)
                        )
                    )
                ).all()
            )
            kp_map = {kp.point_code: kp for kp in kp_rows}
            semaphore = asyncio.Semaphore(4)
            ai_tasks: list[Any] = []
            bank_index = await sim_service.get_bank_index(session)

            async def _gen_slot_items(idx: int, slot: dict[str, Any], want: int) -> None:
                kp = kp_map.get(str(slot["point_code"]))
                point_name = kp.name if kp else str(slot["point_code"])
                definition = ((kp.definition or kp.standard or "") if kp else "")[:200]
                slot_type = str(slot["question_type"])
                slot_point = str(slot["point_code"])
                async with semaphore:
                    novel: list[dict[str, Any]] = []
                    for _round in range(2):
                        need = want - len(novel)
                        if need <= 0:
                            break
                        items = await _ai_generate_items(
                            point_code=slot_point,
                            point_name=point_name,
                            definition=definition,
                            difficulty=str(slot["difficulty"]),
                            question_type=slot_type,
                            count=need,
                        )
                        if not items:
                            break
                        kept_items, dups = await _filter_novel_items(
                            session,
                            items,
                            question_type=slot_type,
                            point_code=slot_point,
                            index=bank_index,
                            extra_profiles=[
                                sim_service.profile_from_item(
                                    it, question_type=slot_type, point_code=slot_point
                                )
                                for it in novel
                            ],
                        )
                        novel.extend(kept_items)
                        if not dups:
                            break
                ai_items_by_slot[idx] = novel[:want]

            for idx, slot in enumerate(blueprint):
                want = max(0, int(slot.get("count", 1)))
                if want > 0 and ai_budget > 0:
                    take = min(want, ai_budget)
                    ai_budget -= take
                    ai_tasks.append(_gen_slot_items(idx, slot, take))
            if ai_tasks:
                await asyncio.gather(*ai_tasks)

        for idx, slot in enumerate(blueprint):
            want = int(slot.get("count", 1))
            score = float(slot.get("score", 5.0))
            point_code = str(slot["point_code"])
            difficulty = str(slot["difficulty"])
            qtype = str(slot["question_type"])
            chosen: list[Question] = []

            # new 模式：使用预生成的 AI 题目（落库为 pending，待审核）
            if source_mode == "new" and idx in ai_items_by_slot:
                items = ai_items_by_slot[idx][:want]
                created = await _create_ai_questions(
                    session,
                    point_code=point_code,
                    difficulty=difficulty,
                    question_type=qtype,
                    items=items,
                    user_id=user_id,
                )
                chosen.extend(_take_unique(created, want, used_hashes, used_profiles))

            # 题库精确匹配（new 模式作为兜底；fast/hybrid 作为首选）
            if len(chosen) < want:
                rows = await _query_pool(
                    session,
                    point_code=point_code,
                    difficulty=difficulty,
                    question_type=qtype,
                    exclude_ids=used_ids,
                    exclude_used_by=user_id if source_mode == "new" else None,
                    limit=max(want * 6, 12),
                )
                chosen.extend(_take_unique(rows, want - len(chosen), used_hashes, used_profiles))

            # hybrid：缺口由 AI 生成（pending，入卷待审核）
            if len(chosen) < want and source_mode == "hybrid" and ai_budget > 0:
                missing = min(want - len(chosen), ai_budget)
                ai_rows = await _ai_generate_slot(
                    session,
                    {"point_code": point_code, "difficulty": difficulty, "question_type": qtype},
                    missing,
                    user_id,
                )
                got = _take_unique(ai_rows, missing, used_hashes, used_profiles)
                chosen.extend(got)
                ai_budget -= len(got)

            # 仍不足：降级顺序（同考点同难度换题型 → 同考点相邻难度）
            if len(chosen) < want and source_mode != "fast":
                chosen.extend(
                    await _fallback_fill(
                        session,
                        point_code=point_code,
                        difficulty=difficulty,
                        question_type=qtype,
                        need=want - len(chosen),
                        used_ids=used_ids | {q.id for q in chosen},
                        used_hashes=used_hashes,
                        exclude_used_by=user_id if source_mode == "new" else None,
                        used_profiles=used_profiles,
                    )
                )

            for q in chosen:
                used_ids.add(q.id)
                entries.append({"question": q, "score": score, "section": qtype})
                if q.review_status != "approved":
                    pending_ai.append(str(q.id))
            fill_report.append(
                {
                    "point_code": point_code,
                    "difficulty": difficulty,
                    "question_type": qtype,
                    "requested": want,
                    "selected": len(chosen),
                    "missing": max(0, want - len(chosen)),
                    "score": score,
                }
            )
            if progress is not None:
                progress["done"] = idx + 1

        if not entries:
            raise ConflictError(
                "no_questions", "按当前细目表未抽到可用试题，请调整知识点/难度/题型或改用混合组卷"
            )
        structure_extra = {
            "source_mode": source_mode,
            "blueprint": blueprint,
            "fill_report": fill_report,
            "pending_ai": pending_ai,
        }
    else:
        # 兼容旧随机组卷（含旧请求体 {title, question_count}）
        count = int(payload.get("question_count", 5))
        stmt = select(Question).where(*_pool_conditions())
        point_codes = payload.get("point_codes") or []
        difficulty = payload.get("difficulty")
        if point_codes:
            stmt = stmt.where(Question.point_code.in_(point_codes))
        if difficulty:
            stmt = stmt.where(Question.difficulty == difficulty)
        rows = list((await session.scalars(stmt.limit(count * 5))).all())
        if len(rows) < count:
            extra = list(
                (await session.scalars(select(Question).where(*_pool_conditions()).limit(count * 3))).all()
            )
            seen = {row.id for row in rows}
            for row in extra:
                if row.id not in seen:
                    rows.append(row)
                    seen.add(row.id)
        random.shuffle(rows)
        # 卷内查重：排除题干 hash 相同与多维度高度相似的雷同题
        selected = _take_unique(rows, count, set(), [])
        if not selected:
            raise ConflictError("no_questions", "题库暂无可用试题，请先生成并审核通过试题")
        per_score = round(total_score_in / len(selected), 1)
        entries = [{"question": q, "score": per_score, "section": q.question_type} for q in selected]
        structure_extra = {"mode": "random", "per_score": per_score, "source_mode": source_mode}

    # 组卷完成后自动校验试卷结构（知识点覆盖率/难度占比/题型题量），不达标时自动补题、换题
    structure_targets = _resolve_structure_targets(payload, blueprint, mode, len(entries))
    repairs: list[dict[str, Any]] = []
    if mode != "custom":
        if mode == "random":
            used_ids = {e["question"].id for e in entries}
            used_hashes = {
                e["question"].dedup_hash or _stem_hash(e["question"].stem) for e in entries
            }
            used_profiles = [sim_service.profile_from_question(e["question"]) for e in entries]
        repairs = await _repair_structure(
            session,
            entries,
            structure_targets,
            used_ids=used_ids,
            used_hashes=used_hashes,
            used_profiles=used_profiles,
            exclude_used_by=user_id if mode == "blueprint" and source_mode == "new" else None,
        )
        if mode == "random":
            per_score = round(total_score_in / len(entries), 1)
            for entry in entries:
                entry["score"] = per_score
            structure_extra["per_score"] = per_score
    entries.sort(key=lambda e: QUESTION_TYPE_ORDER.get(e["question"].question_type, 9))
    structure_check = structure_service.evaluate_structure(
        _structure_records(entries), structure_targets
    )
    structure_check["repaired"] = len(repairs)
    structure_check["repairs"] = repairs
    structure_extra["structure_targets"] = structure_targets
    structure_extra["structure_check"] = structure_check
    if mode == "blueprint":
        structure_extra["pending_ai"] = [
            str(e["question"].id)
            for e in entries
            if e["question"].review_status != "approved"
        ]

    total_score = (
        round(sum(e["score"] for e in entries), 1) if mode == "blueprint" else total_score_in
    )
    paper = ExamPaper(
        title=payload.get("title", "未命名试卷"),
        scene=payload.get("scene", "单元检测"),
        total_score=total_score,
        structure={"question_count": len(entries), "mode": mode, **structure_extra},
        status="draft",
        created_by=user_id,
    )
    session.add(paper)
    await session.flush()
    for index, entry in enumerate(entries, start=1):
        session.add(
            PaperQuestion(
                paper_id=paper.id,
                question_id=entry["question"].id,
                order_index=index,
                score=entry["score"],
                section=entry["section"],
            )
        )
    await session.commit()
    await session.refresh(paper)
    return paper


def _pool_conditions() -> list[Any]:
    """组卷题池条件：审核通过 + 质检通过 + 来源在题池内。"""
    return [
        Question.review_status == "approved",
        Question.quality_flag == "ok",
        Question.source.in_(POOL_SOURCES),
    ]


async def _query_pool(
    session: AsyncSession,
    *,
    point_code: str | None = None,
    difficulty: str | None = None,
    question_type: str | None = None,
    exclude_ids: set[UUID] | None = None,
    exclude_used_by: UUID | None = None,
    limit: int = 20,
) -> list[Question]:
    stmt = select(Question).where(*_pool_conditions())
    if point_code:
        stmt = stmt.where(Question.point_code == point_code)
    if difficulty:
        stmt = stmt.where(Question.difficulty == difficulty)
    if question_type:
        stmt = stmt.where(Question.question_type == question_type)
    if exclude_ids:
        stmt = stmt.where(Question.id.notin_(exclude_ids))
    # 优先排除该教师历史试卷已用过的题，避免反复组卷撞题；无可用题时再放宽
    if exclude_used_by is not None:
        used_subq = (
            select(PaperQuestion.question_id)
            .join(ExamPaper, ExamPaper.id == PaperQuestion.paper_id)
            .where(ExamPaper.created_by == exclude_used_by)
        )
        fresh = list((await session.scalars(stmt.where(Question.id.notin_(used_subq)).limit(limit))).all())
        if fresh:
            random.shuffle(fresh)
            return fresh
    rows = list((await session.scalars(stmt.limit(limit))).all())
    random.shuffle(rows)
    return rows


def _take_unique(
    rows: list[Question],
    want: int,
    used_hashes: set[str],
    used_profiles: list[sim_service.QuestionProfile] | None = None,
    threshold: float | None = None,
) -> list[Question]:
    """按题干 hash + 多维度相似度去重取题，避免同一试卷出现重复/雷同题。"""
    chosen: list[Question] = []
    threshold = sim_service.dedup_threshold() if threshold is None else threshold
    for row in rows:
        if len(chosen) >= want:
            break
        h = row.dedup_hash or _stem_hash(row.stem)
        if h in used_hashes:
            continue
        prof = sim_service.profile_from_question(row)
        if used_profiles and not prof.placeholder:
            if any(
                sim_service.is_duplicate(sim_service.similarity(prof, up), threshold)
                for up in used_profiles
                if not up.placeholder
            ):
                continue
        used_hashes.add(h)
        chosen.append(row)
        if used_profiles is not None:
            used_profiles.append(prof)
    return chosen


async def _fallback_fill(
    session: AsyncSession,
    *,
    point_code: str,
    difficulty: str,
    question_type: str,
    need: int,
    used_ids: set[UUID],
    used_hashes: set[str],
    exclude_used_by: UUID | None = None,
    used_profiles: list[sim_service.QuestionProfile] | None = None,
) -> list[Question]:
    """降级补位：同考点同难度换题型 → 同考点相邻难度（不跨知识点）。"""
    if need <= 0:
        return []
    picked: list[Question] = []
    rows = await _query_pool(
        session,
        point_code=point_code,
        difficulty=difficulty,
        exclude_ids=used_ids,
        exclude_used_by=exclude_used_by,
        limit=need * 6 + 6,
    )
    rows = [r for r in rows if r.question_type != question_type]
    picked.extend(_take_unique(rows, need, used_hashes, used_profiles))
    if len(picked) < need:
        idx = DIFFICULTY_LEVELS.index(difficulty) if difficulty in DIFFICULTY_LEVELS else 0
        adjacent = sorted(
            [lv for lv in DIFFICULTY_LEVELS if lv != difficulty],
            key=lambda lv: abs(DIFFICULTY_LEVELS.index(lv) - idx),
        )
        for lv in adjacent:
            if len(picked) >= need:
                break
            exclude = used_ids | {p.id for p in picked}
            rows = await _query_pool(
                session,
                point_code=point_code,
                difficulty=lv,
                exclude_ids=exclude,
                exclude_used_by=exclude_used_by,
                limit=need * 6 + 6,
            )
            picked.extend(_take_unique(rows, need - len(picked), used_hashes, used_profiles))
    return picked


async def _ai_generate_items(
    *,
    point_code: str,
    point_name: str,
    definition: str,
    difficulty: str,
    question_type: str,
    count: int,
) -> list[dict[str, Any]]:
    """调用大模型生成题目原始 JSON（每批最多 5 题），不落库。"""
    if count <= 0:
        return []
    items: list[dict[str, Any]] = []
    remaining = count
    while remaining > 0:
        batch = min(remaining, 5)
        raw = await _call_llm(
            prompt=(
                f"请为高中数学考点「{point_code}({point_name})」生成 {batch} 道{difficulty}难度"
                f"（L1基础/L2提升/L3高考仿真/L4学科竞赛）的{question_type}题。"
                f"考点说明：{definition}。答案与解析须逐步正确，公式用 LaTeX（$...$）。"
                "题目须为原创，避免与常见教材原题雷同。"
                '仅返回 JSON 数组，每项包含字段：{"stem","options","answer","solution"}。'
            ),
            system="你是高中数学命题专家，输出必须为合法 JSON，不要输出多余文字。",
            timeout=90.0,
            max_tokens=min(4000, 800 + 900 * batch),
        )
        remaining -= batch
        if not raw:
            break
        parsed = _extract_json(raw)
        if not isinstance(parsed, list):
            continue
        for item in parsed[:batch]:
            if isinstance(item, dict) and item.get("stem"):
                items.append(item)
    return items


async def _create_ai_questions(
    session: AsyncSession,
    *,
    point_code: str,
    difficulty: str,
    question_type: str,
    items: list[dict[str, Any]],
    user_id: UUID | None,
) -> list[Question]:
    """把 AI 生成的题目落库（pending），先做多维度查重（与题库/同批雷同则丢弃）再做题干 hash 去重。"""
    if not items:
        return []
    items, _dups = await _filter_novel_items(
        session, items, question_type=question_type, point_code=point_code
    )
    if not items:
        return []
    hashes = {_stem_hash(str(item["stem"])) for item in items}
    existing = set(
        (
            await session.scalars(
                select(Question.dedup_hash).where(Question.dedup_hash.in_(hashes))
            )
        ).all()
    )
    created: list[Question] = []
    for item in items:
        stem = str(item["stem"])
        h = _stem_hash(stem)
        if h in existing:
            continue
        existing.add(h)
        question = Question(
            stem=stem,
            options=item.get("options") or [],
            answer=item.get("answer"),
            solution=item.get("solution"),
            question_type=question_type,
            difficulty=difficulty,
            point_code=point_code,
            source="ai_generated",
            question_category="original",
            review_status="pending",
            dedup_hash=h,
            quality_flag="ok",
            source_meta={
                "generated_for": "paper",
                "point_code": point_code,
                "difficulty": difficulty,
                "question_type": question_type,
            },
            created_by=user_id,
        )
        session.add(question)
        created.append(question)
    await session.flush()
    return created


async def _ai_generate_slot(
    session: AsyncSession,
    slot: dict[str, str],
    count: int,
    user_id: UUID | None,
) -> list[Question]:
    """按细目表格子调用大模型生成 pending 试题（source=ai_generated），失败返回 []。"""
    if count <= 0:
        return []
    point_code = slot["point_code"]
    difficulty = slot["difficulty"]
    question_type = slot["question_type"]
    kp = (
        await session.scalars(
            select(MathKnowledgePoint).where(MathKnowledgePoint.point_code == point_code).limit(1)
        )
    ).first()
    point_name = kp.name if kp else point_code
    definition = ((kp.definition or kp.standard or "") if kp else "")[:200]
    created: list[Question] = []
    # 生成 → 查重落库；若因雷同被丢弃则再生成补充（最多 2 轮）
    for _round in range(2):
        need = count - len(created)
        if need <= 0:
            break
        items = await _ai_generate_items(
            point_code=point_code,
            point_name=point_name,
            definition=definition,
            difficulty=difficulty,
            question_type=question_type,
            count=need,
        )
        if not items:
            break
        got = await _create_ai_questions(
            session,
            point_code=point_code,
            difficulty=difficulty,
            question_type=question_type,
            items=items,
            user_id=user_id,
        )
        created.extend(got)
        if len(got) >= len(items):
            break
    return created[:count]


async def list_knowledge_points(
    session: AsyncSession,
    *,
    q: str | None = None,
    theme: str | None = None,
    edition: str | None = None,
    book: str | None = None,
    chapter: str | None = None,
    limit: int = 500,
) -> list[dict[str, Any]]:
    """知识点列表 + 各难度×题型可用库存（供选择器与细目表库存显示）。"""
    stmt = select(MathKnowledgePoint).where(MathKnowledgePoint.status == "active")
    if q:
        pattern = f"%{q.strip()}%"
        stmt = stmt.where(
            or_(
                MathKnowledgePoint.name.ilike(pattern),
                MathKnowledgePoint.point_code.ilike(pattern),
            )
        )
    if theme:
        stmt = stmt.where(MathKnowledgePoint.theme == theme)
    if edition:
        stmt = stmt.join(
            TextbookMapping, TextbookMapping.point_code == MathKnowledgePoint.point_code
        ).where(TextbookMapping.edition == edition)
        if book:
            stmt = stmt.where(TextbookMapping.book == book)
        if chapter:
            stmt = stmt.where(TextbookMapping.chapter == chapter)
    rows = list((await session.scalars(stmt.order_by(MathKnowledgePoint.point_code).limit(limit))).all())
    codes = [row.point_code for row in rows]

    stock_map: dict[tuple[str, str, str], int] = {}
    if codes:
        res = await session.execute(
            select(
                Question.point_code,
                Question.difficulty,
                Question.question_type,
                func.count(),
            )
            .where(*_pool_conditions(), Question.point_code.in_(codes))
            .group_by(Question.point_code, Question.difficulty, Question.question_type)
        )
        for code, diff, qtype, cnt in res.all():
            stock_map[(code, diff, qtype)] = int(cnt)

    mapping_map: dict[str, TextbookMapping] = {}
    if edition and codes:
        mappings = (
            await session.scalars(
                select(TextbookMapping).where(
                    TextbookMapping.edition == edition,
                    TextbookMapping.point_code.in_(codes),
                )
            )
        ).all()
        mapping_map = {m.point_code: m for m in mappings}

    items: list[dict[str, Any]] = []
    for row in rows:
        nested: dict[str, dict[str, int]] = {}
        total = 0
        for (code, diff, qtype), cnt in stock_map.items():
            if code == row.point_code:
                nested.setdefault(diff, {})[qtype] = cnt
                total += cnt
        m = mapping_map.get(row.point_code)
        items.append(
            {
                "point_code": row.point_code,
                "name": row.name,
                "theme": row.theme,
                "level": row.level,
                "book": m.book if m else None,
                "chapter": m.chapter if m else None,
                "section": m.section if m else None,
                "stock": nested,
                "stock_total": total,
            }
        )
    return items


async def get_textbook_tree(
    session: AsyncSession, edition: str | None = None
) -> dict[str, Any]:
    """教材三级树：版本 → 册 → 章 → 节 → 考点（由 textbook_mappings 派生）。"""
    mappings = list(
        (await session.scalars(select(TextbookMapping).order_by(TextbookMapping.order_index))).all()
    )
    edition_names = {m.edition: m.edition_name for m in mappings}
    editions = [
        {
            "code": code,
            "name": edition_names.get(code, code),
            "point_count": sum(1 for m in mappings if m.edition == code),
        }
        for code in sorted(
            edition_names,
            key=lambda c: (EDITION_ORDER.index(c) if c in EDITION_ORDER else 99, c),
        )
    ]
    selected = edition or (editions[0]["code"] if editions else None)
    if not selected:
        return {"editions": [], "edition": None, "books": []}

    rows = [m for m in mappings if m.edition == selected]
    names: dict[str, str] = {}
    if rows:
        kp_rows = (
            await session.scalars(
                select(MathKnowledgePoint).where(
                    MathKnowledgePoint.point_code.in_({m.point_code for m in rows})
                )
            )
        ).all()
        names = {kp.point_code: kp.name for kp in kp_rows}

    books_map: dict[str, dict[str, dict[str, list[dict[str, Any]]]]] = {}
    for m in sorted(
        rows, key=lambda x: (x.book, x.chapter, x.section or "", x.order_index)
    ):
        chapter_map = books_map.setdefault(m.book, {}).setdefault(m.chapter, {})
        chapter_map.setdefault(m.section or "其他", []).append(
            {
                "point_code": m.point_code,
                "name": names.get(m.point_code, m.point_code),
                "order_index": m.order_index,
                "treatment": m.treatment,
                "depth": m.depth,
            }
        )

    books: list[dict[str, Any]] = []
    chapter_min_order: dict[tuple[str, str], int] = {}
    for m in rows:
        key = (m.book, m.chapter)
        chapter_min_order[key] = min(chapter_min_order.get(key, m.order_index), m.order_index)
    for book in sorted(
        books_map, key=lambda b: (BOOK_ORDER.index(b) if b in BOOK_ORDER else 99, b)
    ):
        chapters: list[dict[str, Any]] = []
        for chapter in sorted(
            books_map[book],
            key=lambda c: (chapter_min_order.get((book, c), 9999), c),
        ):
            sections = [
                {"section": sec, "points": pts}
                for sec, pts in sorted(books_map[book][chapter].items())
            ]
            chapters.append(
                {
                    "chapter": chapter,
                    "sections": sections,
                    "point_count": sum(len(s["points"]) for s in sections),
                }
            )
        books.append(
            {
                "book": book,
                "chapters": chapters,
                "point_count": sum(c["point_count"] for c in chapters),
            }
        )
    return {"editions": editions, "edition": selected, "books": books}


async def get_paper(session: AsyncSession, paper_id: UUID) -> ExamPaper:
    paper = await session.get(ExamPaper, paper_id)
    if paper is None:
        raise NotFoundError("paper_not_found", "试卷不存在")
    return paper


async def list_papers(session: AsyncSession, limit: int = 20) -> list[ExamPaper]:
    return list(
        (await session.scalars(select(ExamPaper).order_by(ExamPaper.created_at.desc()).limit(limit))).all()
    )


async def update_paper(
    session: AsyncSession,
    paper_id: UUID,
    *,
    title: str | None = None,
    scene: str | None = None,
) -> ExamPaper:
    paper = await get_paper(session, paper_id)
    if title is not None:
        paper.title = title
    if scene is not None:
        paper.scene = scene
    await session.commit()
    await session.refresh(paper)
    return paper


async def delete_paper(session: AsyncSession, paper_id: UUID) -> None:
    paper = await get_paper(session, paper_id)
    await session.delete(paper)
    await session.commit()


async def remove_paper_item(session: AsyncSession, paper_id: UUID, question_id: UUID) -> ExamPaper:
    """从试卷中移除一道题（用于弃用待审核 AI 题）。"""
    paper = await get_paper(session, paper_id)
    row = (
        await session.scalars(
            select(PaperQuestion).where(
                PaperQuestion.paper_id == paper_id,
                PaperQuestion.question_id == question_id,
            )
        )
    ).first()
    if row is None:
        raise NotFoundError("paper_item_not_found", "试卷中不存在该试题")
    await session.delete(row)
    await session.commit()
    await session.refresh(paper)
    return paper


async def recheck_paper_structure(
    session: AsyncSession,
    paper_id: UUID,
    *,
    repair: bool = True,
) -> ExamPaper:
    """对已有试卷重新做结构校验（可按需自动补题/换题），结果写回 paper.structure。"""
    paper = await get_paper(session, paper_id)
    structure = dict(paper.structure or {})
    rows = list(
        (
            await session.scalars(
                select(PaperQuestion)
                .where(PaperQuestion.paper_id == paper.id)
                .order_by(PaperQuestion.order_index)
            )
        ).all()
    )
    question_ids = [row.question_id for row in rows]
    questions = (
        {
            q.id: q
            for q in (
                await session.scalars(select(Question).where(Question.id.in_(question_ids)))
            ).all()
        }
        if question_ids
        else {}
    )
    entries = [
        {
            "question": questions[row.question_id],
            "score": row.score,
            "section": row.section or questions[row.question_id].question_type,
        }
        for row in rows
        if row.question_id in questions
    ]
    targets = structure.get("structure_targets")
    if not isinstance(targets, dict):
        targets = _resolve_structure_targets(
            {"scene": paper.scene},
            structure.get("blueprint") or [],
            str(structure.get("mode") or "random"),
            len(entries),
        )
        targets["question_count"] = len(entries)

    before_ids = [entry["question"].id for entry in entries]
    repairs: list[dict[str, Any]] = []
    if repair and entries:
        used_ids = {entry["question"].id for entry in entries}
        used_hashes = {
            entry["question"].dedup_hash or _stem_hash(entry["question"].stem)
            for entry in entries
        }
        used_profiles = [
            sim_service.profile_from_question(entry["question"]) for entry in entries
        ]
        repairs = await _repair_structure(
            session,
            entries,
            targets,
            used_ids=used_ids,
            used_hashes=used_hashes,
            used_profiles=used_profiles,
        )
    entries.sort(key=lambda e: QUESTION_TYPE_ORDER.get(e["question"].question_type, 9))
    structure_check = structure_service.evaluate_structure(
        _structure_records(entries), targets
    )
    structure_check["repaired"] = len(repairs)
    structure_check["repairs"] = repairs
    structure["structure_targets"] = targets
    structure["structure_check"] = structure_check

    after_ids = [entry["question"].id for entry in entries]
    if after_ids != before_ids:
        for row in rows:
            await session.delete(row)
        await session.flush()
        for index, entry in enumerate(entries, start=1):
            session.add(
                PaperQuestion(
                    paper_id=paper.id,
                    question_id=entry["question"].id,
                    order_index=index,
                    score=entry["score"],
                    section=entry["section"],
                )
            )
        structure["question_count"] = len(entries)
        if structure.get("mode") == "blueprint":
            paper.total_score = round(sum(e["score"] for e in entries), 1)
        structure["pending_ai"] = [
            str(e["question"].id)
            for e in entries
            if e["question"].review_status != "approved"
        ]
    paper.structure = structure
    await session.commit()
    await session.refresh(paper)
    return paper


async def list_paper_assignments(session: AsyncSession, paper_id: UUID) -> list[dict]:
    rows = (
        await session.execute(
            select(PaperAssignment, SchoolClass)
            .join(SchoolClass, SchoolClass.id == PaperAssignment.class_id)
            .where(PaperAssignment.paper_id == paper_id)
            .order_by(SchoolClass.name)
        )
    ).all()
    return [{"class_id": row.class_id, "class_name": cls.name} for row, cls in rows]


async def publish_paper(
    session: AsyncSession,
    paper_id: UUID,
    *,
    class_ids: list[UUID] | None = None,
    user_id: UUID | None = None,
    deadline: datetime | None = None,
    sampling_ratio: float | None = None,
) -> ExamPaper:
    """发布试卷；传入 class_ids 时同步更新发放班级（不传则保留原发放记录）。

    deadline：作答截止时间，None 表示不限时间。
    sampling_ratio：按作业配置的抽样审核比例（0~1），None 表示使用全局默认。
    """
    paper = await get_paper(session, paper_id)
    paper.deadline = deadline
    rows = (
        await session.execute(
            select(PaperQuestion, Question)
            .join(Question, Question.id == PaperQuestion.question_id)
            .where(PaperQuestion.paper_id == paper.id)
        )
    ).all()
    if any(q.review_status != "approved" for _, q in rows):
        raise ConflictError(
            "pending_review", "试卷中存在待审核或已弃用的 AI 试题，请先审核后再发布"
        )
    if class_ids is not None:
        unique_ids = list(dict.fromkeys(class_ids))
        if unique_ids:
            classes = list(
                (await session.scalars(select(SchoolClass).where(SchoolClass.id.in_(unique_ids)))).all()
            )
            if len(classes) != len(unique_ids):
                raise NotFoundError("class_not_found", "所选班级不存在")
        existing = list(
            (await session.scalars(select(PaperAssignment).where(PaperAssignment.paper_id == paper.id))).all()
        )
        for row in existing:
            await session.delete(row)
        await session.flush()
        for class_id in unique_ids:
            session.add(
                PaperAssignment(
                    paper_id=paper.id,
                    class_id=class_id,
                    assigned_by=user_id,
                    sampling_ratio=sampling_ratio,
                )
            )
    elif sampling_ratio is not None:
        existing_rows = list(
            (
                await session.scalars(
                    select(PaperAssignment).where(PaperAssignment.paper_id == paper.id)
                )
            ).all()
        )
        for row in existing_rows:
            row.sampling_ratio = sampling_ratio
    paper.status = "published"
    await session.commit()
    await session.refresh(paper)
    return paper


async def _student_class_ids(session: AsyncSession, student_id: UUID) -> list[UUID]:
    return list(
        (await session.scalars(select(ClassMember.class_id).where(ClassMember.student_id == student_id))).all()
    )


def _is_expired(paper: ExamPaper, now: datetime | None = None) -> bool:
    """是否已过作答截止时间（deadline 为 None 表示不限时间）。"""
    if paper.deadline is None:
        return False
    if now is None:
        now = datetime.now(paper.deadline.tzinfo) if paper.deadline.tzinfo else datetime.now()
    return paper.deadline < now


async def list_student_papers(session: AsyncSession, student_id: UUID) -> list[ExamPaper]:
    """学生端：返回发放给该生所在班级的已发布试卷（已过截止时间的不返回）。"""
    class_ids = await _student_class_ids(session, student_id)
    if not class_ids:
        return []
    now = datetime.now(timezone.utc)
    stmt = (
        select(ExamPaper)
        .join(PaperAssignment, PaperAssignment.paper_id == ExamPaper.id)
        .where(
            PaperAssignment.class_id.in_(class_ids),
            ExamPaper.status == "published",
            or_(ExamPaper.deadline.is_(None), ExamPaper.deadline > now),
        )
        .distinct()
        .order_by(ExamPaper.created_at.desc())
    )
    return list((await session.scalars(stmt)).all())


async def get_student_paper(session: AsyncSession, paper_id: UUID, student_id: UUID) -> ExamPaper:
    paper = await get_paper(session, paper_id)
    if paper.status != "published":
        raise NotFoundError("paper_not_found", "试卷不存在或尚未发布")
    if _is_expired(paper):
        raise NotFoundError("paper_expired", "试卷已过作答截止时间")
    class_ids = await _student_class_ids(session, student_id)
    if class_ids:
        assigned = await session.scalar(
            select(PaperAssignment.id)
            .where(
                PaperAssignment.paper_id == paper.id,
                PaperAssignment.class_id.in_(class_ids),
            )
            .limit(1)
        )
        if assigned is not None:
            return paper
    raise ConflictError("paper_access_denied", "该试卷未发放给你所在的班级")


async def export_paper_text(session: AsyncSession, paper_id: UUID) -> tuple[str, str]:
    """导出试卷为 Markdown 文本（粗版；TODO 接入 python-docx 导出 Word/PDF）。"""
    paper = await get_paper(session, paper_id)
    items = list(
        (
            await session.scalars(
                select(PaperQuestion)
                .where(PaperQuestion.paper_id == paper.id)
                .order_by(PaperQuestion.order_index)
            )
        ).all()
    )
    lines: list[str] = [f"# {paper.title}", ""]
    lines.append(f"总分：{paper.total_score:g} 分　场景：{paper.scene or '—'}")
    lines.append("")
    for item in items:
        question = await session.get(Question, item.question_id)
        if question is None:
            continue
        lines.append(
            f"## {item.order_index}. [{question.question_type}·{question.difficulty}] ({item.score:g}分)"
        )
        lines.append(question.stem)
        for option in question.options or []:
            lines.append(str(option))
        lines.append("")
    lines.append("---")
    lines.append("## 参考答案与解析")
    for item in items:
        question = await session.get(Question, item.question_id)
        if question is None:
            continue
        lines.append(f"### {item.order_index}. 答案：{question.answer or '略'}")
        lines.append(question.solution or "（暂无解析）")
        lines.append("")
    filename = f"paper_{paper.id}.md"
    return filename, "\n".join(lines)


async def export_paper_docx(session: AsyncSession, paper_id: UUID) -> tuple[str, bytes]:
    """导出试卷为 Word（.docx）：试题 + 参考答案与解析，供教师保存/打印。"""
    import io

    from docx import Document
    from docx.enum.text import WD_ALIGN_PARAGRAPH
    from docx.oxml.ns import qn
    from docx.shared import Pt

    paper = await get_paper(session, paper_id)
    items = list(
        (
            await session.scalars(
                select(PaperQuestion)
                .where(PaperQuestion.paper_id == paper.id)
                .order_by(PaperQuestion.order_index)
            )
        ).all()
    )
    doc = Document()
    normal = doc.styles["Normal"]
    normal.font.name = "宋体"
    normal.font.size = Pt(11)
    normal.element.rPr.rFonts.set(qn("w:eastAsia"), "宋体")

    title = doc.add_paragraph()
    title.alignment = WD_ALIGN_PARAGRAPH.CENTER
    title_run = title.add_run(paper.title)
    title_run.bold = True
    title_run.font.size = Pt(16)

    meta_parts = [f"总分：{paper.total_score:g} 分", f"场景：{paper.scene or '—'}", f"共 {len(items)} 题"]
    duration = (paper.structure or {}).get("duration_minutes")
    if duration:
        meta_parts.append(f"答题时长：{duration} 分钟")
    meta = doc.add_paragraph("　".join(meta_parts))
    meta.alignment = WD_ALIGN_PARAGRAPH.CENTER

    doc.add_heading("一、试题", level=1)
    for item in items:
        question = await session.get(Question, item.question_id)
        if question is None:
            continue
        head = doc.add_paragraph()
        head_run = head.add_run(
            f"{item.order_index}. [{question.question_type}·{question.difficulty}]（{item.score:g}分）"
        )
        head_run.bold = True
        doc.add_paragraph(question.stem)
        for option in question.options or []:
            doc.add_paragraph(str(option))

    doc.add_page_break()
    doc.add_heading("二、参考答案与解析", level=1)
    for item in items:
        question = await session.get(Question, item.question_id)
        if question is None:
            continue
        ans = doc.add_paragraph()
        ans_run = ans.add_run(f"{item.order_index}. 答案：{question.answer or '略'}")
        ans_run.bold = True
        doc.add_paragraph(question.solution or "（暂无解析）")

    buffer = io.BytesIO()
    doc.save(buffer)
    filename = f"paper_{paper.id}.docx"
    return filename, buffer.getvalue()
