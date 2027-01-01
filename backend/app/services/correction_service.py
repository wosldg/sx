"""M2 错误诊断 / 启发式辅导 / 错题本服务（粗版）。

粗版实现：
- 诊断：优先 LLM 输出错误步骤/类型/原因，失败时启发式占位；
- 辅导：LLM 启发式提问，失败时模板引导语；
- 错题本：诊断后自动收录，支持按考点/错误类型筛选。
"""

from __future__ import annotations

import asyncio
import difflib
import json
import logging
import re
import unicodedata
from datetime import datetime, timezone
from typing import Any
from uuid import UUID

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import get_settings
from app.core.errors import NotFoundError
from app.models import (
    ErrorNotebook,
    HandwrittenSubmission,
    MathKnowledgePoint,
    MathMethod,
    PaperSubmission,
    Question,
    SubmissionQuestionGrade,
    TutoringMessage,
    TutoringSession,
)
from app.models.behavior import ErrorBook
from app.services import grading_reference
from app.services.rag_service import retrieve as rag_retrieve

logger = logging.getLogger(__name__)


async def _call_llm(messages: list[dict[str, str]], timeout: float = 20.0) -> str | None:
    if get_settings().environment == "test":
        return None
    try:
        from app.ai.client import ProfileAIClient

        client = ProfileAIClient()
        return await asyncio.wait_for(client._complete(messages), timeout=timeout)
    except Exception as exc:
        logger.warning("LLM 调用失败，使用本地回退逻辑: %s", type(exc).__name__)
        return None


def _extract_json(text: str) -> Any | None:
    cleaned = text.strip()
    if cleaned.startswith("```"):
        cleaned = cleaned.strip("`")
        if cleaned.lower().startswith("json"):
            cleaned = cleaned[4:]
    start, end = cleaned.find("{"), cleaned.rfind("}")
    if start >= 0 and end > start:
        try:
            return json.loads(cleaned[start : end + 1])
        except Exception:
            return None
    return None


