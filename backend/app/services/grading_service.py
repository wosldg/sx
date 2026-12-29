"""M2 作业批改与学情闭环服务。

流程：学生提交 → 自动批改（选择题规则 / 填空·解答 LLM / 填空图 HMER / 解答图视觉）
→ AI 二轮复核（needs_review）→ 抽样（20% 至少 1 题，needs_review 全入样）
→ 教师抽样审核 / 人工批改 → 发布 → 错题本自动收录 → 学情统计。
"""

from __future__ import annotations

import asyncio
import json
import logging
import math
import os
import statistics
from typing import Any
from uuid import UUID, uuid4

from sqlalchemy import delete, func as sa_func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import get_settings
from app.core.errors import ConflictError, NotFoundError
from app.core.database import get_session_factory
from app.models import (
    ClassMember,
    ErrorNotebook,
    ExamPaper,
    MathKnowledgePoint,
    MathMethod,
    PaperAssignment,
    PaperQuestion,
    PaperSubmission,
    Question,
    SchoolClass,
    SubmissionQuestionGrade,
    User,
)
from app.services import grading_reference
from app.services.classroom_service import ensure_class_access
from app.services import question_service

logger = logging.getLogger(__name__)

ERROR_TYPES = {"E1", "E2", "E3", "E4", "E5", "E6", "E7"}
CHOICE_TYPES = ("单选", "多选")
FILL_TYPES = ("填空",)
SOLUTION_TYPES = ("解答",)


def _sample_rate() -> float:
    try:
        return float(os.getenv("GRADING_SAMPLE_RATE", "0.2"))
    except ValueError:
        return 0.2


async def _sample_rate_for(session: AsyncSession, paper_id: UUID, class_id: UUID) -> float:
    """按作业配置的抽样比例优先，未配置时回退全局默认 GRADING_SAMPLE_RATE。"""
    ratio = await session.scalar(
        select(PaperAssignment.sampling_ratio).where(
            PaperAssignment.paper_id == paper_id,
            PaperAssignment.class_id == class_id,
        )
    )
    if ratio is not None and 0 < float(ratio) <= 1:
        return float(ratio)
    return _sample_rate()


# ---------------------------------------------------------------------------
# 学生提交
# ---------------------------------------------------------------------------

async def submit_paper(
    session: AsyncSession,
    *,
    paper_id: UUID,
    student: User,
    answers: dict[str, dict[str, Any]],
) -> PaperSubmission:
    """学生提交/重交答案（截止前覆盖原答案并重新批改）。"""
    paper = await question_service.get_student_paper(session, paper_id, student.id)
    class_id = await session.scalar(
        select(PaperAssignment.class_id)
        .where(
            PaperAssignment.paper_id == paper.id,
            PaperAssignment.class_id.in_(
                await question_service._student_class_ids(session, student.id)
            ),
        )
        .limit(1)
    )
    if class_id is None:
        raise ConflictError("paper_access_denied", "该试卷未发放给你所在的班级")

    rows = (
        await session.execute(
            select(PaperQuestion, Question)
            .join(Question, Question.id == PaperQuestion.question_id)
            .where(PaperQuestion.paper_id == paper.id)
            .order_by(PaperQuestion.order_index)
        )
    ).all()
    qmap = {str(pq.question_id): (pq, q) for pq, q in rows}
    if not qmap:
        raise NotFoundError("paper_empty", "试卷没有题目")

    cleaned: dict[str, dict[str, Any]] = {}
    for qid, ans in (answers or {}).items():
        if qid not in qmap:
            raise ConflictError("unknown_question", f"题目 {qid} 不在本卷中")
        pq, q = qmap[qid]
        text = str(ans.get("text") or "").strip()
        images = [str(p) for p in (ans.get("images") or []) if str(p).strip()][:6]
        if q.question_type in CHOICE_TYPES and images:
            raise ConflictError("choice_image_not_allowed", "选择题请用选项点选作答，不支持图片")
        if not text and not images:
            continue  # 未作答
        cleaned[qid] = {"text": text, "images": images}

    sub = await session.scalar(
        select(PaperSubmission).where(
            PaperSubmission.paper_id == paper.id,
            PaperSubmission.student_id == student.id,
        )
    )
    if sub is None:
        sub = PaperSubmission(
            paper_id=paper.id,
            class_id=class_id,
            student_id=student.id,
            answers=cleaned,
            status="submitted",
        )
        session.add(sub)
    else:
        sub.answers = cleaned
        sub.status = "submitted"
        sub.total_score = None
        sub.sampling_done = False
        await session.execute(
            delete(SubmissionQuestionGrade).where(
                SubmissionQuestionGrade.submission_id == sub.id
            )
        )
    await session.commit()
    await session.refresh(sub)
    return sub


# ---------------------------------------------------------------------------
# 自动批改
# ---------------------------------------------------------------------------

async def grade_submission_task(submission_id: str) -> None:
    """后台批改入口（独立会话，失败重试 1 次后回退 submitted 待教师重跑）。"""
    factory = get_session_factory()
    for attempt in (1, 2):
        try:
            async with factory() as session:
                await grade_submission(session, UUID(submission_id))
            return
        except Exception as exc:
            logger.exception("批改失败（第 %d 次）: %s", attempt, type(exc).__name__)
            if attempt == 2:
                try:
                    async with factory() as session:
                        sub = await session.get(PaperSubmission, UUID(submission_id))
                        if sub is not None and sub.status == "grading":
                            sub.status = "submitted"
                            await session.commit()
                except Exception:
                    logger.exception("批改失败回退状态失败")
                return
            await asyncio.sleep(2)


