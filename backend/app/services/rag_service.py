"""M5 数学知识库检索服务（粗版：关键词 + 二元组重叠打分，预留 Milvus 语义检索 TODO）。"""

from __future__ import annotations

from sqlalchemy import or_, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.models import MathKnowledgePoint


def _bigrams(text: str) -> set[str]:
    text = "".join(text.split())
    if len(text) <= 1:
        return {text} if text else set()
    return {text[i : i + 2] for i in range(len(text) - 1)}


def _score(query: str, row: MathKnowledgePoint) -> float:
    q_bg = _bigrams(query)
    if not q_bg:
        return 0.0
    name_bg = _bigrams(row.name or "")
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


async def retrieve(session: AsyncSession, query: str, top_k: int = 5) -> list[dict]:
    """按关键词召回考点（粗版实现）。

    TODO(M5): 接入 BGE-large-zh 向量 + Milvus 混合检索，替换关键词打分。
    """
    q = query.strip()
    if not q:
        return []

    rows = list(
        (await session.scalars(select(MathKnowledgePoint).where(MathKnowledgePoint.status == "active"))).all()
    )
    scored = [( _score(q, row), row) for row in rows]
    scored = [(s, row) for s, row in scored if s > 0]
    scored.sort(key=lambda item: item[0], reverse=True)

    hits: list[dict] = []
    for score, row in scored[:top_k]:
        hits.append(
            {
                "chunk_id": row.chunk_id,
                "point_code": row.point_code,
                "name": row.name,
                "theme": row.theme,
                "definition": row.definition,
                "standard": row.standard,
                "score": min(score, 1.0),
            }
        )
    return hits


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
