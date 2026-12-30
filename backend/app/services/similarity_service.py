"""试题多维度相似度与查重服务（M1 P1）。

维度：题干文本（字符 2-gram 余弦 + 序列相似度）、题干骨架（数字/参数掩码，识别同模板换数变式）、
解题思路（解析文本相似度）、答案（归一化后一致/相似）、选项（选项集合相似度）。
综合得分 = 各可用维度加权平均；≥ 阈值（默认 0.8，环境变量 QUESTION_DEDUP_THRESHOLD）判定为重复/雷同。

全题库检索：内存倒排索引（题干 bigram + 骨架 bigram），按倒排命中取候选后再精算，避免 15k×15k 两两比较；
索引随题库题目数/最新创建时间自动失效重建。占位模板题（测试/兜底占位）不参与查重。
"""

from __future__ import annotations

import difflib
import math
import os
import re
import unicodedata
from collections import defaultdict
from dataclasses import dataclass, field
from typing import Any, Iterable
from uuid import UUID

from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.models.question import Question

DEFAULT_THRESHOLD = 0.8

_LATEX_CMD_RE = re.compile(r"\\[a-zA-Z]+")
_PUNCT_RE = re.compile(
    r"[\s，。、；：？！,.;:?!\"'“”‘’（）()【】\[\]{}<>《》\-—…·/\\|$^_~`@#%&*+=]+"
)
_DIGIT_RE = re.compile(r"\d+")
_OPTION_PREFIX_RE = re.compile(r"^\s*[A-Ha-h][\.、．:：\)]\s*")
_PLACEHOLDER_MARK = "占位模板"

# 综合得分权重（缺失维度自动剔除后归一化）
_WEIGHTS = {
    "stem_text": 0.40,
    "stem_skeleton": 0.15,
    "solution": 0.20,
    "answer": 0.15,
    "options": 0.10,
}


def dedup_threshold() -> float:
    try:
        value = float(os.getenv("QUESTION_DEDUP_THRESHOLD", str(DEFAULT_THRESHOLD)))
        return min(1.0, max(0.5, value))
    except ValueError:
        return DEFAULT_THRESHOLD


def normalize_text(text: str | None) -> str:
    """归一化：NFKC、去 LaTeX 命令、去标点空白、小写。"""
    s = unicodedata.normalize("NFKC", text or "")
    s = s.replace("\\left", "").replace("\\right", "")
    s = _LATEX_CMD_RE.sub("", s)
    s = _PUNCT_RE.sub("", s)
    return s.lower()


def skeleton_text(text: str | None) -> str:
    """题干骨架：数字替换为 #，用于识别同模板换数变式题。"""
    return _DIGIT_RE.sub("#", normalize_text(text))


def _bigrams(s: str) -> set[str]:
    if not s:
        return set()
    if len(s) < 2:
        return {s}
    return {s[i : i + 2] for i in range(len(s) - 1)}


def _cosine(a: set[str], b: set[str]) -> float:
    if not a or not b:
        return 0.0
    inter = len(a & b)
    if not inter:
        return 0.0
    return inter / math.sqrt(len(a) * len(b))


def _ratio(a: str, b: str) -> float:
    if not a or not b:
        return 0.0
    if a == b:
        return 1.0
    sm = difflib.SequenceMatcher(None, a, b)
    # quick_ratio 是上界；上界已很低时直接返回，避免昂贵的精确 ratio 计算
    qr = sm.quick_ratio()
    if qr < 0.5:
        return qr
    return sm.ratio()


def _text_sim(a: str, b: str) -> float:
    """字符 2-gram 余弦 + 序列相似度各半。"""
    if not a or not b:
        return 0.0
    if a == b:
        return 1.0
    return 0.5 * _cosine(_bigrams(a), _bigrams(b)) + 0.5 * _ratio(a, b)


def _norm_options(options: Iterable[str] | None) -> list[str]:
    out: list[str] = []
    for opt in options or []:
        s = unicodedata.normalize("NFKC", str(opt or ""))
        s = _OPTION_PREFIX_RE.sub("", s)
        s = normalize_text(s)
        if s:
            out.append(s)
    return out


def _options_sim(a: list[str], b: list[str]) -> float | None:
    if not a or not b:
        return None
    if a == b:
        return 1.0
    # 每个选项找最相似的对方选项，取平均
    scores: list[float] = []
    for opt in a:
        scores.append(max(_text_sim(opt, other) for other in b))
    return sum(scores) / len(scores)