async def grade_submission(session: AsyncSession, submission_id: UUID) -> None:
    sub = await session.get(PaperSubmission, submission_id)
    if sub is None:
        return
    if sub.status not in ("submitted", "grading"):
        return
    sub.status = "grading"
    await session.commit()

    rows = (
        await session.execute(
            select(PaperQuestion, Question)
            .join(Question, Question.id == PaperQuestion.question_id)
            .where(PaperQuestion.paper_id == sub.paper_id)
            .order_by(PaperQuestion.order_index)
        )
    ).all()

    grades: list[SubmissionQuestionGrade] = []
    for pq, q in rows:
        ans = sub.answers.get(str(q.id)) or {}
        text = str(ans.get("text") or "")
        images = list(ans.get("images") or [])
        g = SubmissionQuestionGrade(
            id=uuid4(),  # 显式生成 ID，供抽样阶段按 ID 去重（flush 前默认值尚未生效）
            submission_id=sub.id,
            question_id=q.id,
            order_index=pq.order_index,
            full_score=pq.score,
            answer=text or None,
            answer_images=images,
            point_code=q.point_code,
            question_type=q.question_type,
        )
        if not text and not images:
            g.grade_status = "ai_graded"
            g.ai_score = 0.0
            g.ai_review = "pass"
            g.feedback = "未作答"
        elif q.question_type in CHOICE_TYPES:
            score, error_type, feedback = _grade_choice(q, text, pq.score)
            g.ai_score, g.error_type, g.feedback, g.ai_review = score, error_type, feedback, "pass"
        elif q.question_type in FILL_TYPES and images:
            await _grade_fill_image(g, q, images, pq.score)
        elif q.question_type in SOLUTION_TYPES and images:
            await _grade_solution_image(g, q, images, pq.score)
        elif q.question_type in FILL_TYPES:
            await _grade_fill_text(g, q, text, pq.score)
        else:
            await _grade_solution_text(g, q, text, pq.score)

        # 错因分类模型（M-B）：答错的非选择题用自训分类器复核/补全错误类型
        if (
            g.grade_status == "ai_graded"
            and g.ai_score is not None
            and g.ai_score < g.full_score
            and g.answer
            and q.question_type not in CHOICE_TYPES
        ):
            try:
                from app.services import error_classifier_service as ecs

                pred, conf = await asyncio.to_thread(
                    ecs.predict_error_type,
                    q.stem,
                    q.answer or "",
                    g.answer,
                    g.feedback or "",
                    q.question_type or "",
                )
            except Exception:  # noqa: BLE001
                pred, conf = None, 0.0
            if pred and conf >= 0.75:
                if not g.error_type:
                    g.error_type = pred
                elif g.error_type != pred:
                    g.ai_review = "needs_review"
                    g.ai_review_comment = (
                        (g.ai_review_comment or "")
                        + f"错因分类模型建议 {pred}（置信度 {conf:.2f}），与 AI 判定 {g.error_type} 不一致"
                    )

        # 规则校验（AI 审核第一层）
        if g.ai_score is not None:
            if g.ai_score > g.full_score:
                g.ai_score = g.full_score
                g.ai_review = "needs_review"
                g.ai_review_comment = "得分超过满分，已截断"
            if g.ai_score >= g.full_score and g.error_type:
                g.error_type = None
            if g.error_type and g.error_type not in ERROR_TYPES:
                g.ai_review = "needs_review"
                g.ai_review_comment = (g.ai_review_comment or "") + "错误类型非法"
        grades.append(g)

    # 抽样：按作业比例（默认 20%）至少 1 题，needs_review 全入样
    n = len(grades)
    sample_rate = await _sample_rate_for(session, sub.paper_id, sub.class_id)
    n_sample = max(1, math.ceil(n * sample_rate)) if n else 0
    sampled_ids = {g.id for g in grades if g.ai_review == "needs_review"}
    for g in grades:
        if len(sampled_ids) >= n_sample:
            break
        sampled_ids.add(g.id)
    for g in grades:
        g.sampled = g.id in sampled_ids
        g.teacher_review = "pending" if g.sampled else None
        session.add(g)

    sub.total_score = sum(g.ai_score or 0.0 for g in grades)
    sub.status = "graded"
    await session.commit()
    logger.info(
        "批改完成: submission=%s 总分=%.1f 待人工=%d 入样=%d",
        sub.id, sub.total_score,
        sum(1 for g in grades if g.grade_status == "pending_manual"),
        sum(1 for g in grades if g.sampled),
    )


def _grade_choice(question: Question, text: str, full_score: float) -> tuple[float, str | None, str]:
    """选择题规则判分：单选对满分错 0；多选选对满分、错选/漏选 0（高考口径）。"""
    def norm(s: str) -> set[str]:
        return {c for c in (s or "").upper() if c in "ABCDE"}

    correct = norm(question.answer or "")
    given = norm(text)
    if given == correct and correct:
        return full_score, None, "回答正确"
    return 0.0, None, f"回答 {sorted(given) or '（空）'}，正确答案 {sorted(correct)}"


async def _llm_json(messages: list[dict[str, Any]], max_tokens: int = 512) -> dict | None:
    if get_settings().environment == "test":
        return None
    try:
        from app.ai.client import ProfileAIClient

        client = ProfileAIClient()
        raw = await asyncio.wait_for(client._complete(messages, max_tokens=max_tokens), timeout=60)
        cleaned = (raw or "").strip()
        if cleaned.startswith("```"):
            cleaned = cleaned.strip("`")
            if cleaned.lower().startswith("json"):
                cleaned = cleaned[4:]
        start, end = cleaned.find("{"), cleaned.rfind("}")
        if start >= 0 and end > start:
            return json.loads(cleaned[start : end + 1])
    except Exception as exc:
        logger.warning("批改 LLM 调用失败: %s", type(exc).__name__)
    return None


def _error_type_of(value: Any) -> str | None:
    s = str(value or "").strip().upper()
    if s in ERROR_TYPES:
        return s
    return None


async def _point_reference(session: AsyncSession, point_code: str | None) -> str:
    """考点定义 + 参考方法（methods 仅 quality_flag=ok）。"""
    if not point_code:
        return ""
    lines: list[str] = []
    kp = (
        await session.scalars(
            select(MathKnowledgePoint).where(MathKnowledgePoint.point_code == point_code)
        )
    ).first()
    if kp is not None:
        lines.append(f"考点：{kp.point_code} {kp.name}；定义/定理：{kp.definition or '（无）'}")
    methods = (
        await session.scalars(
            select(MathMethod)
            .where(MathMethod.point_code == point_code, MathMethod.quality_flag == "ok")
            .limit(3)
        )
    ).all()
    for m in methods:
        lines.append(f"参考方法：[{m.title}] {(m.description or '')[:100]}")
    return "\n".join(lines)


