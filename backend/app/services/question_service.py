"""M1 智能出题与组卷服务（粗版）。

粗版实现：
- 出题：优先调用大模型生成，失败时回退到题库选题 / 占位模板，保证流程可跑通；
- 去重：题干归一化 + difflib 相似度（TODO 换 Milvus 向量相似度）；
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
from pathlib import Path
from typing import Any
from uuid import UUID

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import get_settings
from app.core.errors import ConflictError, NotFoundError
from app.models import ExamPaper, MathKnowledgePoint, PaperQuestion, Question

logger = logging.getLogger(__name__)

_PUNCT_RE = re.compile(r"[\s，。、；：？！,.;:?!（）()【】\[\]\"'“”‘’]")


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


async def _call_llm(prompt: str, system: str, timeout: float = 20.0) -> str | None:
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
                ]
            ),
            timeout=timeout,
        )
        return content
    except Exception as exc:  # 粗版：任何异常都回退
        logger.warning("LLM 调用失败，使用本地回退逻辑: %s", type(exc).__name__)
        return None


def _template_question(
    point_name: str, difficulty: str, question_type: str, kind: str
) -> dict:
    """占位模板题（无题库可用且大模型不可用时兜底）。"""
    return {
        "stem": f"【{kind}·{difficulty}】关于「{point_name}」的{question_type}题（占位模板，待接入模型生成）",
        "options": ["A. 选项一", "B. 选项二", "C. 选项三", "D. 选项四"] if question_type in {"单选", "多选"} else [],
        "answer": "A" if question_type in {"单选", "多选"} else "略",
        "solution": f"占位解析：围绕考点「{point_name}」按标准步骤求解。",
    }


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
    if point_codes:
        rows = (
            await session.scalars(
                select(MathKnowledgePoint).where(MathKnowledgePoint.point_code.in_(point_codes))
            )
        ).all()
        point_names = {row.point_code: row.name for row in rows}
    point_desc = "、".join(f"{code}({name})" for code, name in point_names.items()) or "高中数学综合"

    generated: list[dict] = []
    raw = await _call_llm(
        prompt=(
            f"请为高中数学「{point_desc}」生成 {count} 道{kind}题，"
            f"题型：{question_type}，难度：{difficulty}（L1基础/L2提升/L3高考仿真/L4学科竞赛），场景：{scene}。\n"
            '仅返回 JSON 数组，每项包含字段：{"stem","options","answer","solution","point_code"}。'
        ),
        system="你是高中数学命题专家，输出必须为合法 JSON，不要输出多余文字。",
    )
    if raw:
        parsed = _extract_json(raw)
        if isinstance(parsed, list):
            for item in parsed[:count]:
                if isinstance(item, dict) and item.get("stem"):
                    generated.append(
                        {
                            "stem": str(item.get("stem")),
                            "options": item.get("options") or [],
                            "answer": item.get("answer"),
                            "solution": item.get("solution"),
                            "point_code": item.get("point_code") or (point_codes[0] if point_codes else None),
                        }
                    )

    source_tag = "llm"
    if len(generated) < count:
        source_tag = "bank"
        remaining = count - len(generated)
        stmt = select(Question).where(Question.source == "bank")
        if point_codes:
            stmt = stmt.where(Question.point_code.in_(point_codes))
        if question_type:
            stmt = stmt.where(Question.question_type == question_type)
        bank_rows = (await session.scalars(stmt.limit(remaining * 3))).all()
        for row in bank_rows[:remaining]:
            generated.append(
                {
                    "stem": row.stem,
                    "options": row.options or [],
                    "answer": row.answer,
                    "solution": row.solution,
                    "point_code": row.point_code,
                }
            )

    if len(generated) < count:
        source_tag = "template"
        first_code = point_codes[0] if point_codes else None
        first_name = point_names.get(first_code or "", "高中数学综合")
        while len(generated) < count:
            item = _template_question(first_name, difficulty, question_type, kind)
            item["point_code"] = first_code
            generated.append(item)

    created: list[Question] = []
    for item in generated[:count]:
        question = Question(
            stem=item["stem"],
            options=item.get("options") or [],
            answer=item.get("answer"),
            solution=item.get("solution"),
            question_type=question_type,
            difficulty=difficulty,
            point_code=item.get("point_code"),
            source="generated",
            review_status="pending",
            dedup_hash=_stem_hash(item["stem"]),
            content=None,
            source_meta={"kind": kind, "scene": scene, "fallback": source_tag},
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


async def dedup_questions(session: AsyncSession, question_ids: list[UUID]) -> dict:
    """题干相似度去重：hash 相同或相似度 >= 0.85 视为重复。"""
    if not question_ids:
        rows = list(
            (await session.scalars(select(Question).order_by(Question.created_at.desc()).limit(200))).all()
        )
    else:
        rows = list(
            (await session.scalars(select(Question).where(Question.id.in_(question_ids)))).all()
        )

    kept: list[Question] = []
    duplicate_groups: list[list[UUID]] = []
    for row in rows:
        matched: Question | None = None
        norm = _normalize_stem(row.stem)
        for candidate in kept:
            if row.dedup_hash and row.dedup_hash == candidate.dedup_hash:
                matched = candidate
                break
            if difflib.SequenceMatcher(None, norm, _normalize_stem(candidate.stem)).ratio() >= 0.85:
                matched = candidate
                break
        if matched is None:
            kept.append(row)
        else:
            duplicate_groups.append([matched.id, row.id])
    return {"duplicate_groups": duplicate_groups, "kept_ids": [row.id for row in kept]}


_DIFFICULTY_BUNDLE: Any | None = None
_DIFFICULTY_BUNDLE_CHECKED = False


def _load_difficulty_bundle() -> Any | None:
    """加载 ml/weights/difficulty_baseline.joblib（训练脚本产物），不存在则返回 None。"""
    global _DIFFICULTY_BUNDLE, _DIFFICULTY_BUNDLE_CHECKED
    if _DIFFICULTY_BUNDLE_CHECKED:
        return _DIFFICULTY_BUNDLE
    _DIFFICULTY_BUNDLE_CHECKED = True
    weight_path = Path(__file__).resolve().parents[3] / "ml" / "weights" / "difficulty_baseline.joblib"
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


async def generate_paper(
    session: AsyncSession, payload: dict[str, Any], user_id: UUID | None = None
) -> ExamPaper:
    mode = payload.get("mode", "random")
    count = int(payload.get("question_count", 5))
    total_score = float(payload.get("total_score", 100.0))
    question_ids: list[UUID] = payload.get("question_ids") or []

    selected: list[Question] = []
    if mode == "custom":
        if not question_ids:
            raise ConflictError("no_questions", "自定义组卷需要提供题目列表")
        rows = list((await session.scalars(select(Question).where(Question.id.in_(question_ids)))).all())
        by_id = {row.id: row for row in rows}
        selected = [by_id[qid] for qid in question_ids if qid in by_id]
    else:
        stmt = select(Question).where(Question.review_status == "approved")
        point_codes = payload.get("point_codes") or []
        difficulty = payload.get("difficulty")
        if point_codes:
            stmt = stmt.where(Question.point_code.in_(point_codes))
        if difficulty:
            stmt = stmt.where(Question.difficulty == difficulty)
        rows = list((await session.scalars(stmt.limit(count * 5))).all())
        if len(rows) < count:
            # 放宽条件：从全部审核通过的题中补足
            extra = list(
                (await session.scalars(select(Question).where(Question.review_status == "approved").limit(count * 3))).all()
            )
            seen = {row.id for row in rows}
            for row in extra:
                if row.id not in seen:
                    rows.append(row)
                    seen.add(row.id)
        random.shuffle(rows)
        selected = rows[:count]

    if not selected:
        raise ConflictError("no_questions", "题库暂无可用试题，请先生成并审核通过试题")

    per_score = round(total_score / len(selected), 1)
    paper = ExamPaper(
        title=payload.get("title", "未命名试卷"),
        scene=payload.get("scene", "单元检测"),
        total_score=total_score,
        structure={
            "question_count": len(selected),
            "per_score": per_score,
            "mode": mode,
        },
        status="draft",
        created_by=user_id,
    )
    session.add(paper)
    await session.flush()
    for index, question in enumerate(selected, start=1):
        session.add(
            PaperQuestion(
                paper_id=paper.id,
                question_id=question.id,
                order_index=index,
                score=per_score,
                section=question.question_type,
            )
        )
    await session.commit()
    await session.refresh(paper)
    return paper


async def get_paper(session: AsyncSession, paper_id: UUID) -> ExamPaper:
    paper = await session.get(ExamPaper, paper_id)
    if paper is None:
        raise NotFoundError("paper_not_found", "试卷不存在")
    return paper


async def list_papers(session: AsyncSession, limit: int = 20) -> list[ExamPaper]:
    return list(
        (await session.scalars(select(ExamPaper).order_by(ExamPaper.created_at.desc()).limit(limit))).all()
    )


async def publish_paper(session: AsyncSession, paper_id: UUID) -> ExamPaper:
    paper = await get_paper(session, paper_id)
    paper.status = "published"
    await session.commit()
    await session.refresh(paper)
    return paper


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
