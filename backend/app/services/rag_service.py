"""M5 数学知识库检索服务：BGE-large 向量（Milvus math_chunks）+ 关键词（bigram）混合检索（RRF 融合）。

- 向量索引由 scripts/build_vector_index.py 构建（知识点 / 题库 / 解题方法 / 教案环节统一入 math_chunks）；
- Milvus / embedding 不可用（含测试环境）时自动回退关键词检索，mode 返回 keyword；
- 混合模式返回 mode=hybrid。
"""

from __future__ import annotations

import asyncio
import logging
import time
from typing import Any

from sqlalchemy import or_, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import get_settings
from app.models import LessonPlanChunk, MathKnowledgePoint, MathMethod

logger = logging.getLogger(__name__)

RRF_K = 60
# 知识点混合检索的 RRF 权重（向量语义召回为主，关键词 bigram 为辅；100 条评测下 MRR 最优）
RRF_KW_WEIGHT = 0.8
RRF_VEC_WEIGHT = 1.0

_embedder: Any | None = None
_milvus: Any | None = None
_init_lock: asyncio.Lock | None = None
_vector_retry_at = 0.0  # 连接失败后的冷却截止时间（秒），到期后重试


def _bigrams(text: str) -> set[str]:
    text = "".join(text.split())
    if len(text) <= 1:
        return {text} if text else set()
    return {text[i : i + 2] for i in range(len(text) - 1)}


def _score(query: str, row: MathKnowledgePoint) -> float:
    q_bg = _bigrams(query)
    if not q_bg:
        return 0.0
    doc_text = " ".join(
        [
            row.name or "",
            row.theme or "",
            row.standard or "",
            row.definition or "",
            str(row.keywords or ""),
        ]
    )
    doc_bg = _bigrams(doc_text)
    overlap = len(q_bg & doc_bg) / len(q_bg)
    score = overlap
    if row.name and (query in row.name or row.name in query):
        score += 0.6
    if row.point_code and query.lower() in row.point_code.lower():
        score += 0.4
    if overlap > 0:
        score += 0.2
    return round(score, 3)


def _text_score(query: str, text: str, title: str = "") -> float:
    q_bg = _bigrams(query)
    if not q_bg:
        return 0.0
    overlap = len(q_bg & _bigrams(text)) / len(q_bg)
    score = overlap
    if title and (query in title or title in query):
        score += 0.6
    return round(score, 3)


# ── 向量服务单例 ────────────────────────────────────────


async def _get_vector_services() -> tuple[Any, Any] | None:
    """返回 (embedder, milvus)；测试环境或依赖不可用时返回 None（60 秒后自动重试）。"""
    global _embedder, _milvus, _init_lock, _vector_retry_at
    if get_settings().environment == "test":
        return None
    if _embedder is not None and _milvus is not None:
        return _embedder, _milvus
    if time.time() < _vector_retry_at:
        return None
    if _init_lock is None:
        _init_lock = asyncio.Lock()
    async with _init_lock:
        if _embedder is not None and _milvus is not None:
            return _embedder, _milvus
        try:
            from app.services.embedding import BGELargeEmbeddingService
            from app.services.milvus_client import MilvusService

            milvus = MilvusService()
            await milvus.connect()
            await milvus.ensure_math_chunks()
            _embedder = BGELargeEmbeddingService()
            _milvus = milvus
            return _embedder, _milvus
        except Exception as exc:  # noqa: BLE001
            logger.warning("向量检索不可用，回退关键词检索（60 秒后重试）: %s: %s", type(exc).__name__, exc)
            _vector_retry_at = time.time() + 60
            return None


async def _vector_search(
    query: str,
    *,
    top_k: int = 10,
    chunk_types: list[str] | None = None,
    include_needs_review: bool = False,
) -> list[dict[str, Any]] | None:
    services = await _get_vector_services()
    if services is None:
        return None
    embedder, milvus = services
    try:
        vector = await embedder.embed_query(query)
        hits = await milvus.search_math_chunks(
            vector,
            top_k=top_k,
            chunk_types=chunk_types,
            include_needs_review=include_needs_review,
        )
        return hits
    except Exception as exc:  # noqa: BLE001
        logger.warning("向量检索失败，回退关键词检索: %s: %s", type(exc).__name__, exc)
        return None


# ── 知识点检索 ──────────────────────────────────────────