async def _grade_fill_text(
    g: SubmissionQuestionGrade, question: Question, text: str, full_score: float
) -> None:
    """填空（文本）：LLM 判答案等价；LLM 不可用时精确匹配兜底。"""
    parsed = await _llm_json(
        [
            {
                "role": "system",
                "content": (
                    "你是高中数学阅卷判分员。判断学生填空答案与标准答案是否等价"
                    "（允许语义等价、多答案、等价形式如不同 LaTeX 写法、数值与表达式等价）。"
                    "仅输出 JSON：{\"correct\": true/false, \"error_type\": \"E1\"~\"E7\" 或 null, "
                    "\"feedback\": \"一句话点评\"}。"
                    "error_type 只能取：概念偏差(E1)/公式误用(E2)/运算失误(E3)/逻辑漏洞(E4)/"
                    "审题遗漏(E5)/方法选错(E6)/书写规范(E7)。"
                ),
            },
            {
                "role": "user",
                "content": (
                    f"题目：{question.stem}\n标准答案：{question.answer or '（未提供）'}\n"
                    f"学生答案：{text}"
                ),
            },
        ]
    )
    if parsed is None:
        # 兜底：规范化精确匹配
        norm = lambda s: "".join((s or "").split()).lower()  # noqa: E731
        ok = norm(text) in {norm(a) for a in (question.answer or "").split("/")} or norm(text) == norm(question.answer)
        g.grade_status = "ai_graded"
        g.ai_score = full_score if ok else 0.0
        g.error_type = None if ok else "E3"
        g.feedback = "回答正确" if ok else f"与标准答案 {question.answer} 不一致（精确匹配兜底）"
        g.ai_review = "pass" if ok else "needs_review"
        return
    correct = bool(parsed.get("correct"))
    g.grade_status = "ai_graded"
    g.ai_score = full_score if correct else 0.0
    g.error_type = None if correct else _error_type_of(parsed.get("error_type"))
    g.feedback = str(parsed.get("feedback") or ("回答正确" if correct else "答案不正确"))
    verdict, comment = await _ai_review(
        question, text, g.ai_score, g.error_type, full_score
    )
    g.ai_review, g.ai_review_comment = verdict, comment


async def _grade_solution_text(
    g: SubmissionQuestionGrade, question: Question, text: str, full_score: float
) -> None:
    """解答（文本）：LLM 分步评分 + 评分要点 + 考点/方法参考。"""
    ref = await _point_reference(None, question.point_code)
    system_content = (
        "你是高中数学解答题阅卷判分员。对照标准解法逐步检查学生解题过程，按关键得分点给分。"
        f"本题满分 {full_score} 分，score 取 0 到 {full_score} 之间的数。"
        "仅输出 JSON：{\"score\": 数字, \"error_type\": \"E1\"~\"E7\" 或 null, "
        "\"feedback\": \"批改点评（指出关键得分点与失分点）\"}。"
        "error_type 只能取：概念偏差(E1)/公式误用(E2)/运算失误(E3)/逻辑漏洞(E4)/"
        "审题遗漏(E5)/方法选错(E6)/书写规范(E7)。"
    )
    general_ref = grading_reference.general_reference()
    rubric_ref = grading_reference.rubric_for(question.stem)
    if general_ref:
        system_content += (
            "\n\n【解答题评分参考】以下为省级阅卷反馈整理（2024 新课标Ⅰ卷 15–19、2023 新课标Ⅰ卷 17–22，山东用卷），"
            "**不是官方评分标准**，评分口径较抽象、无精确到每步的统一标准，仅作打分参考。\n" + general_ref
        )
    if rubric_ref:
        system_content += (
            "\n\n【本题评分要点参考（OCR 转写，个别公式可能走样，以分值节点文字描述为准）】\n" + rubric_ref
        )
    if general_ref:
        system_content += (
            "\n\n可参照评分参考判断缺失的关键得分点（feedback 中表述为「参考评分要点」，"
            "不要称「官方评分标准」），不要编造精确扣分。"
        )
    parsed = await _llm_json(
        [
            {"role": "system", "content": system_content},
            {
                "role": "user",
                "content": (
                    f"题目：{question.stem}\n标准解法：{question.solution or '（未提供）'}\n"
                    f"考点/方法参考：\n{ref or '（无）'}\n学生解答：\n{text}"
                ),
            },
        ],
        max_tokens=768,
    )
    if parsed is None:
        g.grade_status = "pending_manual"
        g.ai_score = None
        g.feedback = "文本解答自动批改不可用（LLM 未就绪），待人工批改"
        g.ai_review = None
        return
    score = parsed.get("score")
    try:
        score = max(0.0, min(float(score), full_score))
    except (TypeError, ValueError):
        score = 0.0
    g.grade_status = "ai_graded"
    g.ai_score = score
    g.error_type = None if score >= full_score else _error_type_of(parsed.get("error_type"))
    g.feedback = str(parsed.get("feedback") or "")
    verdict, comment = await _ai_review(
        question, text, score, g.error_type, full_score, solution=question.solution
    )
    g.ai_review, g.ai_review_comment = verdict, comment


async def _grade_fill_image(
    g: SubmissionQuestionGrade, question: Question, images: list[str], full_score: float
) -> None:
    """填空（图片）：HMER 两段式 → LLM 判等价；降级链见 formula_recognition_service。"""
    from app.services import formula_recognition_service as frs

    rec = await asyncio.to_thread(frs.recognize_formula_image, images[0])
    recognized = rec.get("latex")
    if rec["source"] == "failed" or (rec["source"] == "low_confidence" and recognized is None):
        recognized = await frs.recognize_with_visual_llm(images[0])
        if recognized is None:
            g.grade_status = "pending_manual"
            g.ai_score = None
            g.feedback = "图片答案识别失败，待人工批改"
            g.ai_review = None
            return
        g.answer = f"（视觉LLM识别）{recognized}"
    elif rec["source"] == "low_confidence":
        visual = await frs.recognize_with_visual_llm(images[0])
        if visual is not None:
            recognized = visual
            g.answer = f"（视觉LLM识别）{recognized}"
        else:
            g.answer = f"（HMER低置信 {rec['confidence']:.2f}）{recognized}"
    else:
        g.answer = f"（HMER识别 {rec['confidence']:.2f}）{recognized}"

    await _grade_fill_text(g, question, recognized or "", full_score)


