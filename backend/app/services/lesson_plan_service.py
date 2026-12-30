"""M3 多课型教案生成服务。

依据 knowledge/教案模板_高中版.md 的十环节模板生成教案，并引用知识库：
- 考点资料（MathKnowledgePoint：standard / definition / literacy / keywords）
- 解题方法（MathMethod：title / description / fix_advice）
- 高考考情（exam_profile_service：knowledge/layer3_考点考情表.csv，无数据写「暂无考情数据」）
- 同课型教案环节参考（LessonPlanChunk 切片检索）
"""

from __future__ import annotations

import json
import logging
import re
from pathlib import Path
from typing import Any
from uuid import UUID

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.errors import NotFoundError
from app.models import LessonPlan, MathKnowledgePoint, MathMethod
from app.services import exam_profile_service
from app.services.question_service import _call_llm
from app.services.rag_service import retrieve as rag_retrieve
from app.services.rag_service import retrieve_chunks as rag_retrieve_chunks

logger = logging.getLogger(__name__)
BACKEND_DIR = Path(__file__).resolve().parents[2]

FALLBACK_TEMPLATE = """# 《课题》教案（人教 A 版）
## 一、教材分析
## 二、学情分析
## 三、教学目标（按六大核心素养，每条对应 point_code，行为动词可检测）
## 四、课程标准要求
## 五、教学重难点（重点；难点 + 化解策略）
## 六、教学准备
## 七、教学过程
1. 导入 / 情境创设（2–3 分钟）
2. 新知讲授（15–20 分钟）
3. 例题精讲（每道例题：题目 LaTeX + 完整解答 + 追问 + 方法归纳）
4. 变式训练
5. 当堂检测（3–5 题，覆盖全部 point_code，标 L1/L2 与答案）
6. 小结与作业布置（A/B/C 分层）
7. 板书设计
8. 高考考情分析（引用考情数据，无数据写「暂无考情数据」）
## 八、教学反思（预设）
"""


def _load_template() -> str:
    """读取 knowledge/教案模板_高中版.md 的模板块（取不到用内置精简版）。"""
    for base in (BACKEND_DIR.parents[2], BACKEND_DIR.parents[1]):
        candidate = base / "knowledge" / "教案模板_高中版.md"
        if candidate.exists():
            text = candidate.read_text(encoding="utf-8")
            m = re.search(r"## 一、教案模板.*?```\s*\n(.*?)\n```", text, re.S)
            if m:
                return m.group(1).strip()
    return FALLBACK_TEMPLATE


def _template_plan(
    topic: str, lesson_type: str, context: str, point_codes: list[str], exam_text: str
) -> dict:
    first_code = point_codes[0] if point_codes else ""
    return {
        "textbook_analysis": f"「{topic}」在高中数学教材中的位置与前后知识衔接（待补充）。",
        "student_analysis": f"学生已具备的前置知识、学习「{topic}」的障碍与易错点（待补充）。",
        "objectives": [
            {"literacy": "数学抽象", "point_code": first_code, "text": f"理解「{topic}」的核心概念与定义"},
            {"literacy": "数学运算", "point_code": first_code, "text": f"能运用「{topic}」的方法解决基础与综合问题"},
        ],
        "standard_requirements": context or "（待补充）",
        "key_points": [f"{topic}的核心定义与定理"],
        "difficult_points": [f"{topic}在综合题中的灵活应用"],
        "preparation": "多媒体课件、GeoGebra 动态演示",
        "process": [
            {"stage": "导入 / 情境创设", "duration": "3分钟", "content": f"从生活/旧知情境引入「{topic}」"},
            {"stage": "新知讲授", "duration": "18分钟", "content": f"讲解「{topic}」的概念、定理与辨析"},
            {"stage": "例题精讲", "duration": "10分钟", "content": f"围绕「{topic}」的典型例题精讲"},
            {"stage": "变式训练", "duration": "5分钟", "content": "改变条件 / 逆向变式"},
            {"stage": "当堂检测", "duration": "5分钟", "content": "3 题覆盖本节考点（L1/L2）"},
            {"stage": "小结与作业", "duration": "4分钟", "content": "归纳方法与易错点，布置分层作业"},
        ],
        "examples": [f"例1：围绕「{topic}」的典型例题（待补充）"],
        "exercises": ["变式1：基础巩固（待补充）", "检测1：当堂检测（待补充）"],
        "homework": f"A 组基础必做 / B 组综合提升 / C 组拓展选做（{topic}）",
        "board_design": f"板书：{topic} 的关键定义 / 公式 / 示例结构",
        "exam_analysis": exam_text or "暂无考情数据（当前考情表仅覆盖新高考 II 卷 XGK-2）",
        "reflection": "预设易错点与补救措施（待补充）",
        "knowledge_context": context,
    }


