"""M3 多课型教案生成服务（粗版）。"""

from __future__ import annotations

import json
import logging
from typing import Any
from uuid import UUID

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.errors import NotFoundError
from app.models import LessonPlan
from app.services.question_service import _call_llm
from app.services.rag_service import retrieve as rag_retrieve

logger = logging.getLogger(__name__)


def _template_plan(topic: str, lesson_type: str, context: str) -> dict:
    return {
        "objectives": [f"理解并掌握「{topic}」的核心概念与方法", f"能运用「{topic}」解决基础与综合问题"],
        "key_points": [f"{topic}的核心定义与定理"],
        "difficult_points": [f"{topic}在综合题中的灵活应用"],
        "process": [
            {"stage": "情境导入", "duration": "5分钟", "content": f"从生活/旧知情境引入「{topic}」"},
            {"stage": "新知探究", "duration": "20分钟", "content": f"讲解「{topic}」的概念、定理与例题（{lesson_type}）"},
            {"stage": "课堂训练", "duration": "15分钟", "content": "分层练习：基础题 + 提升题"},
            {"stage": "小结作业", "duration": "5分钟", "content": "归纳方法与易错点，布置课后作业"},
        ],
        "examples": [f"例1：围绕「{topic}」的典型例题（待补充）"],
        "exercises": [f"练习1：基础巩固题（待补充）", f"练习2：变式提升题（待补充）"],
        "homework": f"完成「{topic}」课后作业并整理错题",
        "knowledge_context": context,
    }


def _assemble_text(topic: str, lesson_type: str, plan: dict) -> str:
    lines = [f"# {topic}（{lesson_type}）教案", ""]
    lines.append("## 一、教学目标")
    lines += [f"- {item}" for item in plan.get("objectives", [])]
    lines.append("\n## 二、教学重点")
    lines += [f"- {item}" for item in plan.get("key_points", [])]
    lines.append("\n## 三、教学难点")
    lines += [f"- {item}" for item in plan.get("difficult_points", [])]
    lines.append("\n## 四、教学过程")
    for stage in plan.get("process", []):
        lines.append(f"### {stage.get('stage', '')}（{stage.get('duration', '')}）")
        lines.append(str(stage.get("content", "")))
    lines.append("\n## 五、典型例题")
    lines += [f"- {item}" for item in plan.get("examples", [])]
    lines.append("\n## 六、课堂训练")
    lines += [f"- {item}" for item in plan.get("exercises", [])]
    lines.append("\n## 七、课后作业")
    lines.append(str(plan.get("homework", "")))
    return "\n".join(lines)


async def generate(
    session: AsyncSession, payload: dict[str, Any], user_id: UUID | None = None
) -> LessonPlan:
    topic: str = payload["topic"]
    lesson_type: str = payload.get("lesson_type", "新授课")
    point_codes: list[str] = payload.get("point_codes") or []

    hits = await rag_retrieve(session, topic, top_k=3)
    context = "\n".join(
        f"{h['name']}：{h.get('standard') or h.get('definition') or ''}" for h in hits
    )

    plan: dict | None = None
    raw = await _call_llm(
        prompt=(
            f"请为高中数学课题「{topic}」生成一份{lesson_type}教案。\n"
            f"课标/考点参考：\n{context or '（无）'}\n"
            "仅输出 JSON，字段：objectives(数组)、key_points(数组)、difficult_points(数组)、"
            "process(数组，每项 {stage,duration,content})、examples(数组)、exercises(数组)、homework(字符串)。"
        ),
        system="你是高中数学教研员，熟悉新课标，输出必须为合法 JSON，不要输出多余文字。",
    )
    if raw:
        cleaned = raw.strip()
        if cleaned.startswith("```"):
            cleaned = cleaned.strip("`")
            if cleaned.lower().startswith("json"):
                cleaned = cleaned[4:]
        start, end = cleaned.find("{"), cleaned.rfind("}")
        if start >= 0 and end > start:
            try:
                parsed = json.loads(cleaned[start : end + 1])
                if isinstance(parsed, dict) and parsed.get("objectives"):
                    plan = parsed
            except Exception:
                plan = None
    if plan is None:
        plan = _template_plan(topic, lesson_type, context)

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