async def _grade_solution_image(
    g: SubmissionQuestionGrade, question: Question, images: list[str], full_score: float
) -> None:
    """解答（图片）：P0 视觉 LLM 批改；视觉不可用 → pending_manual。"""
    from app.services import formula_recognition_service as frs

    if not await frs.visual_llm_available():
        g.grade_status = "pending_manual"
        g.ai_score = None
        g.feedback = "解答图片批改需要视觉模型，当前不可用，待人工批改"
        g.ai_review = None
        return
    try:
        import base64

        from PIL import Image

        from app.services.formula_recognition_service import resolve_image_path

        # 拼图：多张答案图拼成一张（控制尺寸）
        ims = []
        for p in images[:3]:
            im = Image.open(resolve_image_path(p)).convert("RGB")
            im.thumbnail((900, 1200))
            ims.append(im)
        w = max(im.width for im in ims)
        h = sum(im.height for im in ims)
        canvas = Image.new("RGB", (w, h), (255, 255, 255))
        y = 0
        for im in ims:
            canvas.paste(im, (0, y))
            y += im.height
        import io

        buf = io.BytesIO()
        canvas.save(buf, format="JPEG", quality=85)
        b64 = base64.b64encode(buf.getvalue()).decode()
    except Exception as exc:
        logger.warning("解答图片拼图失败: %s", type(exc).__name__)
        g.grade_status = "pending_manual"
        g.ai_score = None
        g.feedback = "解答图片处理失败，待人工批改"
        g.ai_review = None
        return

    ref = await _point_reference(None, question.point_code)
    system_content = (
        "你是高中数学解答题阅卷判分员。学生用手写图片作答，请识别图片中的解题过程，"
        "对照标准解法按关键得分点给分。"
        f"本题满分 {full_score} 分，score 取 0 到 {full_score} 之间的数。"
        "仅输出 JSON：{\"score\": 数字, \"error_type\": \"E1\"~\"E7\" 或 null, "
        "\"feedback\": \"批改点评（指出关键得分点与失分点）\"}。"
        "error_type 只能取：概念偏差(E1)/公式误用(E2)/运算失误(E3)/逻辑漏洞(E4)/"
        "审题遗漏(E5)/方法选错(E6)/书写规范(E7)。"
    )
    messages: list[dict[str, Any]] = [
        {"role": "system", "content": system_content},
        {
            "role": "user",
            "content": [
                {
                    "type": "text",
                    "text": (
                        f"题目：{question.stem}\n标准解法：{question.solution or '（未提供）'}\n"
                        f"考点/方法参考：\n{ref or '（无）'}\n请批改学生的手写解答（见图片）。"
                    ),
                },
                {
                    "type": "image_url",
                    "image_url": {"url": f"data:image/jpeg;base64,{b64}"},
                },
            ],
        },
    ]
    parsed = await _llm_json(messages, max_tokens=768)
    if parsed is None:
        g.grade_status = "pending_manual"
        g.ai_score = None
        g.feedback = "解答图片批改失败，待人工批改"
        g.ai_review = None
        return
    score = parsed.get("score")
    try:
        score = max(0.0, min(float(score), full_score))
    except (TypeError, ValueError):
        score = 0.0
    g.grade_status = "ai_graded"
    g.ai_score = score
    g.error_type = None if score >= full_score else _error_type_of(parsed.get("error_type"))
    g.feedback = str(parsed.get("feedback") or "")
    verdict, comment = await _ai_review(
        question, "（手写图片作答，见 answer_images）", score, g.error_type, full_score,
        solution=question.solution,
    )
    g.ai_review, g.ai_review_comment = verdict, comment


async def _ai_review(
    question: Question,
    answer_text: str,
    score: float | None,
    error_type: str | None,
    full_score: float,
    solution: str | None = None,
) -> tuple[str, str | None]:
    """AI 二轮复核：独立 prompt 复核得分/错误类型，低置信 → needs_review。"""
    parsed = await _llm_json(
        [
            {
                "role": "system",
                "content": (
                    "你是批改质量复核员。独立复核以下 AI 批改结果是否合理："
                    "得分是否恰当、错误类型是否贴切、点评是否与解答一致。"
                    "仅输出 JSON：{\"verdict\": \"pass\" 或 \"needs_review\", \"comment\": \"复核意见（一句话）\"}。"
                ),
            },
            {
                "role": "user",
                "content": (
                    f"题目：{question.stem}\n"
                    f"标准答案/解法：{solution or question.answer or '（未提供）'}\n"
                    f"学生答案：{answer_text}\n"
                    f"AI 得分：{score}/{full_score}\nAI 错误类型：{error_type or '无'}"
                ),
            },
        ],
        max_tokens=256,
    )
    if parsed is None:
        # 复核不可用：得分异常时保守标记
        if score is None or score > full_score:
            return "needs_review", "复核不可用且得分异常"
        return "pass", None
    verdict = parsed.get("verdict")
    if verdict not in ("pass", "needs_review"):
        verdict = "pass"
    return verdict, str(parsed.get("comment") or "")


# ---------------------------------------------------------------------------
# 教师批改工作台
# ---------------------------------------------------------------------------

async def _teacher_class_ids(session: AsyncSession, teacher: User) -> list[UUID] | None:
    """返回教师可访问的班级 ID 列表；admin 返回 None（不限制）。"""
    if teacher.role == "admin":
        return None
    rows = (
        await session.scalars(
            select(SchoolClass.id).where(SchoolClass.teacher_id == teacher.id)
        )
    ).all()
    return list(rows)


async def _check_paper_access(
    session: AsyncSession, teacher: User, paper: ExamPaper
) -> list[UUID]:
    """校验教师对该试卷所有发放班级的访问权，返回班级 ID 列表。"""
    class_ids = await _teacher_class_ids(session, teacher)
    assigned = list(
        (
            await session.scalars(
                select(PaperAssignment).where(PaperAssignment.paper_id == paper.id)
            )
        ).all()
    )
    if not assigned:
        raise NotFoundError("paper_not_found", "试卷不存在或未发放到班级")
    if class_ids is None:
        return [a.class_id for a in assigned]
    for a in assigned:
        if a.class_id not in class_ids:
            raise ConflictError("paper_access_denied", "该试卷发放到你无权限的班级")
    return [a.class_id for a in assigned]


