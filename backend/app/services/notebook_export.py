"""错题本导出：生成 PDF / Word 学习清单。"""

from __future__ import annotations

import io
import os
import re
from datetime import datetime
from typing import Any
from xml.sax.saxutils import escape

from docx import Document
from docx.enum.text import WD_ALIGN_PARAGRAPH
from docx.oxml.ns import qn
from docx.shared import Pt, RGBColor
from reportlab.lib import colors
from reportlab.lib.enums import TA_CENTER
from reportlab.lib.pagesizes import A4
from reportlab.lib.styles import ParagraphStyle
from reportlab.lib.units import mm
from reportlab.platypus import HRFlowable, Paragraph, SimpleDocTemplate, Spacer

_BLUE = RGBColor(0x2B, 0x52, 0x7F)
_BLUE_LIGHT = RGBColor(0x3E, 0x72, 0xBE)
_MUTED = RGBColor(0x5B, 0x74, 0x96)
_RED = RGBColor(0xC4, 0x46, 0x3E)
_GREEN = RGBColor(0x2E, 0x7D, 0x5B)

_PDF_FONTS: tuple[str, str] | None = None

_REGULAR_FONT_CANDIDATES: list[tuple[str, int | None]] = [
    ("C:/Windows/Fonts/msyh.ttc", 0),
    ("C:/Windows/Fonts/simsun.ttc", 0),
    ("C:/Windows/Fonts/simhei.ttf", None),
    ("/usr/share/fonts/opentype/noto/NotoSansCJK-Regular.ttc", 0),
    ("/usr/share/fonts/truetype/wqy/wqy-zenhei.ttc", 0),
    ("/System/Library/Fonts/PingFang.ttc", 0),
    ("/Library/Fonts/Arial Unicode.ttf", None),
]

_BOLD_FONT_CANDIDATES: list[tuple[str, int | None]] = [
    ("C:/Windows/Fonts/msyhbd.ttc", 0),
    ("C:/Windows/Fonts/simhei.ttf", None),
    ("/usr/share/fonts/opentype/noto/NotoSansCJK-Bold.ttc", 0),
]


def _try_register_pdf_font(name: str, path: str, subfont_index: int | None) -> bool:
    if not path or not os.path.exists(path):
        return False
    try:
        from reportlab.pdfbase import pdfmetrics
        from reportlab.pdfbase.ttfonts import TTFont

        if subfont_index is None:
            pdfmetrics.registerFont(TTFont(name, path))
        else:
            pdfmetrics.registerFont(TTFont(name, path, subfontIndex=subfont_index))
        return True
    except Exception:
        return False


def _ensure_pdf_fonts() -> tuple[str, str]:
    """注册支持中文的 PDF 字体，返回 (常规字体, 加粗字体)。"""
    global _PDF_FONTS
    if _PDF_FONTS is not None:
        return _PDF_FONTS

    from reportlab.pdfbase import pdfmetrics

    regular = ""
    for path, index in _REGULAR_FONT_CANDIDATES:
        if _try_register_pdf_font("NotebookCN", path, index):
            regular = "NotebookCN"
            break
    if not regular:
        _PDF_FONTS = ("Helvetica", "Helvetica-Bold")
        return _PDF_FONTS

    bold = ""
    for path, index in _BOLD_FONT_CANDIDATES:
        if _try_register_pdf_font("NotebookCN-Bold", path, index):
            bold = "NotebookCN-Bold"
            break
    if not bold:
        # 没有独立粗体文件时使用同一字体，避免 <b> 找不到字体报错
        bold = regular

    try:
        pdfmetrics.registerFontFamily(
            "NotebookCN",
            normal=regular,
            bold=bold,
            italic=regular,
            boldItalic=bold,
        )
    except Exception:
        pass

    _PDF_FONTS = (regular, bold)
    return _PDF_FONTS


