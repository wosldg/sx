"""M3 多课型教案生成服务（粗版）。"""

from __future__ import annotations

import json
import logging
import os
import re
from pathlib import Path
from typing import Any
from uuid import UUID

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.errors import BadRequestError, ForbiddenError, NotFoundError
from app.models import (
    LessonPlan,
    LessonPlanTemplate,
    MathKnowledgePoint,
    MathMethod,
    SchoolClass,
    User,
)
from app.services import analytics_service, exam_profile_service, weak_point_service
from app.services.question_service import _call_llm
from app.services.rag_service import retrieve as rag_retrieve
from app.services.rag_service import retrieve_chunks as rag_retrieve_chunks

logger = logging.getLogger(__name__)

# 各课型的生成指引（FR-10 多课型教案生成增强）
LESSON_TYPE_GUIDES: dict[str, dict[str, Any]] = {
    "新授课": {
        "name": "新授课模板",
        "description": "情境导入 → 新知探究 → 分层练习 → 小结作业，强调概念形成与例题递进",
        "stages": ["情境导入", "新知探究", "课堂训练", "小结作业"],
        "guide": "按「情境导入→新知探究→分层练习→小结作业」组织，突出概念形成过程与例题由浅入深。",
    },
    "习题课": {
        "name": "习题课模板",
        "description": "典型例题讲解 → 分层训练（基础/提升/综合）→ 错因剖析 → 方法归纳",
        "stages": ["例题讲解", "分层训练", "错因剖析", "方法归纳"],
        "guide": "按「典型例题讲解→基础/提升/综合分层训练→错因剖析→方法归纳」组织，突出解题通法与变式。",
    },
    "试卷讲评课": {
        "name": "试卷讲评课模板",
        "description": "考情分析 → 高频错点精讲 → 靶向训练 → 反思改进",
        "stages": ["考情分析", "错点精讲", "靶向训练", "反思改进"],
        "guide": "按「试卷考情与得分率分析→高频错误考点精讲→靶向变式训练→学生反思改进」组织，突出错因归类。",
    },
    "高三复习课": {
        "name": "高三复习课模板",
        "description": "知识网络建构 → 方法模型系统梳理 → 真题模拟训练 → 查缺补漏",
        "stages": ["知识网络", "方法梳理", "真题训练", "查缺补漏"],
        "guide": "按「知识网络建构→方法模型系统梳理→高考真题模拟训练→查缺补漏」组织，突出知识关联与应试策略。",
    },
}


# 内置教案模板库目录（同仓库 lesson_plan_templates/），可通过环境变量覆盖
from app.core.paths import project_root

_TEMPLATE_DIR = Path(
    os.environ.get("LESSON_PLAN_TEMPLATE_DIR")
    or (project_root() / "lesson_plan_templates")
)
# 允许上传的模板格式与大小上限
_UPLOADABLE_FORMATS = {"docx", "md", "txt"}
_MAX_UPLOAD_BYTES = 10 * 1024 * 1024  # 10 MB


def _load_builtin_templates() -> list[dict[str, Any]]:
    """加载内置模板：4 个课型引导模板 + lesson_plan_templates/templates.json 静态库。"""
    items: list[dict[str, Any]] = []
    for lt, meta in LESSON_TYPE_GUIDES.items():
        items.append(
            {
                "id": f"lesson-type:{lt}",
                "name": meta["name"],
                "format": "guide",
                "subject": "数学",
                "description": meta["description"],
                "chapters": [{"level": 1, "title": s} for s in meta["stages"]],
                "source": "builtin",
                "is_builtin": True,
                "can_delete": False,
            }
        )
    index_path = _TEMPLATE_DIR / "templates.json"
    if index_path.is_file():
        try:
            data = json.loads(index_path.read_text(encoding="utf-8"))
            for tpl in data.get("templates", []) or []:
                items.append(
                    {
                        "id": str(tpl.get("id")),
                        "name": tpl.get("name") or tpl.get("file_path") or "未命名模板",
                        "format": tpl.get("format") or "",
                        "subject": tpl.get("subject"),
                        "description": tpl.get("description"),
                        "chapters": tpl.get("chapters") or [],
                        "source": "builtin",
                        "is_builtin": True,
                        "can_delete": False,
                    }
                )
        except Exception:
            logger.warning("读取内置模板索引失败: %s", index_path, exc_info=True)
    return items


BUILTIN_TEMPLATES: list[dict[str, Any]] = _load_builtin_templates()


def _detect_heading_lines(text: str) -> list[dict[str, Any]]:
    """从纯文本按规则识别章节标题（md ATX 标题 / 第X章 / 一、 / 1.1 编号）。"""
    chapters: list[dict[str, Any]] = []
    for raw in text.splitlines():
        line = raw.strip()
        if not line or len(line) > 80:
            continue
        m = re.match(r"^(#{1,6})\s+(.+?)\s*#*\s*$", line)
        if m:
            chapters.append({"level": len(m.group(1)), "title": m.group(2).strip()})
            continue
        if re.match(r"^第[一二三四五六七八九十百千0-9]+[章节课单元课时篇]", line):
            chapters.append({"level": 1, "title": line})
            continue
        if re.match(r"^[一二三四五六七八九十]+、", line):
            chapters.append({"level": 2, "title": line})
            continue
        m = re.match(r"^(\d+(?:\.\d+)*)[\.、]\s+(.+)$", line)
        if m:
            level = min(m.group(1).count(".") + 1, 6)
            chapters.append({"level": level, "title": line})
    return chapters


def parse_template_chapters(text: str, fmt: str) -> list[dict[str, Any]]:
    """解析模板章节框架（md/txt 走通用标题识别规则）。"""
    del fmt
    return _detect_heading_lines(text)


def _extract_docx(data: bytes) -> tuple[str, list[dict[str, Any]]]:
    """用 python-docx 提取段落文本，并按 Word 标题样式（Heading N / 标题 N）识别章节。"""
    import io

    from docx import Document

    doc = Document(io.BytesIO(data))
    paragraphs = [p.text.strip() for p in doc.paragraphs if p.text and p.text.strip()]
    text = "\n".join(paragraphs)
    chapters: list[dict[str, Any]] = []
    for p in doc.paragraphs:
        title = p.text.strip()
        if not title:
            continue
        style_name = (p.style.name or "") if p.style is not None else ""
        m = re.match(r"^(?:Heading|标题)\s*(\d+)$", style_name)
        if m:
            chapters.append({"level": int(m.group(1)), "title": title})
    if not chapters:
        chapters = _detect_heading_lines(text)
    return text, chapters