async def list_assignments(
    session: AsyncSession, teacher: User, class_id: UUID
) -> list[dict[str, Any]]:
    await ensure_class_access(session, class_id, teacher)
    papers = (
        await session.scalars(
            select(ExamPaper)
            .join(PaperAssignment, PaperAssignment.paper_id == ExamPaper.id)
            .where(PaperAssignment.class_id == class_id)
            .order_by(ExamPaper.created_at.desc())
        )
    ).all()
    ratio_map = {
        a.paper_id: a.sampling_ratio
        for a in (
            await session.scalars(
                select(PaperAssignment).where(PaperAssignment.class_id == class_id)
            )
        ).all()
    }
    out: list[dict[str, Any]] = []
    for paper in papers:
        subs = list(
            (
                await session.scalars(
                    select(PaperSubmission).where(
                        PaperSubmission.paper_id == paper.id,
                        PaperSubmission.class_id == class_id,
                    )
                )
            ).all()
        )
        n_members = await session.scalar(
            select(sa_func.count()).select_from(ClassMember).where(ClassMember.class_id == class_id)
        ) or 0
        out.append(
            {
                "paper_id": str(paper.id),
                "title": paper.title,
                "total_score": paper.total_score,
                "status": paper.status,
                "deadline": paper.deadline.isoformat() if paper.deadline else None,
                "n_submissions": len(subs),
                "n_members": n_members,
                "submission_rate": (len(subs) / n_members) if n_members else 0.0,
                "n_published": sum(1 for s in subs if s.status == "published"),
                "n_sampling_done": sum(1 for s in subs if s.sampling_done),
                "sampling_ratio": ratio_map.get(paper.id),
                "effective_sampling_ratio": (
                    ratio_map[paper.id]
                    if ratio_map.get(paper.id) is not None
                    else _sample_rate()
                ),
                "avg_score": (
                    sum(s.total_score for s in subs if s.total_score is not None)
                    / max(1, sum(1 for s in subs if s.total_score is not None))
                )
                if any(s.total_score is not None for s in subs)
                else None,
            }
        )
    return out


async def set_sampling_ratio(
    session: AsyncSession,
    teacher: User,
    paper_id: UUID,
    class_id: UUID,
    sampling_ratio: float | None,
) -> dict[str, Any]:
    """按作业（试卷×班级）设置抽样审核比例；None 表示恢复全局默认。仅对之后提交的批改生效。"""
    await ensure_class_access(session, class_id, teacher)
    row = await session.scalar(
        select(PaperAssignment).where(
            PaperAssignment.paper_id == paper_id,
            PaperAssignment.class_id == class_id,
        )
    )
    if row is None:
        raise NotFoundError("assignment_not_found", "该作业不存在")
    row.sampling_ratio = sampling_ratio
    await session.commit()
    return {
        "paper_id": str(paper_id),
        "class_id": str(class_id),
        "sampling_ratio": sampling_ratio,
        "effective_sampling_ratio": sampling_ratio if sampling_ratio is not None else _sample_rate(),
    }


async def list_submissions(
    session: AsyncSession, teacher: User, paper_id: UUID
) -> list[dict[str, Any]]:
    paper = await question_service.get_paper(session, paper_id)
    class_ids = await _check_paper_access(session, teacher, paper)
    subs = list(
        (
            await session.scalars(
                select(PaperSubmission)
                .where(
                    PaperSubmission.paper_id == paper.id,
                    PaperSubmission.class_id.in_(class_ids),
                )
                .order_by(PaperSubmission.submitted_at.desc())
            )
        ).all()
    )
    out: list[dict[str, Any]] = []
    for sub in subs:
        student = await session.get(User, sub.student_id)
        grades = list(
            (
                await session.scalars(
                    select(SubmissionQuestionGrade).where(
                        SubmissionQuestionGrade.submission_id == sub.id
                    )
                )
            ).all()
        )
        n_pending_manual = sum(1 for g in grades if g.grade_status == "pending_manual")
        n_sampled = sum(1 for g in grades if g.sampled)
        n_reviewed = sum(
            1
            for g in grades
            if (g.grade_status == "pending_manual" and g.teacher_score is not None)
            or (g.sampled and g.teacher_review in ("approved", "rejected"))
        )
        out.append(
            {
                "submission_id": str(sub.id),
                "student_id": str(sub.student_id),
                "student_name": student.username if student else "?",
                "status": sub.status,
                "total_score": sub.total_score,
                "sampling_done": sub.sampling_done,
                "submitted_at": sub.submitted_at.isoformat() if sub.submitted_at else None,
                "n_questions": len(grades),
                "n_pending_manual": n_pending_manual,
                "n_sampled": n_sampled,
                "n_reviewed": n_reviewed,
            }
        )
    return out


async def get_submission_detail(
    session: AsyncSession, teacher: User, submission_id: UUID
) -> dict[str, Any]:
    sub = await session.get(PaperSubmission, submission_id)
    if sub is None:
        raise NotFoundError("submission_not_found", "提交记录不存在")
    await ensure_class_access(session, sub.class_id, teacher)
    student = await session.get(User, sub.student_id)
    grades = list(
        (
            await session.scalars(
                select(SubmissionQuestionGrade)
                .where(SubmissionQuestionGrade.submission_id == sub.id)
                .order_by(SubmissionQuestionGrade.order_index)
            )
        ).all()
    )
    qids = [g.question_id for g in grades]
    questions = {
        str(q.id): q
        for q in (
            await session.scalars(select(Question).where(Question.id.in_(qids)))
        ).all()
    }
    items = []
    for g in grades:
        q = questions.get(str(g.question_id))
        items.append(
            {
                "grade_id": str(g.id),
                "question_id": str(g.question_id),
                "order_index": g.order_index,
                "stem": q.stem if q else "",
                "options": list(q.options or []) if q else [],
                "answer": q.answer if q else None,
                "solution": q.solution if q else None,
                "question_type": g.question_type,
                "point_code": g.point_code,
                "full_score": g.full_score,
                "student_answer": g.answer,
                "student_images": list(g.answer_images or []),
                "grade_status": g.grade_status,
                "ai_score": g.ai_score,
                "final_score": g.teacher_score if g.teacher_score is not None else g.ai_score,
                "error_type": g.error_type,
                "feedback": g.feedback,
                "ai_review": g.ai_review,
                "ai_review_comment": g.ai_review_comment,
                "sampled": g.sampled,
                "teacher_review": g.teacher_review,
                "teacher_score": g.teacher_score,
                "teacher_comment": g.teacher_comment,
            }
        )
    return {
        "submission_id": str(sub.id),
        "paper_id": str(sub.paper_id),
        "student_id": str(sub.student_id),
        "student_name": student.username if student else "?",
        "status": sub.status,
        "total_score": sub.total_score,
        "sampling_done": sub.sampling_done,
        "submitted_at": sub.submitted_at.isoformat() if sub.submitted_at else None,
        "items": items,
    }


