"""授课课题关联知识点目录：基于项目真实考点数据，为对话式提取提供围绕课题的可选项。"""

from __future__ import annotations

import json
import logging
import math
import re
from collections import Counter
from functools import lru_cache
from pathlib import Path
from typing import Any

logger = logging.getLogger(__name__)

from app.core.paths import project_root

_KNOWLEDGE_JSONL = (
    project_root() / "newdata" / "chunks" / "knowledge.jsonl"
)


def _normalize(text: str) -> str:
    return re.sub(r"[\s，。、：:；;（）()「」《》·\-—/]+", "", (text or "").strip().lower())


def _bigrams(text: str) -> set[str]:
    s = _normalize(text)
    if len(s) <= 1:
        return {s} if s else set()
    return {s[i : i + 2] for i in range(len(s) - 1)}


@lru_cache(maxsize=1)
def load_catalog() -> list[dict[str, Any]]:
    """加载高中数学考点目录（newdata/chunks/knowledge.jsonl），按名称去重。"""
    items: list[dict[str, Any]] = []
    seen: set[str] = set()
    if not _KNOWLEDGE_JSONL.is_file():
        logger.warning("知识点目录不存在: %s", _KNOWLEDGE_JSONL)
        return items
    try:
        for line in _KNOWLEDGE_JSONL.read_text(encoding="utf-8").splitlines():
            line = line.strip()
            if not line:
                continue
            row = json.loads(line)
            name = str(row.get("name") or "").strip()
            if not name or name in seen:
                continue
            seen.add(name)
            keywords = row.get("keywords") or []
            if isinstance(keywords, str):
                try:
                    keywords = json.loads(keywords)
                except Exception:
                    keywords = [keywords]
            items.append(
                {
                    "name": name,
                    "point_code": str(row.get("point_code") or ""),
                    "theme": str(row.get("theme") or ""),
                    "keywords": [str(k) for k in keywords if isinstance(k, str)],
                    "standard": str(row.get("standard") or ""),
                }
            )
    except Exception:
        logger.warning("读取知识点目录失败: %s", _KNOWLEDGE_JSONL, exc_info=True)
    return items


_GENERIC_SUFFIXES = ("及其应用", "的应用", "及其", "的教学", "教学设计", "与性质", "的性质")


def _core_topic(topic: str) -> str:
    t = _normalize(topic)
    for suffix in _GENERIC_SUFFIXES:
        if t.endswith(suffix) and len(t) > len(suffix):
            return t[: -len(suffix)]
    return t


@lru_cache(maxsize=1)
def _bigram_df() -> tuple[Counter[str], int]:
    """统计二元组在考点名称中的文档频次，用于降低「函数」「应用」等泛词的权重。"""
    df: Counter[str] = Counter()
    items = load_catalog()
    for item in items:
        for bg in _bigrams(item["name"]):
            df[bg] += 1
    return df, max(len(items), 1)


def _idf(bg: str) -> float:
    df, total = _bigram_df()
    return math.log((total + 1) / (df.get(bg, 0) + 1)) + 0.5


def _score(topic: str, item: dict[str, Any]) -> float:
    t = _core_topic(topic)
    name = _normalize(item["name"])
    if not t or not name:
        return 0.0
    score = 0.0
    # 名称包含课题或课题包含名称，最强相关
    if t == name:
        score += 1.6
    elif t in name:
        score += 1.2
    elif name in t:
        score += 1.0
    # 按 IDF 加权的二元组重合度： distinctive 词（单调/导数）权重远高于泛词（函数）
    t_bg, n_bg = _bigrams(t), _bigrams(name)
    if t_bg:
        total_w = sum(_idf(bg) for bg in t_bg)
        hit_w = sum(_idf(bg) for bg in t_bg & n_bg)
        score += (hit_w / total_w) * 1.1 if total_w else 0.0
    distinctive = {bg for bg in t_bg if _idf(bg) >= 3.0}
    if distinctive:
        score += (len(distinctive & n_bg) / len(distinctive)) * 0.6
    # 核心词命中（如「单调」「导数」），避免泛化词「应用」喧宾夺主
    for kw in item.get("keywords") or []:
        k = _core_topic(kw)
        if len(k) >= 2 and (k == t or k in t or t in k):
            score += 0.45
            break
    # 主题关联（如课题含「函数」时优先同主题条目）
    theme = _normalize(item.get("theme") or "")
    theme_core = re.sub(r"^t\d+", "", theme)
    if theme_core and len(theme_core) >= 2 and theme_core in t:
        score += 0.08
    return round(score, 3)


def suggest_knowledge_options(topic: str, limit: int = 8) -> list[dict[str, str]]:
    """返回与授课课题最相关的知识点可选项；课题为空或库为空时返回空列表。"""
    q = (topic or "").strip()
    if not q:
        return []
    scored: list[tuple[float, int, dict[str, Any]]] = []
    for idx, item in enumerate(load_catalog()):
        s = _score(q, item)
        if s > 0.18:
            scored.append((s, idx, item))
    scored.sort(key=lambda x: (-x[0], x[1]))
    # 已有足够强相关命中时，优先保留同一主题的考点，避免跨主题噪声
    strong_count = sum(1 for s, _i, _it in scored if s >= 0.6)
    best_theme = scored[0][2].get("theme") if scored else ""
    picked: list[dict[str, str]] = []
    for _score_val, _idx, item in scored:
        if item["name"] in {p["name"] for p in picked}:
            continue
        if strong_count >= 4 and best_theme and item.get("theme") != best_theme and len(picked) >= 4:
            continue
        picked.append(
            {
                "name": item["name"],
                "point_code": item.get("point_code", ""),
                "theme": item.get("theme", ""),
            }
        )
        if len(picked) >= limit:
            break
    # 同主题条目不足时用其他高相关条目补齐
    if len(picked) < limit:
        for _score_val, _idx, item in scored:
            if item["name"] in {p["name"] for p in picked}:
                continue
            picked.append(
                {
                    "name": item["name"],
                    "point_code": item.get("point_code", ""),
                    "theme": item.get("theme", ""),
                }
            )
            if len(picked) >= limit:
                break
    return picked