@dataclass
class QuestionProfile:
    id: str | None
    stem: str
    options: list[str] = field(default_factory=list)
    answer: str | None = None
    solution: str | None = None
    point_code: str | None = None
    question_type: str | None = None
    dedup_hash: str | None = None
    placeholder: bool = False

    def __post_init__(self) -> None:
        self._norm_stem = normalize_text(self.stem)
        self._skeleton = skeleton_text(self.stem)
        self._norm_solution = normalize_text(self.solution)
        self._norm_answer = normalize_text(self.answer)
        self._norm_options = _norm_options(self.options)
        self._stem_grams = _bigrams(self._norm_stem)
        self._skeleton_grams = _bigrams(self._skeleton)
        self._solution_grams = _bigrams(self._norm_solution)
        self._answer_grams = _bigrams(self._norm_answer)


def profile_from_question(row: Question) -> QuestionProfile:
    meta = row.source_meta if isinstance(row.source_meta, dict) else {}
    placeholder = bool(meta.get("fallback") == "template" or _PLACEHOLDER_MARK in (row.stem or ""))
    return QuestionProfile(
        id=str(row.id) if row.id else None,
        stem=row.stem or "",
        options=list(row.options or []),
        answer=row.answer,
        solution=row.solution,
        point_code=row.point_code,
        question_type=row.question_type,
        dedup_hash=row.dedup_hash,
        placeholder=placeholder,
    )


def profile_from_item(
    item: dict[str, Any],
    *,
    question_type: str | None = None,
    point_code: str | None = None,
) -> QuestionProfile:
    stem = str(item.get("stem") or "")
    meta = item.get("source_meta") if isinstance(item.get("source_meta"), dict) else {}
    placeholder = bool(meta.get("fallback") == "template" or _PLACEHOLDER_MARK in stem)
    return QuestionProfile(
        id=str(item.get("id")) if item.get("id") else None,
        stem=stem,
        options=list(item.get("options") or []),
        answer=item.get("answer"),
        solution=item.get("solution"),
        point_code=item.get("point_code") or point_code,
        question_type=item.get("question_type") or question_type,
        dedup_hash=item.get("dedup_hash"),
        placeholder=placeholder,
    )


def similarity(a: QuestionProfile, b: QuestionProfile) -> dict[str, Any]:
    """返回多维度相似度明细与综合得分（0~1）。"""
    if a._norm_stem and a._norm_stem == b._norm_stem:
        return {
            "total": 1.0,
            "stem": 1.0,
            "skeleton": 1.0,
            "solution": 1.0 if a._norm_solution and a._norm_solution == b._norm_solution else None,
            "answer": 1.0 if a._norm_answer and a._norm_answer == b._norm_answer else None,
            "options": 1.0 if a._norm_options and a._norm_options == b._norm_options else None,
            "exact": True,
            "same_point": bool(a.point_code and a.point_code == b.point_code),
        }
    stem = _text_sim(a._norm_stem, b._norm_stem)
    skeleton = _text_sim(a._skeleton, b._skeleton)
    solution: float | None = None
    if a._norm_solution and b._norm_solution:
        if a._norm_solution == b._norm_solution:
            solution = 1.0
        else:
            solution = 0.5 * _cosine(a._solution_grams, b._solution_grams) + 0.5 * _ratio(
                a._norm_solution, b._norm_solution
            )
    answer: float | None = None
    if a._norm_answer and b._norm_answer:
        if a._norm_answer == b._norm_answer:
            answer = 1.0
        else:
            answer = 0.5 * _cosine(a._answer_grams, b._answer_grams) + 0.5 * _ratio(
                a._norm_answer, b._norm_answer
            )
    options = _options_sim(a._norm_options, b._norm_options)

    parts = {
        "stem_text": stem,
        "stem_skeleton": skeleton,
        "solution": solution,
        "answer": answer,
        "options": options,
    }
    weight_sum = 0.0
    score_sum = 0.0
    for key, value in parts.items():
        if value is None:
            continue
        w = _WEIGHTS[key]
        weight_sum += w
        score_sum += w * value
    total = score_sum / weight_sum if weight_sum else 0.0
    return {
        "total": round(total, 4),
        "stem": round(stem, 4),
        "skeleton": round(skeleton, 4),
        "solution": round(solution, 4) if solution is not None else None,
        "answer": round(answer, 4) if answer is not None else None,
        "options": round(options, 4) if options is not None else None,
        "exact": False,
        "same_point": bool(a.point_code and a.point_code == b.point_code),
    }


def is_duplicate(sim: dict[str, Any], threshold: float | None = None) -> bool:
    """判定重复/雷同：综合得分 ≥ 阈值；或「同模板换数变式」（题干骨架几乎一致且题干文本高度相似）视为同源题。"""
    threshold = dedup_threshold() if threshold is None else threshold
    if sim.get("exact"):
        return True
    if float(sim.get("total") or 0.0) >= threshold:
        return True
    # 同模板换数变式：骨架几乎完全一致 + 题干高度相似 + 解析高度相似（或答案一致）
    # 注：仅骨架一致但解析/答案都不同的（如互逆命题）不判为重复，避免误杀
    if (
        float(sim.get("skeleton") or 0.0) >= 0.98
        and float(sim.get("stem") or 0.0) >= 0.75
        and (
            float(sim.get("answer") or 0.0) >= 0.99
            or (sim.get("solution") is not None and float(sim.get("solution") or 0.0) >= 0.8)
        )
    ):
        return True
    return False