async def diagnose(
    session: AsyncSession,
    payload: dict[str, Any],
    user_id: UUID | None = None,
) -> dict[str, Any]:
    submission: HandwrittenSubmission | None = None
    submission_id = payload.get("submission_id")
    if submission_id:
        submission = await session.get(HandwrittenSubmission, submission_id)
        if submission is None:
            raise NotFoundError("submission_not_found", "提交记录不存在")

    steps_text = payload.get("steps_text")
    if not steps_text and submission is not None:
        steps = submission.structured_steps or []
        if steps:
            steps_text = "\n".join(
                f"第{s.get('index', i + 1)}步：{s.get('content', '')}" for i, s in enumerate(steps)
            )
        else:
            steps_text = submission.recognized_text or ""

    point_code = payload.get("point_code") or (submission.point_code if submission else None)
    standard_solution = payload.get("standard_solution")
    if not standard_solution and point_code:
        hits = await rag_retrieve(session, point_code, top_k=1)
        if hits:
            standard_solution = hits[0].get("definition") or hits[0].get("standard")

    # 考点与方法参考（methods 仅取 quality_flag=ok；错因类型用规范 7 类 E1–E7）
    ref_lines: list[str] = []
    if point_code:
        kp = (
            await session.scalars(
                select(MathKnowledgePoint).where(MathKnowledgePoint.point_code == point_code)
            )
        ).first()
        if kp is not None:
            ref_lines.append(f"考点：{kp.point_code} {kp.name}；定义/定理：{kp.definition or '（无）'}")
            if kp.misconceptions:
                ref_lines.append("常见错误：" + "；".join(kp.misconceptions))
        methods = (
            await session.scalars(
                select(MathMethod)
                .where(MathMethod.point_code == point_code, MathMethod.quality_flag == "ok")
                .limit(4)
            )
        ).all()
        for m in methods:
            ref_lines.append(
                f"参考方法：[{m.title}] {(m.description or '')[:120]}（失效提醒：{(m.fix_advice or '')[:60]}）"
            )
    ref_text = "\n".join(ref_lines)

    errors: list[dict] = []
    weak_points: list[str] = []
    summary = ""
    if not (steps_text or "").strip():
        summary = "未提供可诊断的解题步骤，请先上传识别或补充解题过程。"
    else:
        system_content = (
            "你是高中数学错题诊断助手。对照标准解法逐步检查学生解题过程，"
            "定位错误位置与错误类型。error_type 只能取以下 7 类之一："
            "概念偏差(E1)/公式误用(E2)/运算失误(E3)/逻辑漏洞(E4)/审题遗漏(E5)/方法选错(E6)/书写规范(E7)。"
            '仅输出 JSON：{"errors":[{"step_index":1,"error_type":"...","location":"...","reason":"..."}],'
            '"weak_points":["..."],"summary":"..."}'
            "\n若学生只提供了最终答案/所选选项或批改反馈，没有演算步骤，"
            "请结合题目、标准解法/考点参考推断最可能的错因（不要仅因缺少过程就判定无法诊断）；"
            "此时 step_index 可省略，location 写「最终答案」，reason 说明错因与正确思路。"
        )
        general_ref = grading_reference.general_reference()
        rubric_ref = grading_reference.rubric_for(payload.get("question_text"))
        if general_ref:
            system_content += (
                "\n\n【解答题评分参考】以下为省级阅卷反馈整理（2024 新课标Ⅰ卷 15–19、2023 新课标Ⅰ卷 17–22，山东用卷），"
                "**不是官方评分标准**，评分口径较抽象、无精确到每步的统一标准，仅作打分参考；采分以分值节点与文字描述为准。\n"
                + general_ref
            )
        if rubric_ref:
            system_content += (
                "\n\n【本题评分要点参考（OCR 转写，个别公式可能走样，以分值节点文字描述为准）】\n" + rubric_ref
            )
        if general_ref:
            system_content += (
                "\n\n若学生解题过程为解答题，可参照评分参考判断缺失的关键得分点（写在 summary 中，"
                "表述为「参考评分要点」，不要称「官方评分标准」），不要编造精确扣分。"
            )
        raw = await _call_llm(
            [
                {"role": "system", "content": system_content},
                {
                    "role": "user",
                    "content": (
                        f"题目：{payload.get('question_text') or '（未提供）'}\n"
                        f"标准解法/考点：{standard_solution or '（未提供）'}\n"
                        f"参考方法/易错提示：\n{ref_text or '（无）'}\n"
                        f"学生解题过程：\n{steps_text}"
                    ),
                },
            ]
        )
        parsed = _extract_json(raw) if raw else None
        if isinstance(parsed, dict) and isinstance(parsed.get("errors"), list):
            errors = [e for e in parsed["errors"] if isinstance(e, dict)]
            weak_points = list(parsed.get("weak_points") or [])
            summary = str(parsed.get("summary") or "")
        else:
            # 启发式占位：与标准解法相似度过低时给出粗略提示
            if standard_solution:
                ratio = difflib.SequenceMatcher(None, steps_text, standard_solution).ratio()
                if ratio < 0.4:
                    errors = [
                        {
                            "step_index": 1,
                            "error_type": "逻辑漏洞",
                            "location": "解题过程整体",
                            "reason": "粗版启发式提示：解题过程与标准解法差异较大，请核对思路（待接入模型诊断）",
                        }
                    ]
                    weak_points = [point_code] if point_code else []
                    summary = "粗版占位诊断：疑似思路偏差，建议人工复核或等待模型接入。"
                else:
                    summary = "粗版占位诊断：未发现明显错误（启发式占位）。"
            else:
                summary = "粗版占位诊断：已收到解题步骤，待接入模型进行精细诊断。"

    diagnosis = {"errors": errors, "weak_points": weak_points, "summary": summary}

    notebook_id: UUID | None = None
    if submission is not None:
        submission.diagnosis = diagnosis
        submission.status = "diagnosed"
        if point_code:
            submission.point_code = point_code

    if user_id is not None:
        # 同一份提交重复诊断时更新已有错题记录，避免错题本堆积重复条目
        notebook = None
        if submission is not None:
            notebook = await session.scalar(
                select(ErrorNotebook).where(
                    ErrorNotebook.user_id == user_id,
                    ErrorNotebook.submission_id == submission.id,
                )
            )
        if notebook is not None:
            if payload.get("question_text"):
                notebook.question_text = payload.get("question_text")
            if point_code:
                notebook.point_code = point_code
            if errors:
                notebook.error_type = errors[0].get("error_type")
            notebook.diagnosis = diagnosis
        else:
            notebook = ErrorNotebook(
                user_id=user_id,
                submission_id=submission.id if submission is not None else None,
                question_text=payload.get("question_text"),
                point_code=point_code,
                error_type=errors[0].get("error_type") if errors else "待确认",
                diagnosis=diagnosis,
            )
            session.add(notebook)
        await session.flush()
        notebook_id = notebook.id

    await session.commit()
    return {
        "submission_id": submission.id if submission is not None else None,
        "diagnosed": bool((steps_text or "").strip()),
        "error_count": len(errors),
        "errors": errors,
        "weak_points": weak_points,
        "summary": summary,
        "notebook_id": notebook_id,
    }


