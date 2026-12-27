"""导入高中数学切片数据到数据库（粗版）。

数据来源：sx-project/newdata/chunks/knowledge.jsonl（271 条考点）
          sx-project/newdata/chunks/questions.jsonl（1102 道诊断题）
用法（在 backend 目录下）：
    python scripts/import_math_data.py
    python scripts/import_math_data.py --data-dir ../../newdata/chunks
"""

from __future__ import annotations

import argparse
import asyncio
import json
import sys
from pathlib import Path

BACKEND_DIR = Path(__file__).resolve().parent.parent
if str(BACKEND_DIR) not in sys.path:
    sys.path.insert(0, str(BACKEND_DIR))

from sqlalchemy import select  # noqa: E402
from sqlalchemy.ext.asyncio import async_sessionmaker, create_async_engine  # noqa: E402

from app.core.config import get_settings  # noqa: E402
from app.models import Base, MathKnowledgePoint, Question  # noqa: E402

def _default_data_dir() -> Path:
    """兼容工作区目录（sx-project/newdata）与仓库内目录（repo/newdata）。"""
    for base in (BACKEND_DIR.parents[2], BACKEND_DIR.parents[1]):
        candidate = base / "newdata" / "chunks"
        if candidate.exists():
            return candidate
    return BACKEND_DIR.parents[1] / "newdata" / "chunks"


DEFAULT_DATA_DIR = _default_data_dir()


def _load_jsonl(path: Path) -> list[dict]:
    if not path.exists():
        print(f"[WARN] 文件不存在: {path}")
        return []
    rows: list[dict] = []
    with path.open(encoding="utf-8") as fh:
        for line in fh:
            line = line.strip()
            if line:
                rows.append(json.loads(line))
    return rows


async def import_all(data_dir: Path) -> None:
    settings = get_settings()
    db_url = settings.database_url
    if "+aiosqlite" not in db_url and db_url.startswith("sqlite:///"):
        db_url = db_url.replace("sqlite:///", "sqlite+aiosqlite:///", 1)
    engine = create_async_engine(db_url)
    async with engine.begin() as conn:
        await conn.run_sync(Base.metadata.create_all)
    session_factory = async_sessionmaker(engine, expire_on_commit=False)

    knowledge_rows = _load_jsonl(data_dir / "knowledge.jsonl")
    question_rows = _load_jsonl(data_dir / "questions.jsonl")

    async with session_factory() as session:
        # 1) 考点
        existing_k = set(
            (await session.scalars(select(MathKnowledgePoint.chunk_id))).all()
        )
        added_k = 0
        for row in knowledge_rows:
            chunk_id = row.get("chunk_id")
            if not chunk_id or chunk_id in existing_k:
                continue
            source = row.get("source") or {}
            session.add(
                MathKnowledgePoint(
                    chunk_id=chunk_id,
                    point_code=row.get("point_code") or "",
                    name=row.get("name") or "",
                    theme=row.get("theme"),
                    standard=row.get("standard"),
                    definition=row.get("definition"),
                    note=row.get("note"),
                    keywords=row.get("keywords") or [],
                    misconceptions=row.get("misconceptions") or [],
                    prerequisite=row.get("prerequisite") or [],
                    follow_up=row.get("follow_up") or [],
                    embed_text=row.get("embed_text"),
                    source=source,
                    status=row.get("status") or "active",
                )
            )
            existing_k.add(chunk_id)
            added_k += 1

        # 2) 题库
        existing_q = set(
            (await session.scalars(select(Question.chunk_id))).all()
        )
        added_q = 0
        for row in question_rows:
            chunk_id = row.get("chunk_id")
            if not chunk_id or chunk_id in existing_q:
                continue
            source = row.get("source") or {}
            session.add(
                Question(
                    chunk_id=chunk_id,
                    stem=row.get("stem") or "",
                    options=row.get("options") or [],
                    answer=row.get("answer"),
                    solution=row.get("solution"),
                    question_type=row.get("question_type") or "单选",
                    difficulty=row.get("level") or "L1",
                    point_code=row.get("point_code"),
                    source="bank",
                    review_status="approved",
                    dedup_hash=row.get("dedup_hash"),
                    content=row.get("content"),
                    source_meta={
                        "repo": source.get("repo"),
                        "license": source.get("license"),
                        "file": source.get("file"),
                    },
                )
            )
            existing_q.add(chunk_id)
            added_q += 1

        await session.commit()

    await engine.dispose()
    print(
        f"导入完成：考点新增 {added_k}/{len(knowledge_rows)} 条，"
        f"题库新增 {added_q}/{len(question_rows)} 道（已存在则跳过）"
    )


def main() -> None:
    parser = argparse.ArgumentParser(description="导入高中数学切片数据")
    parser.add_argument(
        "--data-dir",
        type=Path,
        default=DEFAULT_DATA_DIR,
        help="包含 knowledge.jsonl / questions.jsonl 的目录",
    )
    args = parser.parse_args()
    asyncio.run(import_all(args.data_dir))


if __name__ == "__main__":
    main()