class BankIndex:
    """题库内存倒排索引：题干/骨架 bigram → 题目下标，检索相似题时先召回候选再精算。"""

    def __init__(self, profiles: list[QuestionProfile]) -> None:
        self.profiles = profiles
        self._postings: dict[str, list[int]] = defaultdict(list)
        for idx, prof in enumerate(profiles):
            if prof.placeholder:
                continue
            for gram in prof._stem_grams | prof._skeleton_grams:
                self._postings[gram].append(idx)

    def _candidate_ids(self, profile: QuestionProfile, top_k: int = 10) -> list[int]:
        counts: dict[int, int] = defaultdict(int)
        for gram in profile._stem_grams | profile._skeleton_grams:
            posting = self._postings.get(gram)
            # 跳过过于常见的 bigram（出现在大量题干中，区分度低）
            if not posting or len(posting) > 80:
                continue
            for idx in posting:
                counts[idx] += 1
        if not counts:
            return []
        ranked = sorted(counts.items(), key=lambda kv: -kv[1])[:top_k]
        return [idx for idx, _ in ranked]

    def find_similar(
        self,
        profile: QuestionProfile,
        *,
        threshold: float | None = None,
        limit: int = 10,
        exclude_ids: set[str] | None = None,
    ) -> list[dict[str, Any]]:
        if profile.placeholder:
            return []
        threshold = dedup_threshold() if threshold is None else threshold
        exclude = {str(x) for x in (exclude_ids or set())}
        matches: list[dict[str, Any]] = []
        for idx in self._candidate_ids(profile):
            cand = self.profiles[idx]
            if cand.id and cand.id in exclude:
                continue
            # 廉价预筛：题干与骨架 bigram 余弦都过低时不可能是重复题，跳过精算
            if (
                _cosine(profile._stem_grams, cand._stem_grams) < 0.35
                and _cosine(profile._skeleton_grams, cand._skeleton_grams) < 0.55
            ):
                continue
            sim = similarity(profile, cand)
            if is_duplicate(sim, threshold):
                matches.append({"question_id": cand.id, "matched_stem": cand.stem[:80], **sim})
                if len(matches) >= limit:
                    break
        matches.sort(key=lambda m: -float(m.get("total") or 0.0))
        return matches[:limit]


_BANK_CACHE: dict[str, Any] = {"key": None, "index": None}


async def get_bank_index(session: AsyncSession) -> BankIndex:
    """获取全题库索引（按 引擎 + 题目数 + 最新创建时间 缓存，变更后自动重建）。"""
    cnt, latest = (
        await session.execute(select(func.count(Question.id), func.max(Question.created_at)))
    ).one()
    bind = session.get_bind()
    engine_key = id(getattr(bind, "engine", bind))
    key = (engine_key, int(cnt or 0), str(latest))
    if _BANK_CACHE["key"] == key and _BANK_CACHE["index"] is not None:
        return _BANK_CACHE["index"]
    rows = (
        await session.execute(
            select(
                Question.id,
                Question.stem,
                Question.options,
                Question.answer,
                Question.solution,
                Question.point_code,
                Question.question_type,
                Question.dedup_hash,
                Question.source_meta,
            )
        )
    ).all()
    profiles: list[QuestionProfile] = []
    for row in rows:
        meta = row.source_meta if isinstance(row.source_meta, dict) else {}
        placeholder = bool(meta.get("fallback") == "template" or _PLACEHOLDER_MARK in (row.stem or ""))
        profiles.append(
            QuestionProfile(
                id=str(row.id),
                stem=row.stem or "",
                options=list(row.options or []),
                answer=row.answer,
                solution=row.solution,
                point_code=row.point_code,
                question_type=row.question_type,
                dedup_hash=row.dedup_hash,
                placeholder=placeholder,
            )
        )
    index = BankIndex(profiles)
    _BANK_CACHE["key"] = key
    _BANK_CACHE["index"] = index
    return index


async def find_similar_in_bank(
    session: AsyncSession,
    profile: QuestionProfile,
    *,
    threshold: float | None = None,
    limit: int = 5,
    exclude_ids: set[str] | None = None,
) -> list[dict[str, Any]]:
    """在题库中查找与 profile 重复/雷同的题目（返回匹配明细）。"""
    index = await get_bank_index(session)
    return index.find_similar(profile, threshold=threshold, limit=limit, exclude_ids=exclude_ids)