def _template_row_to_dict(row: LessonPlanTemplate, can_delete: bool) -> dict[str, Any]:
    return {
        "id": str(row.id),
        "name": row.name,
        "format": row.format,
        "description": row.description,
        "chapters": list(row.chapters or []),
        "source": "upload",
        "is_builtin": False,
        "can_delete": can_delete,
        "created_by": str(row.created_by) if row.created_by else None,
        "created_at": row.created_at,
    }


async def list_template_library(session: AsyncSession, user: User | None) -> list[dict[str, Any]]:
    """返回内置模板 + 所有教师上传模板（共享浏览，删除权限另控）。"""
    items: list[dict[str, Any]] = list(BUILTIN_TEMPLATES)
    rows = list(
        (
            await session.scalars(
                select(LessonPlanTemplate).order_by(LessonPlanTemplate.created_at.desc())
            )
        ).all()
    )
    for row in rows:
        can_delete = bool(user) and (user.role == "admin" or row.created_by == user.id)
        items.append(_template_row_to_dict(row, can_delete))
    return items


async def find_template(session: AsyncSession, template_id: str) -> dict[str, Any] | None:
    """按 id 查模板：先内置（字符串 id），再上传库（UUID）。"""
    for tpl in BUILTIN_TEMPLATES:
        if tpl["id"] == template_id:
            return dict(tpl)
    try:
        uid = UUID(template_id)
    except (ValueError, AttributeError, TypeError):
        return None
    row = await session.get(LessonPlanTemplate, uid)
    if row is None:
        return None
    try:
        content_text = (row.content or b"").decode("utf-8", errors="ignore")
    except Exception:
        content_text = ""
    return {
        "id": str(row.id),
        "name": row.name,
        "format": row.format,
        "description": row.description,
        "chapters": list(row.chapters or []),
        "content_text": content_text,
        "source": "upload",
        "is_builtin": False,
    }


async def upload_template(
    session: AsyncSession,
    user: User,
    file_name: str,
    content: bytes,
    description: str | None = None,
) -> LessonPlanTemplate:
    """上传学校模板：校验格式、解析章节框架并持久化，仅上传者/管理员可删除。"""
    if len(content) > _MAX_UPLOAD_BYTES:
        raise BadRequestError("template_too_large", "模板文件过大（上限 10MB）")
    ext = file_name.rsplit(".", 1)[-1].lower() if "." in file_name else ""
    if ext not in _UPLOADABLE_FORMATS:
        raise BadRequestError(
            "template_invalid_format", "仅支持上传 .docx / .md / .txt 格式的模板文件"
        )
    if ext == "docx":
        try:
            _text, chapters = _extract_docx(content)
        except Exception:
            raise BadRequestError("template_parse_failed", "无法解析该 docx 文件，请检查文件是否损坏")
    else:
        try:
            text = content.decode("utf-8")
        except UnicodeDecodeError:
            text = content.decode("utf-8", errors="ignore")
        chapters = parse_template_chapters(text, ext)
    base_name = file_name.rsplit(".", 1)[0] if "." in file_name else file_name
    record = LessonPlanTemplate(
        name=base_name,
        format=ext,
        file_name=file_name,
        description=description,
        chapters=chapters,
        content=content,
        created_by=user.id,
    )
    session.add(record)
    await session.commit()
    await session.refresh(record)
    return record


async def delete_template(session: AsyncSession, user: User | None, template_id: str) -> None:
    """删除上传模板：内置不可删，上传模板仅上传者或管理员可删。"""
    if any(t["id"] == template_id for t in BUILTIN_TEMPLATES):
        raise ForbiddenError("builtin_template_cannot_delete", "内置模板不可删除")
    try:
        uid = UUID(template_id)
    except (ValueError, AttributeError, TypeError):
        raise NotFoundError("template_not_found", "模板不存在")
    row = await session.get(LessonPlanTemplate, uid)
    if row is None:
        raise NotFoundError("template_not_found", "模板不存在")
    if user is None or (user.role != "admin" and row.created_by != user.id):
        raise ForbiddenError("no_template_delete_access", "仅模板上传者或管理员可删除")
    await session.delete(row)
    await session.commit()


async def _build_class_context(session: AsyncSession, class_id: UUID, user: User) -> dict[str, Any]:
    """复用班级薄弱考点与学情报告数据，拼出班级学情摘要（无数据时不报错）。"""
    weak = await weak_point_service.get_weak_points(session, class_id, user, top_n=5)
    top_points = [
        {
            "point_code": p["point_code"],
            "point_name": p.get("point_name") or p["point_code"],
            "error_rate": p["error_rate"],
            "top_error_types": p.get("top_error_types") or [],
        }
        for p in (weak.get("weak_points") or [])[:5]
    ]
    reports = await analytics_service.list_reports(session, class_id=class_id, limit=1)
    latest_report = reports[0] if reports else None
    report_payload: dict[str, Any] = (latest_report.payload or {}) if latest_report else {}
    return {
        "class_id": str(class_id),
        "class_name": weak.get("class_name"),
        "total_submissions": weak.get("total_submissions", 0),
        "diagnosed_submissions": weak.get("diagnosed_submissions", 0),
        "notebook_count": weak.get("notebook_count", 0),
        "weak_points": top_points,
        "error_type_distribution": weak.get("error_type_distribution") or {},
        "latest_report_id": str(latest_report.id) if latest_report else None,
        "report_weak_points": report_payload.get("weak_points") or [],
        "has_data": bool(top_points)
        or bool(weak.get("diagnosed_submissions"))
        or bool(weak.get("notebook_count")),
    }


def _format_rate(rate: float) -> str:
    return f"{round(rate * 100, 1)}%"


def _render_class_prompt_section(class_name: str, class_context: dict[str, Any]) -> str:
    """把班级学情摘要渲染为注入 LLM prompt 的文本段落。"""
    lines = [f"班级学情依据（授课班级：{class_name}）："]
    if not class_context.get("has_data"):
        lines.append("- 该班级暂无可用学情数据，请按常规教学设计生成。")
        return "\n".join(lines)
    if class_context.get("weak_points"):
        lines.append("- Top 薄弱考点（按错误率排序）：")
        for p in class_context["weak_points"]:
            types = "、".join(p["top_error_types"]) if p["top_error_types"] else "未分类"
            lines.append(
                f"  - {p['point_name']}（错误率 {_format_rate(p['error_rate'])}，高频错因：{types}）"
            )
    dist = class_context.get("error_type_distribution") or {}
    if dist:
        top_dist = "、".join(f"{k}×{v}" for k, v in list(dist.items())[:5])
        lines.append(f"- 班级整体高频错因：{top_dist}")
    lines.append("请结合以上班级学情设计教案，针对薄弱考点在授课过程中安排针对性强化与错因剖析。")
    return "\n".join(lines)