async def _keyword_retrieve(
    session: AsyncSession, q: str, top_k: int
) -> list[dict[str, Any]]:
    rows = list(
        (
            await session.scalars(
                select(MathKnowledgePoint).where(MathKnowledgePoint.status == "active")
            )
        ).all()
    )
    scored = [(_score(q, row), row) for row in rows]
    scored = [(s, row) for s, row in scored if s > 0]
    scored.sort(key=lambda item: item[0], reverse=True)
    hits: list[dict[str, Any]] = []
    for score, row in scored[:top_k]:
        hits.append(
            {
                "chunk_id": row.chunk_id,
                "point_code": row.point_code,
                "name": row.name,
                "theme": row.theme,
                "definition": row.definition,
                "standard": row.standard,
                "quality_flag": row.quality_flag or "ok",
                "score": min(score, 1.0),
            }
        )
    return hits


async def retrieve_with_mode(
    session: AsyncSession, query: str, top_k: int = 5
) -> tuple[list[dict], str]:
    """知识点混合检索：向量 + 关键词 RRF 融合；向量不可用时回退关键词。返回 (hits, mode)。"""
    q = (query or "").strip()
    if not q:
        return [], "keyword"

    kw_hits = await _keyword_retrieve(session, q, top_k=max(top_k * 3, 15))
    # 知识点包含 needs_review：87/271 考点为「定义表述待复核」，排除会让这些考点不可检索；
    # 检索结果带 quality_flag 供上层提示，避免整类考点漏召回。
    vec_hits = await _vector_search(
        q, top_k=max(top_k * 3, 15), chunk_types=["knowledge_point"], include_needs_review=True
    )

    if not vec_hits:
        return kw_hits[:top_k], "keyword"

    # RRF 融合（按 point_code 对齐，向量权重略高于关键词）
    kw_rank = {h["point_code"]: i for i, h in enumerate(kw_hits)}
    vec_rank = {h["point_code"]: i for i, h in enumerate(vec_hits) if h.get("point_code")}
    rrf: dict[str, float] = {}
    for code in set(kw_rank) | set(vec_rank):
        score = 0.0
        if code in kw_rank:
            score += RRF_KW_WEIGHT / (RRF_K + kw_rank[code])
        if code in vec_rank:
            score += RRF_VEC_WEIGHT / (RRF_K + vec_rank[code])
        rrf[code] = score

    top_codes = sorted(rrf, key=lambda c: rrf[c], reverse=True)[:top_k]
    rows = {
        r.point_code: r
        for r in (
            await session.scalars(
                select(MathKnowledgePoint).where(MathKnowledgePoint.point_code.in_(top_codes))
            )
        ).all()
    }
    hits: list[dict[str, Any]] = []
    for code in top_codes:
        row = rows.get(code)
        if row is None:
            continue
        hits.append(
            {
                "chunk_id": row.chunk_id,
                "point_code": row.point_code,
                "name": row.name,
                "theme": row.theme,
                "definition": row.definition,
                "standard": row.standard,
                "quality_flag": row.quality_flag or "ok",
                "score": round(
                    min(1.0, rrf[code] * RRF_K / (RRF_KW_WEIGHT + RRF_VEC_WEIGHT)), 3
                ),
            }
        )
    return hits, "hybrid"


async def retrieve(session: AsyncSession, query: str, top_k: int = 5) -> list[dict]:
    hits, _mode = await retrieve_with_mode(session, query, top_k=top_k)
    return hits


# ── 通用切片检索（方法 / 教案环节 / 题目） ───────────────