async def review_submission(
    session: AsyncSession,
    teacher: User,
    submission_id: UUID,
    items: list[dict[str, Any]],
) -> dict[str, Any]:
    """抽样审核 + 人工批改（逐题：确认 / 改分+评语；pending_manual 题直接给分）。"""
    sub = await session.get(PaperSubmission, submission_id)
    if sub is None:
        raise NotFoundError("submission_not_found", "提交记录不存在")
    await ensure_class_access(session, sub.class_id, teacher)

    for item in items:
        qid = UUID(str(item.get("question_id")))
        g = await session.scalar(
            select(SubmissionQuestionGrade).where(
                SubmissionQuestionGrade.submission_id == sub.id,
                SubmissionQuestionGrade.question_id == qid,
            )
        )
        if g is None:
            raise NotFoundError("grade_not_found", f"题目 {qid} 无评分记录")
        teacher_score = item.get("teacher_score")
        if teacher_score is not None:
            teacher_score = float(teacher_score)
            if not (0 <= teacher_score <= g.full_score + 1e-6):
                raise ConflictError("invalid_score", f"分数须在 0~{g.full_score} 之间")
            g.teacher_score = min(teacher_score, g.full_score)
        if item.get("teacher_comment") is not None:
            g.teacher_comment = str(item["teacher_comment"])
        if item.get("error_type"):
            et = _error_type_of(item["error_type"])
            if et is None:
                raise ConflictError("invalid_error_type", "错误类型必须是 E1~E7")
            g.error_type = et
        if g.grade_status == "pending_manual":
            if g.teacher_score is None:
                raise ConflictError("manual_score_required", "待人工批改题必须给分")
        elif g.sampled:
            action = item.get("action")
            if action == "approve":
                g.teacher_review = "approved"
            elif action == "reject":
                if g.teacher_score is None:
                    raise ConflictError("reject_score_required", "驳回改分必须提供 teacher_score")
                g.teacher_review = "rejected"
            else:
                raise ConflictError("invalid_action", "入样题需 action=approve/reject")

    # 重算 sampling_done 与总分
    grades = list(
        (
            await session.scalars(
                select(SubmissionQuestionGrade).where(
                    SubmissionQuestionGrade.submission_id == sub.id
                )
            )
        ).all()
    )
    all_done = True
    for g in grades:
        if g.grade_status == "pending_manual":
            done = g.teacher_score is not None
        elif g.sampled:
            done = g.teacher_review in ("approved", "rejected")
        else:
            done = True
        all_done = all_done and done
    sub.sampling_done = all_done
    sub.total_score = sum(
        (g.teacher_score if g.teacher_score is not None else (g.ai_score or 0.0)) for g in grades
    )
    await session.commit()
    return {"sampling_done": sub.sampling_done, "total_score": sub.total_score}


async def publish_assignment(
    session: AsyncSession, teacher: User, paper_id: UUID
) -> dict[str, Any]:
    """发布结果：该作业全部提交均 sampling_done，否则 409。发布后错题本自动收录。"""
    paper = await question_service.get_paper(session, paper_id)
    class_ids = await _check_paper_access(session, teacher, paper)
    subs = list(
        (
            await session.scalars(
                select(PaperSubmission).where(
                    PaperSubmission.paper_id == paper.id,
                    PaperSubmission.class_id.in_(class_ids),
                )
            )
        ).all()
    )
    blocked = [s for s in subs if not s.sampling_done]
    if blocked:
        raise ConflictError(
            "sampling_incomplete",
            f"还有 {len(blocked)} 份提交的抽样审核/人工批改未完成，不能发布",
        )
    for sub in subs:
        sub.status = "published"
        await _collect_error_notebooks(session, sub)
    await session.commit()
    return {"published": len(subs)}


async def _collect_error_notebooks(session: AsyncSession, sub: PaperSubmission) -> int:
    """发布后：得分率 < 60% 的题自动收录错题本（同生同题去重）。"""
    grades = list(
        (
            await session.execute(
                select(SubmissionQuestionGrade, Question)
                .join(Question, Question.id == SubmissionQuestionGrade.question_id)
                .where(SubmissionQuestionGrade.submission_id == sub.id)
            )
        ).all()
    )
    count = 0
    for g, q in grades:
        if not g.full_score or g.full_score <= 0:
            continue
        final = g.teacher_score if g.teacher_score is not None else (g.ai_score or 0.0)
        if final / g.full_score >= 0.6:
            continue
        exists = await session.scalar(
            select(ErrorNotebook.id).where(
                ErrorNotebook.user_id == sub.student_id,
                ErrorNotebook.question_id == g.question_id,
            )
        )
        if exists is not None:
            continue
        session.add(
            ErrorNotebook(
                user_id=sub.student_id,
                question_id=g.question_id,
                question_text=q.stem,
                point_code=g.point_code,
                error_type=g.error_type,
                diagnosis={
                    "source": "homework_grading",
                    "paper_id": str(sub.paper_id),
                    "question_id": str(g.question_id),
                    "score": final,
                    "full_score": g.full_score,
                    "feedback": g.feedback,
                },
            )
        )
        count += 1
    return count


async def assignment_stats(
    session: AsyncSession, teacher: User, paper_id: UUID
) -> dict[str, Any]:
    paper = await question_service.get_paper(session, paper_id)
    class_ids = await _check_paper_access(session, teacher, paper)
    return await aggregate_paper(session, paper, class_ids)