def _format_dt(value: Any) -> str:
    if isinstance(value, datetime):
        return value.strftime("%Y-%m-%d %H:%M")
    text = str(value or "").strip()
    if not text:
        return ""
    try:
        return datetime.fromisoformat(text.replace("Z", "+00:00")).strftime("%Y-%m-%d %H:%M")
    except Exception:
        return text[:16]


def _option_line(option: str, index: int) -> str:
    text = str(option or "").strip()
    if not text:
        return ""
    if re.match(r"^[A-D][.．、]", text):
        return text
    letter = "ABCD"[index] if index < 4 else str(index + 1)
    return f"{letter}. {text}"


def _meta_text(items: list[dict[str, Any]], generated_at: datetime) -> str:
    mastered = sum(1 for item in items if item.get("mastered"))
    pending = len(items) - mastered
    return (
        f"导出时间：{generated_at.strftime('%Y-%m-%d %H:%M')}　"
        f"共 {len(items)} 题（待巩固 {pending} · 已掌握 {mastered}）"
    )


def _error_lines(item: dict[str, Any]) -> list[str]:
    lines: list[str] = []
    for err in item.get("errors") or []:
        if not isinstance(err, dict):
            continue
        error_type = str(err.get("error_type") or "").strip()
        location = str(err.get("location") or "").strip()
        reason = str(err.get("reason") or "").strip()
        if not (error_type or reason or location):
            continue
        head = error_type or "错因"
        if location:
            head = f"{head}（{location}）"
        lines.append(f"{head}：{reason}" if reason else head)
    return lines


# ─────────────────────────── Word (.docx) ───────────────────────────


def build_notebook_docx(
    items: list[dict[str, Any]], generated_at: datetime | None = None
) -> bytes:
    """生成错题本 Word 文档。"""
    generated_at = generated_at or datetime.now()
    doc = Document()
    doc.core_properties.title = "错题本"

    normal = doc.styles["Normal"]
    normal.font.name = "微软雅黑"
    normal.font.size = Pt(10.5)
    normal.element.rPr.rFonts.set(qn("w:eastAsia"), "微软雅黑")

    title = doc.add_paragraph()
    title.alignment = WD_ALIGN_PARAGRAPH.CENTER
    title_run = title.add_run("错题本")
    title_run.bold = True
    title_run.font.size = Pt(18)
    title_run.font.color.rgb = _BLUE

    meta = doc.add_paragraph()
    meta.alignment = WD_ALIGN_PARAGRAPH.CENTER
    meta_run = meta.add_run(_meta_text(items, generated_at))
    meta_run.font.size = Pt(9)
    meta_run.font.color.rgb = _MUTED

    if not items:
        empty = doc.add_paragraph()
        empty.alignment = WD_ALIGN_PARAGRAPH.CENTER
        empty_run = empty.add_run("当前筛选条件下暂无错题")
        empty_run.font.color.rgb = _MUTED

    for index, item in enumerate(items, start=1):
        head = doc.add_paragraph()
        head_run = head.add_run(
            f"{index}. {item.get('point_code') or '未标注考点'}"
        )
        head_run.bold = True
        head_run.font.size = Pt(12.5)
        head_run.font.color.rgb = _BLUE_LIGHT

        tags: list[str] = []
        if item.get("question_type"):
            tags.append(f"题型：{item['question_type']}")
        tags.append(f"错误类型：{item.get('error_type') or '待确认'}")
        tags.append("状态：已掌握" if item.get("mastered") else "状态：待巩固")
        if item.get("created_at"):
            tags.append(f"收录时间：{_format_dt(item['created_at'])}")
        if item.get("source_label"):
            tags.append(f"来源：{item['source_label']}")
        if item.get("mastered") and item.get("mastered_at"):
            tags.append(f"掌握时间：{_format_dt(item['mastered_at'])}")

        meta_line = doc.add_paragraph()
        meta_run = meta_line.add_run("　".join(tags))
        meta_run.font.size = Pt(8.5)
        meta_run.font.color.rgb = _MUTED

        question = str(item.get("question") or "").strip()
        q_para = doc.add_paragraph()
        q_label = q_para.add_run("题目：")
        q_label.bold = True
        q_para.add_run(question or "（该错题未记录题目内容）")

        for opt_idx, opt in enumerate(item.get("options") or []):
            opt_text = _option_line(str(opt), opt_idx)
            if not opt_text:
                continue
            opt_para = doc.add_paragraph(opt_text)
            opt_para.paragraph_format.left_indent = Pt(16)

        errors = _error_lines(item)
        if errors:
            err_label = doc.add_paragraph()
            err_run = err_label.add_run("错因分析：")
            err_run.bold = True
            err_run.font.color.rgb = _RED
            for line in errors:
                err_para = doc.add_paragraph(f"· {line}")
                err_para.paragraph_format.left_indent = Pt(16)

        summary = str(item.get("summary") or "").strip()
        if summary:
            s_para = doc.add_paragraph()
            s_label = s_para.add_run("辅导总结：")
            s_label.bold = True
            s_para.add_run(summary)

        answer = str(item.get("answer") or "").strip()
        solution = str(item.get("solution") or "").strip()
        if answer or solution:
            divider = doc.add_paragraph()
            divider_run = divider.add_run("—" * 24)
            divider_run.font.size = Pt(8)
            divider_run.font.color.rgb = RGBColor(0xD8, 0xE2, 0xEE)
            if answer:
                a_para = doc.add_paragraph()
                a_label = a_para.add_run("参考答案：")
                a_label.bold = True
                a_label.font.color.rgb = _GREEN
                a_para.add_run(answer)
            if solution:
                sol_para = doc.add_paragraph()
                sol_label = sol_para.add_run("解析：")
                sol_label.bold = True
                sol_label.font.color.rgb = _GREEN
                sol_para.add_run(solution)

        spacer = doc.add_paragraph()
        spacer_run = spacer.add_run("")
        spacer_run.font.size = Pt(4)

    buffer = io.BytesIO()
    doc.save(buffer)
    return buffer.getvalue()