def _render_class_text_section(class_context: dict[str, Any]) -> list[str]:
    """把班级学情摘要渲染为教案全文的「学情依据」小节。"""
    lines = ["\n## 十一、学情依据"]
    if not class_context.get("has_data"):
        lines.append("该班级暂无可用学情数据。")
        return lines
    lines.append(f"- 授课班级：{class_context.get('class_name') or '未知'}")
    lines.append(
        f"- 数据量：提交 {class_context.get('total_submissions', 0)} 份，"
        f"已诊断 {class_context.get('diagnosed_submissions', 0)} 份，"
        f"错题本 {class_context.get('notebook_count', 0)} 条"
    )
    if class_context.get("weak_points"):
        lines.append("- Top 薄弱考点：")
        for p in class_context["weak_points"]:
            types = "、".join(p["top_error_types"]) if p["top_error_types"] else "未分类"
            lines.append(
                f"  - {p['point_name']}（错误率 {_format_rate(p['error_rate'])}，高频错因：{types}）"
            )
    dist = class_context.get("error_type_distribution") or {}
    if dist:
        top_dist = "、".join(f"{k}×{v}" for k, v in list(dist.items())[:5])
        lines.append(f"- 班级整体高频错因：{top_dist}")
    if class_context.get("latest_report_id"):
        lines.append(f"- 依据最新班级学情报告（ID：{class_context['latest_report_id']}）。")
    return lines


# 用于识别模板中「教学环节」类章节的关键词
_STAGE_HINTS = (
    "导入", "引入", "探究", "建构", "讲解", "精讲", "训练", "练习", "检测", "自测",
    "小结", "评价", "反思", "吸引", "解释", "迁移", "考情", "错点", "错因", "剖析",
    "靶向", "网络", "真题", "查缺", "方法", "归纳", "分层", "讨论", "展示", "巩固",
    "梳理", "应用", "拓展",
)
_NON_STAGE_HINTS = ("教学目标", "教学重难点", "板书设计", "作业布置", "基本信息", "备课", "学习单", "教学方法")


def _strip_heading_no(title: str) -> str:
    return re.sub(r"^(?:#{1,6}\s*|第[一二三四五六七八九十0-9]+[章节课单元课时篇]|(?:\d+(?:\.\d+)*)[\.、]|[一二三四五六七八九十]+、)\s*", "", title or "").strip()


def _template_outline(tpl: dict[str, Any] | None, lesson_type: str) -> list[dict[str, Any]]:
    """统一取模板章节框架：上传模板/内置 PDF 模板用 chapters；课型引导模板用对应课型环节。"""
    if tpl:
        chs = tpl.get("chapters") or []
        if chs:
            return [
                {"level": max(1, min(int(c.get("level", 1)), 6)), "title": str(c.get("title", "")).strip()}
                for c in chs
                if str(c.get("title", "")).strip()
            ]
        if str(tpl.get("id", "")).startswith("lesson-type:"):
            stages = LESSON_TYPE_GUIDES.get(lesson_type, {}).get("stages", [])
            return [{"level": 2, "title": s} for s in stages]
    return []


def _process_stage_titles(outline: list[dict[str, Any]], lesson_type: str) -> list[str]:
    """从模板章节框架中提取教学环节列表；层级更深的子标题优先作为课堂环节。"""
    sub = [c["title"] for c in outline if c["level"] >= 3]
    if sub:
        return sub
    prefixed = [
        _strip_heading_no(c["title"]).split("：", 1)[1].strip()
        for c in outline
        if _strip_heading_no(c["title"]).startswith(("教学过程：", "教学流程："))
    ]
    if prefixed:
        return prefixed
    candidates = [
        c["title"] for c in outline
        if c["level"] <= 2
        and any(h in c["title"] for h in _STAGE_HINTS)
        and not any(h in c["title"] for h in _NON_STAGE_HINTS)
    ]
    if any("教学过程" in c["title"] or "教学流程" in c["title"] for c in outline):
        return list(LESSON_TYPE_GUIDES.get(lesson_type, {}).get("stages", [])) or candidates
    return candidates or list(LESSON_TYPE_GUIDES.get(lesson_type, {}).get("stages", []))


def _stage_duration(total_minutes: int, idx: int, count: int) -> str:
    if count <= 0:
        return "5分钟"
    base = total_minutes // count
    rem = total_minutes - base * count
    return f"{base + (1 if idx < rem else 0)}分钟"


def _template_plan(
    topic: str,
    lesson_type: str,
    context: str,
    tpl: dict[str, Any] | None = None,
    extras: dict[str, Any] | None = None,
) -> dict:
    """按所选模板章节框架 + 对话提取参数生成教案内容（无 LLM 时仍保证模板差异化）。"""
    extras = extras or {}
    kps = [str(x).strip() for x in (extras.get("knowledge_points") or []) if str(x).strip()]
    kp_text = "、".join(kps) if kps else topic
    hours = extras.get("class_hours") or 1
    level_text = str(extras.get("class_level_description") or "常规班级").strip()
    outline = _template_outline(tpl, lesson_type)
    stage_titles = _process_stage_titles(outline, lesson_type)
    total_minutes = max(15, int(hours) * 45)
    tpl_name = (tpl or {}).get("name") or "默认结构"

    objectives = [
        f"能结合具体实例，用数学语言准确表述「{kp_text}」的定义、性质与成立条件（数学抽象）。",
        f"能运用「{kp_text}」规范完成给定问题的推导与证明，写出每一步依据（逻辑推理、数学运算）。",
        f"能在{level_text}的变式或综合情境中，按「{tpl_name}」的学习路径选择合适方法解决问题并反思适用范围（数学建模、直观想象）。",
    ]
    key_points = (
        [f"{kp} 的核心概念、适用条件与规范表达" for kp in kps]
        if kps
        else [f"{topic}的定义、定理及其成立条件", f"{topic}的基本解题步骤与规范表达"]
    )
    difficult_points = [
        f"{kp_text}在含参数或综合变式情境中的灵活迁移与分类讨论",
        f"针对{level_text}易错点，把握「{kp_text}」的等价转化与严谨表述",
    ]
    teaching_methods = _default_teaching_methods()
    if "5E" in tpl_name or "探究" in tpl_name:
        teaching_methods = "5E 探究式教学、问题驱动、小组合作、当堂评价"
    elif lesson_type == "习题课":
        teaching_methods = "典例示范、分层训练、错因归类、变式拓展"
    elif lesson_type == "试卷讲评课":
        teaching_methods = "考情数据诊断、错点精讲、靶向变式、自主反思"
    elif lesson_type == "高三复习课":
        teaching_methods = "知识网络建构、方法模型提炼、真题限训、查缺补漏"

    process = [
        _stage_block(title, _stage_duration(total_minutes, i, len(stage_titles)), topic, kp_text, level_text)
        for i, title in enumerate(stage_titles)
    ]
    examples = [
        f"例1（{stage_titles[0] if stage_titles else '基础'}）：围绕「{kp_text}」的概念辨析题，写出已知、求证与规范解答。",
        f"例2（变式）：结合{level_text}学情，设计「{kp_text}」在含参数情境中的综合应用题，对比两种解法的适用条件。",
    ]
    if lesson_type == "习题课":
        examples.append("例3（错因剖析）：呈现学生典型错解，定位概念误用与步骤跳漏并给出订正。")
    exercises = [
        f"练习1（基础）：直接运用「{kp_text}」完成 2 道判断与计算题，规范书写依据。",
        f"练习2（提升，适配{level_text}）：「{kp_text}」变式迁移题，要求说明关键转化步骤。",
    ]
    board_design = (
        f"课题：{topic}（{lesson_type}）\n"
        f"模板依据：{tpl_name}｜课时：{hours} 课时｜知识点：{kp_text}\n"
        f"一、知识结构：{ ' → '.join(stage_titles[:4]) or '定义 → 性质 → 应用' }\n"
        "二、核心结论：关键定义、定理及成立条件\n"
        "三、典型例题：规范解题步骤（标注每步依据）\n"
        "四、方法归纳：通性通法与易错提醒"
    )
    homework = (
        f"按「{tpl_name}」的要求完成「{kp_text}」分层作业（必做+选做，共 {hours} 课时配套），"
        f"结合{level_text}整理本节课错题与易错点。"
    )
    reflection = _default_reflection(topic, key_points, difficult_points, level_text, tpl_name, stage_titles)

    plan: dict[str, Any] = {
        "objectives": objectives,
        "key_points": key_points,
        "difficult_points": difficult_points,
        "teaching_methods": teaching_methods,
        "process": process,
        "examples": examples,
        "exercises": exercises,
        "board_design": board_design,
        "homework": homework,
        "reflection": reflection,
        "knowledge_context": context,
    }
    if outline:
        plan["template_sections"] = _synthesize_template_sections(
            outline, plan, topic, lesson_type, tpl_name
        )
    return plan