async def tutor_chat(
    session: AsyncSession, payload: dict[str, Any], user_id: UUID | None = None
) -> dict[str, Any]:
    session_id = payload.get("session_id")
    tutoring: TutoringSession | None = None
    if session_id:
        tutoring = await session.get(TutoringSession, session_id)
        if tutoring is None:
            raise NotFoundError("session_not_found", "辅导会话不存在")
    if tutoring is None:
        tutoring = TutoringSession(
            user_id=user_id,
            submission_id=payload.get("submission_id"),
            summary=None,
        )
        session.add(tutoring)
        await session.flush()

    history = list(
        (
            await session.scalars(
                select(TutoringMessage)
                .where(TutoringMessage.session_id == tutoring.id)
                .order_by(TutoringMessage.created_at)
                .limit(12)
            )
        ).all()
    )

    user_message = payload["message"]
    session.add(TutoringMessage(session_id=tutoring.id, role="user", content=user_message))

    system_prompt = (
        "你是高中数学启发式辅导老师。不要直接给出完整答案，"
        "通过递进式提问、思路点拨引导学生自主梳理解题逻辑；一次只问一个关键问题。"
    )
    if payload.get("context"):
        system_prompt += f"\n当前错题上下文：{payload['context']}"

    messages = [{"role": "system", "content": system_prompt}]
    messages.extend({"role": m.role, "content": m.content} for m in history)
    messages.append({"role": "user", "content": user_message})

    answer = await _call_llm(messages)
    if not answer or not answer.strip():
        answer = (
            "先别急着看答案：你能说说这一步用到了哪个公式或定理吗？"
            "把你写下的关键一步发给我，我们一起来检查。"
        )

    session.add(TutoringMessage(session_id=tutoring.id, role="assistant", content=answer.strip()))
    await session.commit()
    return {"session_id": tutoring.id, "answer": answer.strip()}


async def resolve_notebook_question_meta(
    session: AsyncSession, rows: list[ErrorNotebook]
) -> dict[UUID, tuple[str | None, list[str]]]:
    """批量解析错题本条目对应题目的题型与选项，返回 {notebook_id: (question_type, options)}。

    优先使用关联题库题目（question_id），其次使用诊断 JSON 中记录的信息。
    """
    result: dict[UUID, tuple[str | None, list[str]]] = {}
    question_ids = {row.question_id for row in rows if row.question_id}
    question_map: dict[UUID, Question] = {}
    if question_ids:
        questions = (
            await session.scalars(select(Question).where(Question.id.in_(question_ids)))
        ).all()
        question_map = {q.id: q for q in questions}

    for row in rows:
        question_type: str | None = None
        options: list[str] = []
        question = question_map.get(row.question_id) if row.question_id else None
        if question is not None:
            question_type = question.question_type
            raw_options = question.options or []
            if isinstance(raw_options, list):
                options = [str(opt) for opt in raw_options if str(opt).strip()]
        diagnosis = dict(row.diagnosis or {})
        if not question_type:
            meta_type = diagnosis.get("question_type")
            if isinstance(meta_type, str) and meta_type.strip():
                question_type = meta_type.strip()
        if not options:
            meta_options = diagnosis.get("options")
            if isinstance(meta_options, list):
                options = [str(opt) for opt in meta_options if str(opt).strip()]
        if not question_type and len(options) >= 2:
            # 缺少题型元数据时，含选项的题目按选择题展示
            question_type = "单选"
        result[row.id] = (question_type, options)
    return result


