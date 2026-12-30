"""解答题评分参考（data/1/评分要点.md）。

来源：省级阅卷反馈/培训材料整理（2024 新课标Ⅰ卷 15–19、2023 新课标Ⅰ卷 17–22，山东用卷），
**不是官方评分标准**；评分本身较抽象、无精确到每步的统一标准，本模块仅把它作为批改 Agent 的
「打分参考」注入提示词（不向量化、不切条、不入切片）。

提供：
- general_reference(): 通用阅卷原则 + 跨题通用扣分速查 + 批改提示词片段（精简）
- rubric_for(question_text): 若题目能识别为覆盖的 11 道之一，返回对应评分节点文本，否则 None
"""

from __future__ import annotations

import re
from functools import lru_cache
from pathlib import Path

BACKEND_DIR = Path(__file__).resolve().parents[2]  # .../backend
REFERENCE_FILE = BACKEND_DIR.parents[2] / "data" / "1" / "评分要点.md"

# 单题特征词（题干里出现即视为命中该题评分要点；保守匹配，宁缺毋滥）
_QUESTION_HINTS: list[tuple[str, tuple[str, ...]]] = [
    ("2024-15", ("acosB", "解三角形", "面积", "正弦定理")),
    ("2024-18", ("ln", "2-x", "(x-1)^3", "f(x)=ln")),
    ("2023-21", ("投篮", "命中率", "两点分布", "0.6", "0.8")),
    ("2023-22", ("矩形", "周长", "y=x^2", "x^2+\\frac14", "抛物线")),
    ("2023-20", ("b_n", "b_n=", "S_3", "T_3", "等差数列")),
]


def _split_sections(text: str) -> dict[str, str]:
    """按 `## ` 二级标题切分，返回 {标题: 正文}。"""
    out: dict[str, str] = {}
    parts = re.split(r"^##\s+", text, flags=re.M)
    for p in parts[1:]:
        lines = p.splitlines()
        title = lines[0].strip()
        out[title] = "\n".join(lines[1:]).strip()
    return out


def _extract_question_rubrics(text: str) -> dict[str, dict]:
    """从二、三章里按 `### ` 抽出单题评分要点：{'2024-15': {'title':..., 'body':...}}。"""
    rubrics: dict[str, dict] = {}
    year = None
    for ln in text.splitlines():
        m2 = re.match(r"^##\s+.*?(20\d{2}).*?卷", ln)
        if m2:
            year = m2.group(1)
        m3 = re.match(r"^###\s+(\d+)[.、]\s*(.*)$", ln)
        if m3 and year:
            rubrics[f"{year}-{m3.group(1)}"] = {"title": m3.group(2).strip(), "body": []}
            continue
        if rubrics and year:
            # 把当前 ### 之后的内容追加到最近一题
            key = None
            for k in reversed(list(rubrics.keys())):
                if k.startswith(year):
                    key = k
                    break
            if key:
                rubrics[key]["body"].append(ln)
    return {k: {"title": v["title"], "body": "\n".join(v["body"]).strip()} for k, v in rubrics.items()}


@lru_cache(maxsize=1)
def _load() -> dict:
    if not REFERENCE_FILE.exists():
        return {"general": "", "rubrics": {}, "raw": ""}
    raw = REFERENCE_FILE.read_text(encoding="utf-8")
    sections = _split_sections(raw)
    general_parts: list[str] = []
    for key in ("通用阅卷原则", "跨题通用扣分速查"):
        for title, body in sections.items():
            if key in title:
                general_parts.append(f"【{title}】\n{body}")
    # 批改提示词片段（去掉外层 ``` 代码围栏）
    for title, body in sections.items():
        if "提示词片段" in title:
            snippet = re.sub(r"^```.*$", "", body, flags=re.M).strip()
            if snippet:
                general_parts.append("【批改口径片段】\n" + snippet)
    return {"general": "\n\n".join(general_parts), "rubrics": _extract_question_rubrics(raw), "raw": raw}


def has_reference() -> bool:
    return bool(_load()["general"])


def general_reference() -> str:
    """通用评分参考文本（约 1.5k 字符），用于注入批改系统提示词。"""
    return _load()["general"]


def _rubric_text(key: str) -> str | None:
    r = _load()["rubrics"].get(key)
    if not r:
        return None
    body = r["body"]
    # 只保留该题到「常见扣分/说明」结束（含），去掉尾部空行
    return f"### {key} {r['title']}\n{body}".strip()


def rubric_for(question_text: str | None) -> str | None:
    """按题干特征匹配覆盖的 11 道题；命中返回该题评分要点文本，否则 None。"""
    text = question_text or ""
    if not text:
        return None
    norm = re.sub(r"\s+", "", text)
    # 1) 年份 + 卷别命中：整卷 5/6 道题的评分要点
    if "2024" in norm and ("新课标" in norm or "Ⅰ卷" in norm or "I卷" in norm or "一卷" in norm):
        blocks = [_rubric_text(f"2024-{n}") for n in range(15, 20)]
        blocks = [b for b in blocks if b]
        if blocks:
            return "\n\n".join(blocks)
    if "2023" in norm and ("新课标" in norm or "Ⅰ卷" in norm or "I卷" in norm or "一卷" in norm):
        blocks = [_rubric_text(f"2023-{n}") for n in range(17, 23)]
        blocks = [b for b in blocks if b]
        if blocks:
            return "\n\n".join(blocks)
    # 2) 单题特征词命中（要求命中 ≥2 个特征词，避免误配）
    for key, hints in _QUESTION_HINTS:
        hit = sum(1 for h in hints if h in norm)
        if hit >= 2:
            txt = _rubric_text(key)
            if txt:
                return txt
    return None