def _render_extras_text_section(extras: dict[str, Any] | None) -> list[str]:
    if not extras:
        return []
    body: list[str] = []
    if extras.get("class_hours"):
        body.append(f"- 课时数：{extras['class_hours']} 课时")
    if extras.get("knowledge_points"):
        body.append("- 知识点：" + "、".join(extras["knowledge_points"]))
    if extras.get("class_level_description"):
        body.append(f"- 班级层次与描述：{extras['class_level_description']}")
    tpl = extras.get("template")
    if tpl:
        body.append(f"- 参考模板：{tpl.get('name')}（ID：{tpl.get('id')}）")
    if not body:
        return []
    return ["\n## 十二、生成参数"] + body


def _default_objectives(topic: str) -> list[str]:
    return [
        f"能结合具体实例，用数学语言准确表述「{topic}」的定义与成立条件（数学抽象）。",
        f"能运用「{topic}」的定义/定理，规范完成给定问题的推导与证明，并说明每一步依据（逻辑推理、数学运算）。",
        f"能在变式或综合情境中选择合适方法解决「{topic}」相关问题，并反思解题思路的适用范围（数学建模、直观想象）。",
    ]


def _default_teaching_methods() -> str:
    return "问题驱动讲授法、启发式探究、讲练结合、分层训练"


# 各环节差异化兜底文案：按「环节名 + 课题」生成有区分度的内容，禁止所有环节复用同一句套话
_STAGE_TEMPLATES: dict[str, dict[str, str]] = {
    "情境导入": {
        "teacher_activity": "创设与{topic}相关的生活情境或复习旧知，提出驱动性问题，引出本节课课题。",
        "student_activity": "观察情境、回忆旧知，思考并回答驱动问题，说出对{topic}的初步感受或疑问。",
        "design_intent": "通过真实情境激活已有经验，制造认知冲突，激发学习{topic}的内在动机。",
    },
    "新知探究": {
        "teacher_activity": "引导学生观察、比较、归纳，逐步抽象出{topic}的定义与定理，板书关键结论并强调成立条件。",
        "student_activity": "动手操作或独立思考后小组交流，尝试用自己的语言表述{topic}的定义，完成从特例到一般的归纳。",
        "design_intent": "经历概念形成过程，发展数学抽象与逻辑推理，突破{topic}定义这一教学重点。",
    },
    "典例剖析": {
        "teacher_activity": "选取典型例题，示范运用{topic}解题的规范步骤，追问每一步依据，提炼通性通法。",
        "student_activity": "先独立尝试解题，再对照教师示范修正表达，归纳{topic}的解题套路与易错点。",
        "design_intent": "将{topic}的方法显性化、规范化，培养逻辑推理与数学运算的严谨性。",
    },
    "课堂训练": {
        "teacher_activity": "布置分层练习（基础+提升），巡视收集典型错例，针对性点评并强调{topic}的适用边界。",
        "student_activity": "限时完成练习，同桌互批，针对错例说出错因并订正，体会{topic}在不同情境下的用法。",
        "design_intent": "通过分层训练检测{topic}目标达成度，暴露并纠正共性错误，突破教学难点。",
    },
    "课堂小结": {
        "teacher_activity": "引导学生梳理{topic}的知识结构、方法与易错点，以思维导图形式板书归纳。",
        "student_activity": "自主回顾本节课所学，用自己的话总结{topic}的要点，提出仍存疑问的地方。",
        "design_intent": "系统化建构{topic}的认知结构，培养反思归纳能力，为后续迁移学习铺垫。",
    },
    "小结作业": {
        "teacher_activity": "梳理{topic}的知识与方法，明确分层作业要求，提示预习方向。",
        "student_activity": "记录作业，回顾本节课要点，提出遗留疑问。",
        "design_intent": "巩固{topic}课堂成果，通过分层作业实现差异化巩固。",
    },
}


def _stage_block(
    stage: str,
    duration: str,
    topic: str,
    kp_text: str | None = None,
    level_text: str | None = None,
) -> dict[str, Any]:
    """按环节名生成差异化的教师活动/学生活动/设计意图，未知环节也用「环节名+课题」兜底。"""
    focus = kp_text or topic
    level = level_text or "本班"
    clean = _strip_heading_no(stage)
    tpl = _STAGE_TEMPLATES.get(clean) or _STAGE_TEMPLATES.get(stage)
    content_base = f"{clean}：{focus}"
    if not tpl:
        return {
            "stage": clean,
            "duration": duration,
            "content": content_base,
            "teacher_activity": f"围绕「{clean}」环节，结合{topic}与「{focus}」组织教学，提出针对性问题并示范关键步骤，兼顾{level}的接受度。",
            "student_activity": f"在「{clean}」环节中思考「{focus}」相关问题，动手尝试并与同伴交流思路，记录疑点。",
            "design_intent": f"通过「{clean}」环节落实{topic}的教学目标，由浅入深推进学习进程，适配{level}的认知水平。",
        }
    return {
        "stage": clean,
        "duration": duration,
        "content": content_base,
        "teacher_activity": tpl["teacher_activity"].replace("{topic}", focus),
        "student_activity": tpl["student_activity"].replace("{topic}", focus),
        "design_intent": tpl["design_intent"].replace("{topic}", focus),
    }