async def resolve_notebook_student_answers(
    session: AsyncSession, user_id: UUID, rows: list[ErrorNotebook]
) -> dict[UUID, str]:
    """批量解析错题本条目对应的「学生当时作答」，返回 {notebook_id: 作答文本}。

    - 作业批改收录（question_id）：取该生最近一次提交中该题的逐题作答 `answer`；
    - 图片诊断收录（submission_id）：取识别出的 `recognized_text`。
    没有记录的条目不出现在结果里，前端据此决定导入后能否直接诊断。
    """
    result: dict[UUID, str] = {}

    question_ids = {row.question_id for row in rows if row.question_id}
    if question_ids:
        grade_rows = (
            await session.execute(
                select(SubmissionQuestionGrade.question_id, SubmissionQuestionGrade.answer)
                .join(PaperSubmission, PaperSubmission.id == SubmissionQuestionGrade.submission_id)
                .where(
                    PaperSubmission.student_id == user_id,
                    SubmissionQuestionGrade.question_id.in_(question_ids),
                )
                .order_by(SubmissionQuestionGrade.created_at.desc())
            )
        ).all()
        by_question: dict[UUID, str] = {}
        for question_id, answer in grade_rows:
            if question_id in by_question:
                continue
            text = (answer or "").strip()
            if text:
                by_question[question_id] = text
        for row in rows:
            if row.question_id and row.question_id in by_question:
                result[row.id] = by_question[row.question_id]

    submission_ids = {row.submission_id for row in rows if row.submission_id and row.id not in result}
    if submission_ids:
        subs = (
            await session.scalars(
                select(HandwrittenSubmission).where(HandwrittenSubmission.id.in_(submission_ids))
            )
        ).all()
        sub_map = {s.id: (s.recognized_text or "").strip() for s in subs}
        for row in rows:
            if row.id in result or not row.submission_id:
                continue
            text = sub_map.get(row.submission_id, "")
            if text:
                result[row.id] = text
    return result


async def list_notebook(
    session: AsyncSession,
    user_id: UUID,
    *,
    point_code: str | None = None,
    error_type: str | None = None,
    limit: int = 50,
) -> tuple[int, list[ErrorNotebook]]:
    stmt = (
        select(ErrorNotebook)
        .where(ErrorNotebook.user_id == user_id)
        .order_by(ErrorNotebook.created_at.desc())
        .limit(limit)
    )
    if point_code:
        stmt = stmt.where(ErrorNotebook.point_code == point_code)
    if error_type:
        stmt = stmt.where(ErrorNotebook.error_type == error_type)
    rows = list((await session.scalars(stmt)).all())
    return len(rows), rows


async def collect_notebook_export_items(
    session: AsyncSession,
    user_id: UUID,
    *,
    point_code: str | None = None,
    error_type: str | None = None,
    status: str = "all",
    limit: int = 500,
) -> list[dict[str, Any]]:
    """收集错题本导出数据（题型/选项/错因/答案解析/掌握状态），供 PDF / Word 导出。"""
    _, rows = await list_notebook(
        session,
        user_id,
        point_code=point_code,
        error_type=error_type,
        limit=limit,
    )
    if status == "mastered":
        rows = [row for row in rows if row.mastered]
    elif status == "pending":
        rows = [row for row in rows if not row.mastered]

    meta = await resolve_notebook_question_meta(session, rows)
    question_ids = {row.question_id for row in rows if row.question_id}
    question_map: dict[UUID, Question] = {}
    if question_ids:
        questions = (
            await session.scalars(select(Question).where(Question.id.in_(question_ids)))
        ).all()
        question_map = {q.id: q for q in questions}

    items: list[dict[str, Any]] = []
    for row in rows:
        question = question_map.get(row.question_id) if row.question_id else None
        question_type, options = meta.get(row.id, (None, []))
        diagnosis = dict(row.diagnosis or {})
        raw_errors = diagnosis.get("errors")
        errors = (
            [e for e in raw_errors if isinstance(e, dict)]
            if isinstance(raw_errors, list)
            else []
        )
        source = diagnosis.get("source")
        source_label = "作业批改收录" if source == "homework_grading" else "错题诊断收录"
        summary = row.tutoring_summary or diagnosis.get("summary") or ""
        question_text = row.question_text or (question.stem if question else "")
        items.append(
            {
                "question": str(question_text or "").strip(),
                "question_type": question_type or "",
                "options": options,
                "answer": str(question.answer or "").strip() if question else "",
                "solution": str(question.solution or "").strip() if question else "",
                "point_code": row.point_code or "",
                "error_type": row.error_type or "",
                "errors": errors,
                "summary": str(summary).strip(),
                "source_label": source_label,
                "mastered": bool(row.mastered),
                "mastered_at": row.mastered_at or "",
                "created_at": row.created_at,
            }
        )
    return items