async def retrieve_chunks(
    session: AsyncSession,
    query: str,
    *,
    chunk_types: list[str] | None = None,
    top_k: int = 5,
    include_needs_review: bool = False,
) -> list[dict[str, Any]]:
    """通用切片检索（method / lesson_plan / question / knowledge_point）。

    返回字段：chunk_id, chunk_type, point_code, title, text, score, quality_flag。
    向量不可用时对 methods / lesson_plan 做关键词回退，其余类型返回空。
    """
    q = (query or "").strip()
    if not q:
        return []

    vec_hits = await _vector_search(
        q,
        top_k=top_k,
        chunk_types=chunk_types,
        include_needs_review=include_needs_review,
    )
    if vec_hits is not None:
        out = []
        for h in vec_hits:
            out.append(
                {
                    "chunk_id": h.get("chunk_id", ""),
                    "chunk_type": h.get("chunk_type", ""),
                    "point_code": h.get("point_code", ""),
                    "title": h.get("title", ""),
                    "text": h.get("text", ""),
                    "score": float(h.get("score", 0.0)),
                    "quality_flag": h.get("quality_flag", "ok"),
                }
            )
        return out[:top_k]

    # 关键词回退
    types = set(chunk_types) if chunk_types else {"method", "lesson_plan"}
    scored: list[tuple[float, dict[str, Any]]] = []
    if "method" in types:
        rows = (await session.scalars(select(MathMethod))).all()
        for r in rows:
            if not include_needs_review and (r.quality_flag or "ok") != "ok":
                continue
            s = _text_score(q, " ".join([r.title or "", r.description or "", r.fix_advice or ""]), r.title or "")
            if s > 0:
                scored.append(
                    (
                        s,
                        {
                            "chunk_id": r.chunk_id,
                            "chunk_type": "method",
                            "point_code": r.point_code,
                            "title": r.title,
                            "text": r.description or "",
                            "score": round(min(s, 1.0), 3),
                            "quality_flag": r.quality_flag or "ok",
                        },
                    )
                )
    if "lesson_plan" in types:
        rows = (await session.scalars(select(LessonPlanChunk))).all()
        for r in rows:
            if not include_needs_review and (r.quality_flag or "ok") != "ok":
                continue
            s = _text_score(
                q,
                " ".join([r.plan_title or "", r.section_name or "", (r.content or "")[:2000]]),
                r.section_name or "",
            )
            if s > 0:
                scored.append(
                    (
                        s,
                        {
                            "chunk_id": r.chunk_id,
                            "chunk_type": "lesson_plan",
                            "point_code": ",".join(r.point_codes or []),
                            "title": f"{r.plan_title}｜{r.section_name}",
                            "text": (r.content or "")[:1500],
                            "score": round(min(s, 1.0), 3),
                            "quality_flag": r.quality_flag or "ok",
                        },
                    )
                )
    scored.sort(key=lambda item: item[0], reverse=True)
    return [hit for _, hit in scored[:top_k]]


async def list_knowledge(
    session: AsyncSession,
    *,
    q: str | None = None,
    theme: str | None = None,
    limit: int = 20,
) -> tuple[int, list[dict]]:
    stmt = select(MathKnowledgePoint)
    if q:
        pattern = f"%{q}%"
        stmt = stmt.where(
            or_(
                MathKnowledgePoint.name.ilike(pattern),
                MathKnowledgePoint.definition.ilike(pattern),
                MathKnowledgePoint.point_code.ilike(pattern),
            )
        )
    if theme:
        stmt = stmt.where(MathKnowledgePoint.theme == theme)
    rows = (await session.scalars(stmt.limit(limit))).all()
    items = [
        {
            "chunk_id": row.chunk_id,
            "point_code": row.point_code,
            "name": row.name,
            "theme": row.theme,
            "definition": row.definition,
            "standard": row.standard,
            "quality_flag": row.quality_flag or "ok",
            "score": 0.0,
        }
        for row in rows
    ]
    return len(items), items


class RagService:
    """面向多智能体辅导模块的 grounding 服务（同步只读查询 MathKnowledgePoint）。"""

    def build_grounding_context(self, kp_name: str) -> dict:
        """按知识点名称召回考点内容，拼接为纯文本 grounding 上下文。

        Returns:
            {"flat_knowledge_text": str}；无命中或异常时为空字符串。
        """
        try:
            query = (kp_name or "").strip()
            if not query:
                return {"flat_knowledge_text": ""}

            from app.core.database import _init_once

            _init_once()
            from app.core.database import _sync_engine

            if _sync_engine is None:
                return {"flat_knowledge_text": ""}

            from sqlalchemy.orm import Session

            with Session(_sync_engine) as session:
                rows = list(
                    session.query(MathKnowledgePoint)
                    .filter(MathKnowledgePoint.status == "active")
                    .all()
                )

            scored = []
            for row in rows:
                score = 0.0
                name = row.name or ""
                theme = row.theme or ""
                code = row.point_code or ""
                if query and (query in name or name in query):
                    score += 3.0
                for kw in (row.keywords or []):
                    kw = str(kw)
                    if kw and (kw in query or query in kw):
                        score += 1.5
                if theme and (theme in query or query in theme):
                    score += 1.0
                if code and query.lower() in code.lower():
                    score += 1.0
                if score > 0:
                    scored.append((score, row))

            scored.sort(key=lambda item: item[0], reverse=True)

            lines = []
            for _, row in scored[:3]:
                misconceptions = "；".join(str(m) for m in (row.misconceptions or [])[:3])
                lines.append(
                    "【{}({})】定义: {} 课标: {} 易错点: {}".format(
                        row.name,
                        row.point_code,
                        (row.definition or "").strip(),
                        (row.standard or "").strip(),
                        misconceptions,
                    )
                )
            return {"flat_knowledge_text": "\n".join(lines)}
        except Exception:
            return {"flat_knowledge_text": ""}


# 全局单例（供 knowledge_agent 等辅导模块使用）
rag_service = RagService()