def _default_board_design(topic: str) -> str:
    return (
        f"课题：{topic}\n"
        "一、知识结构（思维导图）：定义 → 性质/定理 → 应用\n"
        "二、核心结论：关键定义、定理及成立条件\n"
        "三、典型例题：规范解题步骤（标注每步依据）\n"
        "四、方法归纳：通性通法与解题套路\n"
        "五、易错提醒：共性错误与注意事项"
    )


def _default_reflection(
    topic: str,
    key_points=None,
    difficult_points=None,
    level_text: str = "本班",
    tpl_name: str = "默认结构",
    stage_titles: list[str] | None = None,
) -> str:
    kp = "、".join(key_points) if key_points else f"{topic}的定义与定理"
    dp = "、".join(difficult_points) if difficult_points else f"{topic}的综合应用"
    flow = " → ".join(stage_titles[:5]) if stage_titles else "情境导入 → 新知探究 → 课堂训练 → 小结作业"
    return (
        f"本节课围绕{topic}展开，按「{tpl_name}」的教学路径（{flow}）重点落实了「{kp}」。"
        f"结合{level_text}的课堂反馈看，学生在「{dp}」上仍存在困难，部分同学对成立条件的把握不够严谨、"
        "规范表达有待加强。后续教学需：①针对共性错例安排二次强化；"
        "②增加含参数或变式的分层训练；③加强解题步骤板演与个别辅导，"
        "切实提升逻辑推理与数学运算素养。"
    )


def _process_table_lines(plan: dict) -> list[str]:
    def _md_cell(text: Any) -> str:
        return str(text or "").replace("|", "\\|").replace("\n", " ")

    lines = [
        "| 环节 | 时间 | 教师活动 | 学生活动 | 设计意图 |",
        "| --- | --- | --- | --- | --- |",
    ]
    for stage in plan.get("process", []):
        cells = [
            _md_cell(stage.get("stage", "")),
            _md_cell(stage.get("duration", "")),
            _md_cell(stage.get("teacher_activity") or stage.get("content", "")),
            _md_cell(stage.get("student_activity", "")),
            _md_cell(stage.get("design_intent", "")),
        ]
        lines.append("| " + " | ".join(cells) + " |")
    if not plan.get("process"):
        lines.append("| （待补充） | | | | |")
    return lines


def _section_body(
    clean: str,
    title: str,
    plan: dict,
    topic: str,
    lesson_type: str,
    tpl_name: str,
    stage_titles: list[str],
) -> tuple[list[str], bool]:
    """按模板章节语义生成该栏目的正文；返回（正文行，是否为教学过程表）。"""
    def _bullets(items: Any) -> list[str]:
        return [f"- {x}" for x in (items or [])] or ["- （待补充）"]

    objectives = plan.get("objectives") or []
    key_points = plan.get("key_points") or []
    difficult_points = plan.get("difficult_points") or []
    kp_text = "、".join(str(x) for x in (plan.get("knowledge_points") or key_points)) or topic
    level_text = str(plan.get("class_level_description") or "本班")

    # 章节本身就是课堂环节（如 5E 的「吸引/探究」、上传模板的「概念建构」或「教学过程：情境引入」）
    stage_key = clean.split("：", 1)[1].strip() if clean.startswith(("教学过程", "教学流程")) and "：" in clean else clean
    matched_stage = next((s for s in plan.get("process", []) if _strip_heading_no(s.get("stage", "")) == stage_key), None)
    if matched_stage and not any(h in clean for h in ("教学目标", "板书", "作业", "反思")):
        return (
            [
                f"时间：{matched_stage.get('duration', '')}",
                f"教师活动：{matched_stage.get('teacher_activity', '')}",
                f"学生活动：{matched_stage.get('student_activity', '')}",
                f"设计意图：{matched_stage.get('design_intent', '')}",
            ],
            False,
        )

    if "教学目标" in clean or "学习目标" in clean or "课程目标" in clean:
        if "知识与技能" in clean or "知识技能" in clean:
            return _bullets(objectives[:1]), False
        if "过程与方法" in clean:
            return _bullets(objectives[1:2]), False
        if "情感态度" in clean or "价值观念" in clean:
            return _bullets(objectives[2:3]), False
        return _bullets(objectives), False
    if "重点" in clean and "难点" in clean:
        return [f"重点：{'；'.join(str(x) for x in key_points)}", f"难点：{'；'.join(str(x) for x in difficult_points)}"], False
    if "重点" in clean:
        return _bullets(key_points), False
    if "难点" in clean:
        return _bullets(difficult_points), False
    if "教学方法" in clean or "教学策略" in clean:
        return [str(plan.get("teaching_methods") or _default_teaching_methods())], False
    if "教学过程" in clean or "教学流程" in clean or "教学环节" in clean:
        return [str(plan.get("teaching_methods") or "")], True if stage_titles else False
    if "例题" in clean or "典例" in clean:
        return _bullets(plan.get("examples")), False
    if "练习" in clean or "检测" in clean or "自测" in clean or "巩固" in clean:
        return _bullets(plan.get("exercises")), False
    if "板书" in clean:
        return str(plan.get("board_design") or "").splitlines(), False
    if "作业" in clean:
        return [str(plan.get("homework") or "")], False
    if "反思" in clean or "评价" in clean:
        return [str(plan.get("reflection") or "")], False
    if "学情" in clean or "备课" in clean:
        return [
            f"授课对象：{level_text}；课型：{lesson_type}；依据模板「{tpl_name}」组织教学。",
            f"学生已具备「{topic}」相关前置知识，需重点突破：{'；'.join(str(x) for x in difficult_points)}。",
        ], False
    if "准备" in clean or "基本信息" in clean:
        return [
            f"课题：{topic}｜课型：{lesson_type}｜课时：{plan.get('class_hours') or 1} 课时",
            f"核心知识点：{kp_text}",
            f"模板依据：{tpl_name}",
        ], False
    # 其余模板特色栏目（知识梳理、史料实证、学习单、观念取向等）
    return [
        f"依据「{tpl_name}」的「{title}」栏目要求，围绕{topic}与「{kp_text}」展开：",
        f"- 结合{level_text}学情，明确本栏目对应的核心概念、方法与达成标准。",
        f"- 衔接后续环节（{' → '.join(stage_titles[:4]) or '课堂训练 → 小结作业'}），形成完整的{lesson_type}学习链条。",
    ], False