# ─────────────────────────── 错题本「去做错题」核对与掌握标记 ───────────────────────────


def _normalize_answer(value: str) -> str:
    text = unicodedata.normalize("NFKC", str(value or "")).strip()
    text = text.replace("$", "").replace("\\", "")
    text = re.sub(r"\s+", "", text)
    return text.strip("。.；;，,")


def _parse_reference_answer(raw: str | None) -> str:
    text = str(raw or "").strip()
    if not text:
        return ""
    if text.startswith("["):
        try:
            parsed = json.loads(text)
            if isinstance(parsed, list):
                return ",".join(str(x) for x in parsed if str(x).strip())
        except Exception:
            pass
    return text.strip("[]'\" ")


def _option_letters(value: str) -> list[str] | None:
    """从选择题答案/作答中提取选项字母；非选择题返回 None。"""
    text = _normalize_answer(value)
    if not text:
        return None
    if re.fullmatch(r"[A-Da-d]+", text):
        return sorted(set(text.lower()))
    m = re.match(
        r"^(?:选|选项|答案(?:是|为)?[:：]?)?[\(（]?([A-Da-d])[\)）]?[.。、]?$",
        text,
    )
    if m:
        return [m.group(1).lower()]
    m = re.match(r"^([A-Da-d])(?:[.．、]|$)", text)
    if m:
        return [m.group(1).lower()]
    m = re.search(
        r"(?:故?选|答案(?:是|为)?[:：]?|选项)[:：]?[\(（]?([A-Da-d]+)[\)）]?",
        text,
    )
    if m:
        return sorted(set(m.group(1).lower()))
    return None


def _number_value(value: str) -> float | None:
    text = _normalize_answer(value).replace("，", ",")
    if re.fullmatch(r"[-+]?\d+(?:\.\d+)?", text):
        try:
            return float(text)
        except ValueError:
            return None
    return None


async def _judge_answer_with_llm(
    question: str,
    reference_answer: str,
    solution: str,
    student_answer: str,
) -> tuple[bool | None, str]:
    prompt = (
        "你是严谨的高中数学老师，请判断学生作答是否与参考答案等价、数学上是否正确。\n"
        "若参考答案为选择题选项字母，学生选出等价选项即算正确；若为填空题/解答题，"
        "最终答案数值、表达式或结论等价也算正确（如 1/2 与 0.5、x=1 与 1）。\n"
        f"题目：{question or '（未提供）'}\n"
        f"参考答案：{reference_answer or '（未提供，请依据题目与解析判断）'}\n"
        f"参考解析：{(solution or '（未提供）')[:1500]}\n"
        f"学生作答：{student_answer}\n"
        '仅输出 JSON：{"is_correct": true/false, "feedback": "简短中文反馈，不要直接泄题"}'
    )
    raw = await _call_llm(
        [
            {"role": "system", "content": "你只输出 JSON，不要输出额外解释。"},
            {"role": "user", "content": prompt},
        ],
        timeout=15.0,
    )
    parsed = _extract_json(raw) if raw else None
    if isinstance(parsed, dict) and "is_correct" in parsed:
        return bool(parsed.get("is_correct")), str(parsed.get("feedback") or "").strip()
    return None, ""


def _reference_from_diagnosis(diagnosis: dict[str, Any]) -> str:
    for key in ("correct_answer", "reference_answer", "standard_answer"):
        val = diagnosis.get(key)
        if val:
            return str(val)
    feedback = str(diagnosis.get("feedback") or "")
    m = re.search(
        r"正确答案\s*[:：]?\s*\[?\s*['\"]?([^'\"\]，,\s]+)",
        feedback,
    )
    return m.group(1) if m else ""