def _render_items(items: Any) -> list[str]:
    out: list[str] = []
    for item in items or []:
        if isinstance(item, dict):
            if "text" in item or "literacy" in item:
                head = "【" + str(item.get("literacy", "")) + "】" if item.get("literacy") else ""
                code = f"{item.get('point_code', '')} " if item.get("point_code") else ""
                out.append(f"- {head}{code}{item.get('text', '')}".strip())
            else:
                out.append("- " + "；".join(str(v) for v in item.values() if v))
        else:
            out.append(f"- {item}")
    return out


def _assemble_text(topic: str, lesson_type: str, plan: dict) -> str:
    lines = [f"# {topic}（{lesson_type}）教案", ""]
    lines.append("## 一、教材分析")
    lines.append(str(plan.get("textbook_analysis", "")))
    lines.append("\n## 二、学情分析")
    lines.append(str(plan.get("student_analysis", "")))
    lines.append("\n## 三、教学目标")
    lines += _render_items(plan.get("objectives", []))
    lines.append("\n## 四、课程标准要求")
    lines.append(str(plan.get("standard_requirements", "")))
    lines.append("\n## 五、教学重难点")
    lines.append("**重点**")
    lines += [f"- {item}" for item in plan.get("key_points", [])]
    lines.append("**难点**")
    lines += [f"- {item}" for item in plan.get("difficult_points", [])]
    lines.append("\n## 六、教学准备")
    lines.append(str(plan.get("preparation", "")))
    lines.append("\n## 七、教学过程")
    for stage in plan.get("process", []):
        if isinstance(stage, dict):
            lines.append(f"### {stage.get('stage', '')}（{stage.get('duration', '')}）")
            lines.append(str(stage.get("content", "")))
        else:
            lines.append(f"- {stage}")
    lines.append("\n## 八、典型例题")
    lines += [f"- {item}" for item in plan.get("examples", [])]
    lines.append("\n## 九、变式训练与当堂检测")
    lines += [f"- {item}" for item in plan.get("exercises", [])]
    lines.append("\n## 十、小结与作业布置")
    lines.append(str(plan.get("homework", "")))
    lines.append("\n## 十一、板书设计")
    lines.append(str(plan.get("board_design", "")))
    lines.append("\n## 十二、高考考情分析")
    lines.append(str(plan.get("exam_analysis", "")))
    lines.append("\n## 十三、教学反思（预设）")
    lines.append(str(plan.get("reflection", "")))
    return "\n".join(lines)


def _parse_plan(raw: str | None) -> dict | None:
    if not raw:
        return None
    cleaned = raw.strip()
    if cleaned.startswith("```"):
        cleaned = cleaned.strip("`")
        if cleaned.lower().startswith("json"):
            cleaned = cleaned[4:]
    start, end = cleaned.find("{"), cleaned.rfind("}")
    if start < 0 or end <= start:
        return None
    try:
        parsed = json.loads(cleaned[start : end + 1])
    except Exception:
        return None
    if isinstance(parsed, dict) and (parsed.get("objectives") or parsed.get("process")):
        return parsed
    return None