def _synthesize_template_sections(
    outline: list[dict[str, Any]],
    plan: dict,
    topic: str,
    lesson_type: str,
    tpl_name: str,
) -> list[dict[str, Any]]:
    stage_titles = [_strip_heading_no(s.get("stage", "")) for s in plan.get("process", [])]
    sections: list[dict[str, Any]] = []
    for ch in outline:
        clean = _strip_heading_no(ch["title"])
        body, process_table = _section_body(clean, ch["title"], plan, topic, lesson_type, tpl_name, stage_titles)
        sections.append(
            {
                "level": ch["level"],
                "title": ch["title"],
                "body": body,
                "process_table": process_table,
            }
        )
    return sections


def _render_template_text(
    topic: str,
    lesson_type: str,
    plan: dict,
    tpl_name: str,
    class_context: dict[str, Any] | None = None,
    extras: dict[str, Any] | None = None,
) -> str:
    """严格按模板章节顺序与层级渲染教案全文，保证不同模板产出显著不同结构。"""
    lines = [f"# {topic}（{lesson_type}）教案", "", f"> 教案模板：{tpl_name}", ""]
    table_level: int | None = None
    for sec in plan.get("template_sections") or []:
        level = min(max(int(sec.get("level", 2)), 2), 6)
        if table_level is not None and level > table_level:
            # 子环节已包含在上级「教学过程」表中，避免重复渲染
            continue
        table_level = level if sec.get("process_table") else None
        lines.append(f"{'#' * level} {sec.get('title', '')}")
        if sec.get("process_table"):
            lines.extend(_process_table_lines(plan))
        else:
            lines.extend(str(x) for x in (sec.get("body") or []))
        lines.append("")
    if class_context is not None:
        lines.extend(_render_class_text_section(class_context))
    if extras:
        lines.extend(_render_extras_text_section(extras))
    return "\n".join(lines).strip() + "\n"


def enrich_plan_content(plan: dict, topic: str = "", lesson_type: str = "") -> dict:
    """补齐教案文档视图所需字段；旧数据缺字段时用现有内容兜底，不覆盖已有值。"""
    if not isinstance(plan, dict):
        return plan
    out = dict(plan)
    topic_safe = topic or str(out.get("topic", ""))
    out.setdefault("objectives", [])
    out.setdefault("key_points", [])
    out.setdefault("difficult_points", [])
    out.setdefault("examples", [])
    out.setdefault("exercises", [])
    out.setdefault("homework", "")
    if not out.get("objectives"):
        out["objectives"] = _default_objectives(topic_safe)
    if not out.get("teaching_methods"):
        out["teaching_methods"] = _default_teaching_methods()
    if not out.get("board_design"):
        out["board_design"] = _default_board_design(topic_safe)
    if not out.get("reflection"):
        out["reflection"] = _default_reflection(
            topic_safe, out.get("key_points"), out.get("difficult_points")
        )
    process = out.get("process")
    if isinstance(process, list):
        enriched: list[dict[str, Any]] = []
        for item in process:
            if not isinstance(item, dict):
                continue
            it = dict(item)
            stage_name = str(it.get("stage") or "")
            duration = str(it.get("duration") or "")
            content_text = str(it.get("content") or "")
            # 缺字段时按「环节名 + 课题」生成有区分度的内容，禁止统一套用固定句子
            fb = _stage_block(stage_name, duration, topic_safe)
            if not it.get("teacher_activity"):
                it["teacher_activity"] = content_text or fb["teacher_activity"]
            if not it.get("student_activity"):
                it["student_activity"] = fb["student_activity"]
            if not it.get("design_intent"):
                it["design_intent"] = fb["design_intent"]
            it.setdefault("stage", stage_name)
            it.setdefault("duration", duration)
            enriched.append(it)
        out["process"] = enriched
    else:
        out["process"] = []
    return out


def _assemble_text(
    topic: str,
    lesson_type: str,
    plan: dict,
    class_context: dict[str, Any] | None = None,
    extras: dict[str, Any] | None = None,
) -> str:
    if plan.get("template_sections"):
        tpl_name = str((plan.get("template") or {}).get("name") or "所选模板")
        return _render_template_text(topic, lesson_type, plan, tpl_name, class_context, extras)

    def _md_cell(text: Any) -> str:
        return str(text or "").replace("|", "\\|").replace("\n", " ")

    lines = [f"# {topic}（{lesson_type}）教案", ""]
    lines.append("## 一、教学目标")
    lines += [f"- {item}" for item in plan.get("objectives", [])] or ["- （待补充）"]
    lines.append("\n## 二、教学重点")
    lines += [f"- {item}" for item in plan.get("key_points", [])] or ["- （待补充）"]
    lines.append("\n## 三、教学难点")
    lines += [f"- {item}" for item in plan.get("difficult_points", [])] or ["- （待补充）"]
    lines.append("\n## 四、教学方法")
    lines.append(str(plan.get("teaching_methods") or "（待补充）"))
    lines.append("\n## 五、教学过程")
    lines.append("| 环节 | 时间 | 教师活动 | 学生活动 | 设计意图 |")
    lines.append("| --- | --- | --- | --- | --- |")
    for stage in plan.get("process", []):
        cells = [
            _md_cell(stage.get("stage", "")),
            _md_cell(stage.get("duration", "")),
            _md_cell(stage.get("teacher_activity") or stage.get("content", "")),
            _md_cell(stage.get("student_activity", "")),
            _md_cell(stage.get("design_intent", "")),
        ]
        lines.append("| " + " | ".join(cells) + " |")
    if not plan.get("process"):
        lines.append("| （待补充） | | | | |")
    lines.append("\n## 六、典型例题")
    lines += [f"- {item}" for item in plan.get("examples", [])] or ["- （待补充）"]
    lines.append("\n## 七、课堂练习")
    lines += [f"- {item}" for item in plan.get("exercises", [])] or ["- （待补充）"]
    lines.append("\n## 八、板书设计")
    lines.append(str(plan.get("board_design") or "（待补充）"))
    lines.append("\n## 九、作业布置")
    lines.append(str(plan.get("homework") or "（待补充）"))
    lines.append("\n## 十、教学反思")
    lines.append(str(plan.get("reflection") or "（待补充）"))
    if class_context is not None:
        lines.extend(_render_class_text_section(class_context))
    if extras:
        lines.extend(_render_extras_text_section(extras))
    return "\n".join(lines)