async def _resolve_reference(
    session: AsyncSession, item: ErrorNotebook | ErrorBook, source: str
) -> tuple[str, str, str]:
    """返回 (question_text, correct_answer, solution)。"""
    if source == "agent":
        return (
            item.question or "",
            _parse_reference_answer(item.correct_answer),
            "",
        )

    diagnosis = dict(item.diagnosis or {})
    question_text = item.question_text or ""
    correct_answer = _reference_from_diagnosis(diagnosis)
    solution = str(diagnosis.get("solution") or "")

    question_id = getattr(item, "question_id", None) or diagnosis.get("question_id")
    if question_id:
        try:
            question = await session.get(Question, UUID(str(question_id)))
        except (ValueError, TypeError):
            question = None
        if question is not None:
            question_text = question_text or question.stem or ""
            correct_answer = correct_answer or _parse_reference_answer(question.answer)
            solution = solution or (question.solution or "")
    return question_text, correct_answer, solution


async def check_notebook_answer(
    session: AsyncSession,
    user_id: UUID,
    *,
    source: str,
    item_id: str,
    answer_text: str,
) -> dict[str, Any]:
    """核对「去做错题」作答；回答正确时把该错题标记为已掌握。"""
    answer = (answer_text or "").strip()
    now_iso = datetime.now(timezone.utc).isoformat()

    if source == "agent":
        item = (
            await session.scalars(
                select(ErrorBook).where(
                    ErrorBook.id == item_id,
                    ErrorBook.student_id == str(user_id),
                )
            )
        ).first()
        if item is None:
            raise NotFoundError("notebook_item_not_found", "错题不存在")
    else:
        try:
            item_uuid = UUID(item_id)
        except ValueError as exc:
            raise NotFoundError("notebook_item_not_found", "错题不存在") from exc
        item = await session.get(ErrorNotebook, item_uuid)
        if item is None or item.user_id != user_id:
            raise NotFoundError("notebook_item_not_found", "错题不存在")

    question_text, correct_answer, solution = await _resolve_reference(session, item, source)

    correct = False
    feedback = ""
    reference_letters = _option_letters(correct_answer) if correct_answer else None

    # 1) 确定性比较：完全一致 / 选择题选项一致 / 数值一致
    if correct_answer:
        ref_norm = _normalize_answer(correct_answer).lower()
        ans_norm = _normalize_answer(answer).lower()
        if ref_norm and ref_norm == ans_norm:
            correct = True
        elif reference_letters is not None:
            ans_letters = _option_letters(answer)
            if ans_letters is not None:
                correct = ans_letters == reference_letters
                if not correct:
                    feedback = "所选选项与参考答案不一致，再检查一下题目条件和推导过程。"
            else:
                correct = False
        else:
            ref_num, ans_num = _number_value(correct_answer), _number_value(answer)
            if ref_num is not None and ans_num is not None:
                correct = abs(ref_num - ans_num) < 1e-6

    # 2) 非选择题或确定性比较未能判定时，交给模型做语义等价判断
    if not correct and feedback == "":
        llm_correct, llm_feedback = await _judge_answer_with_llm(
            question_text, correct_answer, solution, answer
        )
        if llm_correct is not None:
            correct = llm_correct
            feedback = llm_feedback
        elif correct_answer:
            feedback = "答案与参考答案不一致，请再检查一下解题过程。"
        else:
            feedback = "这道错题暂时缺少参考答案，无法自动核对，请补充答案后重试。"

    if correct and not feedback:
        feedback = "回答正确，已标记为已掌握。"

    if source == "agent":
        item.retry_count = (item.retry_count or 0) + 1
        if correct:
            item.last_retry_correct = 1
        await session.commit()
        mastered = bool(item.last_retry_correct)
    else:
        diagnosis = dict(item.diagnosis or {})
        practice = dict(diagnosis.get("practice") or {})
        practice.update(
            {
                "last_answer": answer[:1000],
                "last_correct": correct,
                "checked_at": now_iso,
                "attempts": int(practice.get("attempts") or 0) + 1,
            }
        )
        diagnosis["practice"] = practice
        if correct:
            diagnosis["mastered"] = True
            diagnosis["mastered_at"] = diagnosis.get("mastered_at") or now_iso
        item.diagnosis = diagnosis
        await session.commit()
        mastered = bool(diagnosis.get("mastered"))

    return {
        "correct": correct,
        "mastered": mastered,
        "feedback": feedback,
        "correct_answer": correct_answer or None,
        "solution": solution or None,
    }