async def generate(
    session: AsyncSession, payload: dict[str, Any], user_id: UUID | None = None
) -> LessonPlan:
    topic: str = payload["topic"]
    lesson_type: str = payload.get("lesson_type", "新授课")
    point_codes: list[str] = list(payload.get("point_codes") or [])

    # 1) 考点定位：未指定 point_codes 时用检索结果
    hits = await rag_retrieve(session, topic, top_k=3)
    if not point_codes:
        point_codes = [h["point_code"] for h in hits[:2] if h.get("point_code")]

    # 2) 考点资料
    kp_rows: list[MathKnowledgePoint] = []
    if point_codes:
        kp_rows = list(
            (
                await session.scalars(
                    select(MathKnowledgePoint).where(
                        MathKnowledgePoint.point_code.in_(point_codes)
                    )
                )
            ).all()
        )
    kp_names = {r.point_code: r.name for r in kp_rows}
    kp_lines: list[str] = []
    for r in kp_rows:
        kp_lines.append(
            f"- {r.point_code} {r.name}（{r.theme or ''}｜难度 {r.level or '-'}｜素养 {'、'.join(r.literacy or []) or '-'}）\n"
            f"  课标要求：{r.standard or '（无）'}\n"
            f"  定义：{r.definition or '（无）'}\n"
            f"  关键词：{'、'.join(r.keywords or []) or '（无）'}"
        )
    if not kp_lines:
        kp_lines = [
            f"- {h['name']}（{h.get('point_code', '')}）：{h.get('standard') or h.get('definition') or ''}"
            for h in hits
        ]
    kp_text = "\n".join(kp_lines)

    # 3) 解题方法（仅取 quality_flag=ok）
    method_lines: list[str] = []
    if point_codes:
        methods = (
            await session.scalars(
                select(MathMethod)
                .where(MathMethod.point_code.in_(point_codes), MathMethod.quality_flag == "ok")
                .limit(8)
            )
        ).all()
        method_lines = [
            f"- [{m.title}] {(m.description or '')[:160]}（失效提醒：{(m.fix_advice or '')[:80]}）"
            for m in methods
        ]

    # 4) 高考考情
    exam_text = await exam_profile_service.format_for_prompt(session, point_codes, kp_names)

    # 5) 同课型教案环节参考
    refs = await rag_retrieve_chunks(
        session, f"{topic} {lesson_type}", chunk_types=["lesson_plan"], top_k=3
    )
    ref_lines = [
        f"- {r['title']}：{r['text'][:260].replace(chr(10), ' ')}" for r in refs
    ]

    template = _load_template()
    prompt = (
        f"请为高中数学课题「{topic}」生成一份{lesson_type}教案，严格按下面的高中版教案模板的环节结构：\n"
        f"<template>\n{template}\n</template>\n\n"
        f"【考点资料（必须引用，point_code 只能用下列编码）】\n{kp_text or '（无）'}\n\n"
        f"【解题方法参考（例题讲解与变式设计可借鉴）】\n" + ("\n".join(method_lines) or "（无）") + "\n\n"
        f"【高考考情（新高考 II 卷，仅下列考点有数据）】\n{exam_text or '（暂无考情数据；exam_analysis 写「暂无考情数据」，不得编造）'}\n\n"
        f"【同课型教案环节参考（仅参考环节写法，不要照抄）】\n" + ("\n".join(ref_lines) or "（无）") + "\n\n"
        "仅输出 JSON 对象，字段：textbook_analysis(字符串)、student_analysis(字符串)、"
        "objectives(数组，每项 {literacy, point_code, text}，literacy 取 数学抽象/逻辑推理/数学建模/直观想象/数学运算/数据分析)、"
        "standard_requirements(字符串)、key_points(数组)、difficult_points(数组)、preparation(字符串)、"
        "process(数组，每项 {stage, duration, content}，stage 依次为 导入 / 新知讲授 / 例题精讲 / 变式训练 / 当堂检测 / 小结与作业)、"
        "examples(数组，每项含 LaTeX 题目、完整解答与方法归纳)、exercises(数组，含变式训练与当堂检测题及答案与难度)、"
        "homework(字符串，A/B/C 分层)、board_design(字符串)、exam_analysis(字符串，必须引用上面给出的考情数据)、reflection(字符串)。"
    )
    raw = await _call_llm(
        prompt=prompt,
        system="你是高中数学教研员，熟悉《普通高中数学课程标准（2017 年版 2020 年修订）》，输出必须为合法 JSON，不要输出多余文字。",
        timeout=180.0,
        max_tokens=8000,  # 十三节完整教案 JSON 约 6k–8k token，低于此值会被截断导致回退模板
    )
    plan = _parse_plan(raw)
    if plan is None:
        plan = _template_plan(topic, lesson_type, kp_text, point_codes, exam_text)

    full_text = _assemble_text(topic, lesson_type, plan)
    record = LessonPlan(
        title=f"{topic}·{lesson_type}教案",
        topic=topic,
        lesson_type=lesson_type,
        content=plan,
        full_text=full_text,
        point_codes=point_codes,
        created_by=user_id,
    )
    session.add(record)
    await session.commit()
    await session.refresh(record)
    return record


async def list_plans(session: AsyncSession, limit: int = 20) -> list[LessonPlan]:
    return list(
        (await session.scalars(select(LessonPlan).order_by(LessonPlan.created_at.desc()).limit(limit))).all()
    )


async def get_plan(session: AsyncSession, plan_id: UUID) -> LessonPlan:
    plan = await session.get(LessonPlan, plan_id)
    if plan is None:
        raise NotFoundError("lesson_plan_not_found", "教案不存在")
    return plan