async def generate(
    session: AsyncSession, payload: dict[str, Any], user: User | None = None
) -> LessonPlan:
    topic: str = payload["topic"]
    lesson_type: str = payload.get("lesson_type", "新授课")
    point_codes: list[str] = list(payload.get("point_codes") or [])
    class_id: UUID | None = payload.get("class_id")
    # 扩展可选字段：均不传时保持原生成逻辑
    class_hours = payload.get("class_hours")
    knowledge_points: list[str] = payload.get("knowledge_points") or []
    class_level_description: str | None = payload.get("class_level_description")
    template_id: str | None = payload.get("template_id")

    # 授课班级：仅本班班主任或管理员可关联，通过后复用班级学情数据注入 prompt
    class_context: dict[str, Any] | None = None
    class_prompt_section = ""
    if class_id is not None:
        school_class = await session.get(SchoolClass, class_id)
        if school_class is None:
            raise NotFoundError("class_not_found", "班级不存在")
        if user is None or (user.role != "admin" and school_class.teacher_id != user.id):
            raise ForbiddenError("no_class_access", "仅本班班主任或管理员可为该班级生成教案")
        class_context = await _build_class_context(session, class_id, user)
        class_prompt_section = _render_class_prompt_section(school_class.name, class_context)

    hits = await rag_retrieve(session, topic, top_k=3)
    # 考点定位：未指定 point_codes 时用检索结果自动填充
    if not point_codes:
        point_codes = [h["point_code"] for h in hits[:2] if h.get("point_code")]

    # 考点资料 / 解题方法 / 高考考情 / 同课型切片（移植自远程增强；失败则退化为基础检索）
    kp_text = ""
    method_lines: list[str] = []
    exam_text = ""
    ref_lines: list[str] = []
    try:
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
                f"- {r.point_code} {r.name}（{r.theme or ''}｜难度 {r.level or '-'}｜"
                f"素养 {'、'.join(r.literacy or []) or '-'}）\n"
                f"  课标要求：{r.standard or '（无）'}\n"
                f"  定义：{r.definition or '（无）'}\n"
                f"  关键词：{'、'.join(r.keywords or []) or '（无）'}"
            )
        if not kp_lines:
            kp_lines = [
                f"- {h['name']}（{h.get('point_code', '')}）："
                f"{h.get('standard') or h.get('definition') or ''}"
                for h in hits
            ]
        kp_text = "\n".join(kp_lines)

        # 解题方法（仅取 quality_flag=ok）
        if point_codes:
            methods = (
                await session.scalars(
                    select(MathMethod)
                    .where(
                        MathMethod.point_code.in_(point_codes),
                        MathMethod.quality_flag == "ok",
                    )
                    .limit(8)
                )
            ).all()
            method_lines = [
                f"- [{m.title}] {(m.description or '')[:160]}"
                f"（失效提醒：{(m.fix_advice or '')[:80]}）"
                for m in methods
            ]

        # 高考考情
        exam_text = await exam_profile_service.format_for_prompt(
            session, point_codes, kp_names
        )

        # 同课型教案环节参考
        refs = await rag_retrieve_chunks(
            session, f"{topic} {lesson_type}", chunk_types=["lesson_plan"], top_k=3
        )
        ref_lines = [
            f"- {r['title']}：{r['text'][:260].replace(chr(10), ' ')}" for r in refs
        ]
    except Exception as exc:
        logger.warning("教案生成知识库增强失败，退化为基础检索: %s", exc)

    context = kp_text or "\n".join(
        f"{h['name']}：{h.get('standard') or h.get('definition') or ''}" for h in hits
    )

    # 模板章节框架（template_id 指向内置、课型引导或上传模板）
    tpl: dict[str, Any] | None = None
    template_ref: dict[str, Any] | None = None
    template_prompt_section = ""
    if template_id:
        tpl = await find_template(session, template_id)
        if tpl is None:
            raise NotFoundError("template_not_found", "模板不存在")
        template_ref = {
            "id": tpl["id"],
            "name": tpl["name"],
            "format": tpl.get("format"),
            "source": tpl.get("source"),
        }
    outline = _template_outline(tpl, lesson_type)
    if outline:
        tpl_lines = [
            f"必须严格按所选模板「{(tpl or {}).get('name', '课型引导模板')}」的章节与顺序组织教案，"
            "不得改用其他固定结构："
        ]
        for c in outline:
            indent = "  " * max(c["level"] - 1, 0)
            tpl_lines.append(f"{indent}- {c['title']}")
        if tpl and tpl.get("content_text"):
            tpl_lines.append("模板原文栏目说明（仅作栏目写法参考，不得照搬其中的旧课题与例题）：")
            tpl_lines.append(tpl["content_text"][:1500])
        template_prompt_section = "\n".join(tpl_lines)

    # 扩展参数注入 prompt
    extra_parts: list[str] = []
    if class_hours:
        extra_parts.append(f"课时数：{class_hours} 课时")
    if knowledge_points:
        extra_parts.append("知识点：" + "、".join(knowledge_points))
    if class_level_description:
        extra_parts.append(f"班级层次与描述：{class_level_description}")
    extra_prompt_section = "\n".join(extra_parts)

    plan: dict | None = None
    guide = LESSON_TYPE_GUIDES.get(lesson_type, {}).get("guide", "")
    prompt = (
        f"请为高中数学课题「{topic}」生成一份{lesson_type}教案。\n"
        f"课型要求：{guide}\n"
        f"课标/考点参考：\n{context or '（无）'}\n"
    )
    if kp_text:
        prompt += f"【考点资料（必须引用，point_code 只能用下列编码）】\n{kp_text}\n\n"
    if method_lines:
        prompt += (
            "【解题方法参考（例题讲解与变式设计可借鉴）】\n"
            + "\n".join(method_lines)
            + "\n\n"
        )
    if exam_text:
        prompt += (
            f"【高考考情（仅下列考点有数据，无数据写「暂无考情数据」，不得编造）】\n"
            f"{exam_text}\n\n"
        )
    if ref_lines:
        prompt += (
            "【同课型教案环节参考（仅参考环节写法，不要照抄）】\n"
            + "\n".join(ref_lines)
            + "\n\n"
        )
    if class_prompt_section:
        prompt += f"{class_prompt_section}\n"
    if extra_prompt_section:
        prompt += f"{extra_prompt_section}\n"
    if template_prompt_section:
        prompt += f"{template_prompt_section}\n"
    prompt += (
        "仅输出 JSON，字段：template_sections(数组，每项含 level 数字、title 字符串、"
        "body 字符串数组，按所选模板章节顺序逐项输出，.template_sections 的 title 必须与模板章节一致)、"
        "objectives(数组)、key_points(数组)、difficult_points(数组)、"
        "teaching_methods(字符串，教学方法)、"
        "process(数组，每项含 stage(环节)、duration(时间)、teacher_activity(教师活动)、"
        "student_activity(学生活动)、design_intent(设计意图)，stage 名称须取自模板中的教学环节)、"
        "examples(数组，典型例题)、exercises(数组，课堂练习)、"
        "board_design(字符串，板书设计)、homework(字符串，作业布置)、"
        "reflection(字符串，教学反思)。\n"
        "内容质量硬性要求（必须遵守，否则视为不合格）：\n"
        "1. 严格按所选模板的栏目和环节生成内容，模板不同则章节结构、栏目正文与生成的例题/练习必须不同；"
        "不得无视模板套用统一十大章节。\n"
        "2. objectives 恰好 3 条，按数学核心素养（数学抽象/逻辑推理/数学建模/直观想象/数学运算/数据分析）撰写，"
        "每条都要具体、可观察、可测量，写明行为动词与达成条件，例如「能利用定义证明函数在给定区间上的单调性」，"
        "严禁出现「理解并掌握」「体会」「了解」等空泛表述。\n"
        "3. process 中每个环节的 teacher_activity、student_activity、design_intent 必须各不相同，"
        "且紧扣该环节与所选知识点的具体教学内容；严禁所有环节复用同一句套话。\n"
        "4. board_design 要结构化呈现，至少包含：课题、知识结构、核心结论、典型例题、方法归纳、易错提醒。\n"
        "5. reflection 要结合本节课的教学重点、难点与班级层次写实，写出实际教学中可能出现的问题及具体改进措施。"
    )
    raw = await _call_llm(
        prompt=prompt,
        system="你是高中数学教研员，熟悉新课标与数学核心素养，输出必须为合法 JSON，不要输出多余文字。",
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
    extras = {
        "class_hours": class_hours,
        "knowledge_points": knowledge_points,
        "class_level_description": class_level_description,
        "template": template_ref,
    }
    if plan is None:
        plan = _template_plan(topic, lesson_type, context, tpl, extras)
    if class_context is not None:
        plan["class_context"] = class_context
    # 把扩展字段与模板引用写回 content，便于前端展示与回溯
    if class_hours is not None:
        plan["class_hours"] = class_hours
    if knowledge_points:
        plan["knowledge_points"] = knowledge_points
    if class_level_description:
        plan["class_level_description"] = class_level_description
    if template_ref is not None:
        plan["template"] = template_ref

    # 以模板章节框架约束最终输出（LLM 未返回或结构不符时按模板补齐）
    if outline:
        tpl_name = str((tpl or {}).get("name") or "所选模板")
        llm_sections = plan.get("template_sections")
        if (
            isinstance(llm_sections, list)
            and llm_sections
            and [_strip_heading_no(str(s.get("title", ""))) for s in llm_sections]
            == [_strip_heading_no(c["title"]) for c in outline]
        ):
            plan["template_sections"] = [
                {
                    "level": c["level"],
                    "title": c["title"],
                    "body": [str(x) for x in (s.get("body") or []) if str(x).strip()],
                    "process_table": bool(s.get("process_table")),
                }
                for c, s in zip(outline, llm_sections)
            ]
        else:
            plan["template_sections"] = _synthesize_template_sections(
                outline, plan, topic, lesson_type, tpl_name
            )
        # 文档视图的教学过程表也按模板环节对齐
        stage_titles = _process_stage_titles(outline, lesson_type)
        old_process = plan.get("process") if isinstance(plan.get("process"), list) else []
        old_by_stage = {
            _strip_heading_no(str(p.get("stage", ""))): p
            for p in old_process
            if isinstance(p, dict)
        }
        aligned_process: list[dict[str, Any]] = []
        for i, title in enumerate(stage_titles):
            clean = _strip_heading_no(title)
            hit = old_by_stage.get(clean)
            if hit:
                item = dict(hit)
                item["stage"] = clean
                aligned_process.append(item)
            else:
                aligned_process.append(
                    _stage_block(
                        clean,
                        _stage_duration(max(15, int(class_hours or 1) * 45), i, len(stage_titles)),
                        topic,
                        "、".join(knowledge_points) or None,
                        class_level_description,
                    )
                )
        plan["process"] = aligned_process

    # 补齐文档视图字段（LLM 漏返回或旧结构时兜底，不覆盖已有值）
    plan = enrich_plan_content(plan, topic, lesson_type)

    full_text = _assemble_text(topic, lesson_type, plan, class_context, extras)
    record = LessonPlan(
        title=f"{topic}·{lesson_type}教案",
        topic=topic,
        lesson_type=lesson_type,
        content=plan,
        full_text=full_text,
        point_codes=point_codes,
        created_by=user.id if user else None,
    )
    session.add(record)
    await session.commit()
    await session.refresh(record)
    return record


async def list_plans(
    session: AsyncSession, limit: int = 20, user: User | None = None
) -> list[LessonPlan]:
    query = select(LessonPlan).order_by(LessonPlan.created_at.desc()).limit(limit)
    # 访问边界：教师仅可见自己创建的教案；管理员可见全部（含 created_by 为空的历史记录）
    if user is not None and user.role != "admin":
        query = query.where(LessonPlan.created_by == user.id)
    rows = list((await session.scalars(query)).all())
    # 旧教案缺字段时读时兜底（不写库），保证文档视图可渲染
    for row in rows:
        row.content = enrich_plan_content(
            row.content or {}, row.topic or "", row.lesson_type or ""
        )
    return rows


async def get_plan(
    session: AsyncSession, plan_id: UUID, user: User | None = None
) -> LessonPlan:
    plan = await session.get(LessonPlan, plan_id)
    if plan is None:
        raise NotFoundError("lesson_plan_not_found", "教案不存在")
    # 教师仅可查看自己创建的教案；created_by 为空的历史记录仅管理员可见
    if user is not None and user.role != "admin" and plan.created_by != user.id:
        raise ForbiddenError("no_lesson_plan_access", "仅教案创建者或管理员可查看该教案")
    plan.content = enrich_plan_content(
        plan.content or {}, plan.topic or "", plan.lesson_type or ""
    )
    return plan


async def delete_plan(
    session: AsyncSession, plan_id: UUID, user: User | None = None
) -> None:
    plan = await session.get(LessonPlan, plan_id)
    if plan is None:
        raise NotFoundError("lesson_plan_not_found", "教案不存在")
    if user is not None and user.role != "admin" and plan.created_by != user.id:
        raise ForbiddenError("no_lesson_plan_access", "仅教案创建者或管理员可删除该教案")
    await session.delete(plan)
    await session.commit()