async def aggregate_paper(
    session: AsyncSession, paper: ExamPaper, class_ids: list[UUID]
) -> dict[str, Any]:
    """按作业聚合逐题批改数据（学情/批改统计共用，无权限校验）。"""
    subs = list(
        (
            await session.scalars(
                select(PaperSubmission).where(
                    PaperSubmission.paper_id == paper.id,
                    PaperSubmission.class_id.in_(class_ids),
                )
            )
        ).all()
    )
    sub_ids = [s.id for s in subs]
    grades = list(
        (
            await session.scalars(
                select(SubmissionQuestionGrade).where(
                    SubmissionQuestionGrade.submission_id.in_(sub_ids or [UUID(int=0)])
                )
            )
        ).all()
    ) if sub_ids else []
    n_members = 0
    for cid in class_ids:
        n = await session.scalar(
            select(sa_func.count()).select_from(ClassMember).where(ClassMember.class_id == cid)
        ) or 0
        n_members += n

    scores = [s.total_score for s in subs if s.total_score is not None]
    bands: dict[str, int] = {}
    for s in scores:
        band = f"{int(s // 10) * 10}-{int(s // 10) * 10 + 9}"
        bands[band] = bands.get(band, 0) + 1

    q_stat: dict[str, dict[str, Any]] = {}
    point_stat: dict[str, dict[str, Any]] = {}
    error_dist: dict[str, int] = {}
    for g in grades:
        final = g.teacher_score if g.teacher_score is not None else (g.ai_score or 0.0)
        qs = q_stat.setdefault(
            str(g.question_id),
            {"question_id": str(g.question_id), "point_code": g.point_code,
             "question_type": g.question_type, "earned": 0.0, "full": 0.0, "error_count": 0},
        )
        qs["earned"] += final
        qs["full"] += g.full_score
        if final < g.full_score - 1e-6:
            qs["error_count"] += 1
        if g.point_code:
            ps = point_stat.setdefault(
                g.point_code, {"point_code": g.point_code, "earned": 0.0, "full": 0.0, "question_count": 0}
            )
            ps["earned"] += final
            ps["full"] += g.full_score
            ps["question_count"] += 1
        if g.error_type:
            error_dist[g.error_type] = error_dist.get(g.error_type, 0) + 1

    question_score_rates = [
        {**qs, "score_rate": qs["earned"] / qs["full"] if qs["full"] else 0.0}
        for qs in q_stat.values()
    ]
    question_score_rates.sort(key=lambda x: x["score_rate"])
    point_score_rates = [
        {**ps, "score_rate": ps["earned"] / ps["full"] if ps["full"] else 0.0}
        for ps in point_stat.values()
    ]
    point_score_rates.sort(key=lambda x: x["score_rate"])

    student_ids = list({s.student_id for s in subs})
    names: dict[str, str] = {}
    if student_ids:
        names = {
            str(u.id): u.username
            for u in (await session.scalars(select(User).where(User.id.in_(student_ids)))).all()
        }
    student_ranking = [
        {
            "student_id": str(s.student_id),
            "name": names.get(str(s.student_id), ""),
            "total_score": s.total_score,
        }
        for s in sorted(subs, key=lambda s: -(s.total_score or 0))
        if s.total_score is not None
    ]
    return {
        "paper_id": str(paper.id),
        "paper_title": paper.title,
        "submission_rate": (len(subs) / n_members) if n_members else 0.0,
        "n_submissions": len(subs),
        "n_members": n_members,
        "score_stats": {
            "avg": round(statistics.fmean(scores), 2) if scores else None,
            "median": round(statistics.median(scores), 2) if scores else None,
            "max": max(scores) if scores else None,
            "min": min(scores) if scores else None,
            "bands": bands,
        },
        "question_score_rates": question_score_rates,
        "point_score_rates": point_score_rates,
        "error_type_distribution": error_dist,
        "student_ranking": student_ranking,
        "weak_points": point_score_rates[:10],
    }


# ---------------------------------------------------------------------------
# 学生端结果
# ---------------------------------------------------------------------------

async def get_my_result(
    session: AsyncSession, student: User, paper_id: UUID
) -> dict[str, Any]:
    sub = await session.scalar(
        select(PaperSubmission).where(
            PaperSubmission.paper_id == paper_id,
            PaperSubmission.student_id == student.id,
        )
    )
    if sub is None:
        return {"submitted": False, "status": None, "total_score": None, "items": []}
    if sub.status != "published":
        return {
            "submitted": True,
            "status": sub.status,
            "total_score": None,
            "items": [],
            "note": "成绩尚未发布",
        }
    detail = await _detail_for_student(session, sub)
    return detail


async def _detail_for_student(session: AsyncSession, sub: PaperSubmission) -> dict[str, Any]:
    grades = list(
        (
            await session.scalars(
                select(SubmissionQuestionGrade)
                .where(SubmissionQuestionGrade.submission_id == sub.id)
                .order_by(SubmissionQuestionGrade.order_index)
            )
        ).all()
    )
    qids = [g.question_id for g in grades]
    questions = {
        str(q.id): q
        for q in (
            await session.scalars(select(Question).where(Question.id.in_(qids)))
        ).all()
    }
    items = []
    for g in grades:
        q = questions.get(str(g.question_id))
        final = g.teacher_score if g.teacher_score is not None else g.ai_score
        items.append(
            {
                "question_id": str(g.question_id),
                "order_index": g.order_index,
                "stem": q.stem if q else "",
                "options": list(q.options or []) if q else [],
                "answer": q.answer if q else None,
                "solution": q.solution if q else None,
                "question_type": g.question_type,
                "point_code": g.point_code,
                "full_score": g.full_score,
                "score": final,
                "error_type": g.error_type,
                "feedback": g.feedback,
                "student_answer": g.answer,
                "student_images": list(g.answer_images or []),
            }
        )
    return {
        "submitted": True,
        "status": sub.status,
        "total_score": sub.total_score,
        "submitted_at": sub.submitted_at.isoformat() if sub.submitted_at else None,
        "items": items,
    }


async def list_my_results(session: AsyncSession, student: User) -> list[dict[str, Any]]:
    subs = list(
        (
            await session.scalars(
                select(PaperSubmission)
                .where(PaperSubmission.student_id == student.id)
                .order_by(PaperSubmission.submitted_at.desc())
            )
        ).all()
    )
    out = []
    for sub in subs:
        paper = await session.get(ExamPaper, sub.paper_id)
        out.append(
            {
                "submission_id": str(sub.id),
                "paper_id": str(sub.paper_id),
                "paper_title": paper.title if paper else "?",
                "status": sub.status,
                "total_score": sub.total_score if sub.status == "published" else None,
                "submitted_at": sub.submitted_at.isoformat() if sub.submitted_at else None,
            }
        )
    return out


