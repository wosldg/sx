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
    TutoringMessage,
    TutoringSession,
)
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