# ─────────────────────────── PDF ───────────────────────────


def _esc(text: Any) -> str:
    return escape(str(text or "")).replace("\n", "<br/>")


def build_notebook_pdf(
    items: list[dict[str, Any]], generated_at: datetime | None = None
) -> bytes:
    """生成错题本 PDF 文档。"""
    generated_at = generated_at or datetime.now()
    regular, bold = _ensure_pdf_fonts()

    blue = colors.HexColor("#2B527F")
    blue_light = colors.HexColor("#3E72BE")
    muted = colors.HexColor("#5B7496")
    red = colors.HexColor("#C4463E")
    green = colors.HexColor("#2E7D5B")
    divider_color = colors.HexColor("#DCE6F2")

    title_style = ParagraphStyle(
        "nb-title",
        fontName=bold,
        fontSize=20,
        leading=28,
        alignment=TA_CENTER,
        textColor=blue,
    )
    meta_style = ParagraphStyle(
        "nb-meta",
        fontName=regular,
        fontSize=9,
        leading=15,
        alignment=TA_CENTER,
        textColor=muted,
    )
    head_style = ParagraphStyle(
        "nb-head",
        fontName=bold,
        fontSize=12,
        leading=19,
        textColor=blue_light,
        spaceBefore=2,
        wordWrap="CJK",
    )
    tags_style = ParagraphStyle(
        "nb-tags",
        fontName=regular,
        fontSize=8.5,
        leading=14,
        textColor=muted,
        wordWrap="CJK",
    )
    body_style = ParagraphStyle(
        "nb-body",
        fontName=regular,
        fontSize=10,
        leading=17,
        textColor=colors.HexColor("#1F2D3D"),
        wordWrap="CJK",
    )
    option_style = ParagraphStyle(
        "nb-option",
        parent=body_style,
        leftIndent=12,
        leading=16,
    )
    small_style = ParagraphStyle(
        "nb-small",
        parent=body_style,
        fontSize=9.5,
        leading=15,
    )

    buffer = io.BytesIO()
    doc = SimpleDocTemplate(
        buffer,
        pagesize=A4,
        leftMargin=18 * mm,
        rightMargin=18 * mm,
        topMargin=16 * mm,
        bottomMargin=18 * mm,
        title="错题本",
        author="智能数学学习平台",
    )

    story: list[Any] = [
        Paragraph("错题本", title_style),
        Spacer(1, 3),
        Paragraph(_esc(_meta_text(items, generated_at)), meta_style),
        Spacer(1, 8),
        HRFlowable(width="100%", thickness=0.8, color=divider_color, spaceAfter=8),
    ]

    if not items:
        story.append(Paragraph("当前筛选条件下暂无错题。", meta_style))

    for index, item in enumerate(items, start=1):
        point = item.get("point_code") or "未标注考点"
        story.append(
            Paragraph(
                f'<font color="#3E72BE">{index}.</font> {_esc(point)}',
                head_style,
            )
        )

        tags: list[str] = []
        if item.get("question_type"):
            tags.append(f"题型：{_esc(item['question_type'])}")
        tags.append(f"错误类型：{_esc(item.get('error_type') or '待确认')}")
        status_text = "已掌握" if item.get("mastered") else "待巩固"
        status_color = "#2E7D5B" if item.get("mastered") else "#5B7496"
        tags.append(f'状态：<font color="{status_color}">{status_text}</font>')
        if item.get("created_at"):
            tags.append(f"收录时间：{_esc(_format_dt(item['created_at']))}")
        if item.get("source_label"):
            tags.append(f"来源：{_esc(item['source_label'])}")
        if item.get("mastered") and item.get("mastered_at"):
            tags.append(f"掌握时间：{_esc(_format_dt(item['mastered_at']))}")
        story.append(Paragraph("　".join(tags), tags_style))
        story.append(Spacer(1, 4))

        question = str(item.get("question") or "").strip()
        story.append(
            Paragraph(
                f"<b>题目：</b>{_esc(question) if question else '（该错题未记录题目内容）'}",
                body_style,
            )
        )
        for opt_idx, opt in enumerate(item.get("options") or []):
            opt_text = _option_line(str(opt), opt_idx)
            if opt_text:
                story.append(Paragraph(_esc(opt_text), option_style))

        errors = _error_lines(item)
        if errors:
            story.append(Spacer(1, 2))
            story.append(
                Paragraph(f'<font color="#C4463E"><b>错因分析：</b></font>', small_style)
            )
            for line in errors:
                story.append(Paragraph(f"· {_esc(line)}", option_style))

        summary = str(item.get("summary") or "").strip()
        if summary:
            story.append(Spacer(1, 2))
            story.append(Paragraph(f"<b>辅导总结：</b>{_esc(summary)}", small_style))

        answer = str(item.get("answer") or "").strip()
        solution = str(item.get("solution") or "").strip()
        if answer or solution:
            story.append(Spacer(1, 2))
            if answer:
                story.append(
                    Paragraph(
                        f'<font color="#2E7D5B"><b>参考答案：</b></font>{_esc(answer)}',
                        small_style,
                    )
                )
            if solution:
                story.append(
                    Paragraph(
                        f'<font color="#2E7D5B"><b>解析：</b></font>{_esc(solution)}',
                        small_style,
                    )
                )

        if index != len(items):
            story.append(
                HRFlowable(
                    width="100%",
                    thickness=0.5,
                    color=divider_color,
                    spaceBefore=8,
                    spaceAfter=8,
                )
            )

    def _draw_footer(canvas: Any, doc_obj: Any) -> None:
        canvas.saveState()
        width, _ = A4
        canvas.setFont(regular, 8)
        canvas.setFillColor(muted)
        canvas.drawString(18 * mm, 10 * mm, "错题本")
        canvas.drawRightString(width - 18 * mm, 10 * mm, f"第 {doc_obj.page} 页")
        canvas.restoreState()

    doc.build(story, onFirstPage=_draw_footer, onLaterPages=_draw_footer)
    return buffer.getvalue()