# ---------------------------------------------------------------------------
# 批改质量报告（S10）：AI 评分 vs 教师评分分差分析
# ---------------------------------------------------------------------------

async def grading_quality_report(
    session: AsyncSession,
    teacher: User,
    *,
    class_id: UUID | None = None,
    paper_id: UUID | None = None,
) -> dict[str, Any]:
    """抽样审核中 AI 评分与教师评分的分差分析（一致率/MAE/偏置/改分样例）。"""
    from datetime import datetime, timezone

    if class_id is not None:
        await ensure_class_access(session, class_id, teacher)
    if paper_id is not None:
        paper = await question_service.get_paper(session, paper_id)
        allowed = await _check_paper_access(session, teacher, paper)
        if class_id is not None and class_id not in allowed:
            raise NotFoundError("class_not_found", "班级不存在或无权访问")

    stmt = (
        select(SubmissionQuestionGrade, PaperSubmission, ExamPaper, User)
        .join(PaperSubmission, PaperSubmission.id == SubmissionQuestionGrade.submission_id)
        .join(ExamPaper, ExamPaper.id == PaperSubmission.paper_id)
        .join(User, User.id == PaperSubmission.student_id)
    )
    if class_id is not None:
        stmt = stmt.where(PaperSubmission.class_id == class_id)
    if paper_id is not None:
        stmt = stmt.where(PaperSubmission.paper_id == paper_id)
    rows = list((await session.execute(stmt)).all())

    # 权限兜底：教师仅统计自己班级（admin 不限）
    allowed_classes = await _teacher_class_ids(session, teacher)
    if allowed_classes is not None:
        allowed_set = set(allowed_classes)
        rows = [r for r in rows if r[1].class_id in allowed_set]

    # 已审核的 AI 题（入样确认/驳回改分，或非入样题被教师直接改分）
    reviewed: list[tuple[SubmissionQuestionGrade, PaperSubmission, ExamPaper, User, float]] = []
    manual_only = 0
    for g, sub, paper, student in rows:
        if g.ai_score is None:
            if g.teacher_score is not None:
                manual_only += 1
            continue
        is_reviewed = g.teacher_review in ("approved", "rejected") or g.teacher_score is not None
        if not is_reviewed:
            continue
        t_score = g.teacher_score if g.teacher_score is not None else g.ai_score
        reviewed.append((g, sub, paper, student, float(t_score)))

    n_reviewed = len(reviewed)
    diffs = [t - float(g.ai_score or 0.0) for g, _, _, _, t in reviewed]
    changed = [
        (g, sub, paper, student, t)
        for (g, sub, paper, student, t) in reviewed
        if abs(t - float(g.ai_score or 0.0)) > 1e-6
    ]
    abs_diffs = [abs(d) for d in diffs]

    def _bucket(rows_: list) -> dict[str, Any]:
        if not rows_:
            return {"reviewed": 0, "changed": 0, "mae": None, "bias": None}
        ds = [t - float(g.ai_score or 0.0) for g, _, _, _, t in rows_]
        ch = sum(1 for d in ds if abs(d) > 1e-6)
        return {
            "reviewed": len(rows_),
            "changed": ch,
            "mae": round(statistics.fmean(abs(d) for d in ds), 3),
            "bias": round(statistics.fmean(ds), 3),
        }

    by_type: dict[str, list] = {}
    by_paper: dict[str, tuple[str, list]] = {}
    for item in reviewed:
        g, _, paper, _, _ = item
        by_type.setdefault(g.question_type or "未知", []).append(item)
        key = str(paper.id)
        if key not in by_paper:
            by_paper[key] = (paper.title, [])
        by_paper[key][1].append(item)

    changed_sorted = sorted(
        changed, key=lambda it: -abs(it[4] - float(it[0].ai_score or 0.0))
    )
    sample_qids = [g.question_id for g, *_ in changed_sorted[:20]]
    stems: dict[str, str] = {}
    if sample_qids:
        for q in (
            await session.scalars(select(Question).where(Question.id.in_(sample_qids)))
        ).all():
            stems[str(q.id)] = (q.stem or "")[:80]
    changed_samples = [
        {
            "submission_id": str(sub.id),
            "paper_id": str(paper.id),
            "paper_title": paper.title,
            "student_name": student.username or "?",
            "order_index": g.order_index,
            "question_type": g.question_type,
            "stem": stems.get(str(g.question_id), ""),
            "full_score": g.full_score,
            "ai_score": g.ai_score,
            "teacher_score": g.teacher_score,
            "diff": round(t - float(g.ai_score or 0.0), 2),
            "error_type": g.error_type,
            "teacher_review": g.teacher_review,
            "teacher_comment": g.teacher_comment,
        }
        for g, sub, paper, student, t in changed_sorted[:20]
    ]

    return {
        "class_id": str(class_id) if class_id else None,
        "paper_id": str(paper_id) if paper_id else None,
        "generated_at": datetime.now(timezone.utc).isoformat(),
        "summary": {
            "reviewed": n_reviewed,
            "changed": len(changed),
            "approved": sum(1 for g, *_ in reviewed if g.teacher_review == "approved"),
            "rejected": sum(1 for g, *_ in reviewed if g.teacher_review == "rejected"),
            "manual_only": manual_only,
            "agreement_rate": round(1 - len(changed) / n_reviewed, 4) if n_reviewed else None,
            "mae": round(statistics.fmean(abs_diffs), 3) if abs_diffs else None,
            "bias": round(statistics.fmean(diffs), 3) if diffs else None,
            "max_abs_diff": round(max(abs_diffs), 2) if abs_diffs else None,
        },
        "by_question_type": [
            {"question_type": k, **_bucket(v)} for k, v in sorted(by_type.items())
        ],
        "by_paper": [
            {"paper_id": k, "paper_title": title, **_bucket(v)}
            for k, (title, v) in by_paper.items()
        ],
        "changed_samples": changed_samples,
    }