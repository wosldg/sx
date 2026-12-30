"""智能组卷异步任务管理（提交 → 后台生成 → 轮询进度）。"""

from __future__ import annotations

import asyncio
import logging
import uuid
from datetime import datetime, timezone
from typing import Any
from uuid import UUID

from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from app.core.database import get_session_factory
from app.services import question_service

logger = logging.getLogger(__name__)

# 进程内任务表：task_id -> {task_id, status, total, done, paper_id, error, message, created_at}
_TASKS: dict[str, dict[str, Any]] = {}
_MAX_KEEP = 200


def _prune() -> None:
    if len(_TASKS) <= _MAX_KEEP:
        return
    finished = [
        (tid, task)
        for tid, task in _TASKS.items()
        if task.get("status") in ("done", "failed")
    ]
    finished.sort(key=lambda pair: pair[1].get("created_at", ""))
    for tid, _ in finished[: len(_TASKS) - _MAX_KEEP]:
        _TASKS.pop(tid, None)


def submit_generation(
    payload: dict[str, Any],
    user_id: UUID | None,
    session: AsyncSession | None = None,
) -> dict[str, Any]:
    """提交组卷任务，返回任务快照；后台 asyncio 任务逐格生成。

    优先复用请求会话绑定的 engine 创建独立会话（测试与生产一致），否则用全局会话工厂。
    """
    session_factory = None
    if session is not None and session.bind is not None:
        session_factory = async_sessionmaker(session.bind, expire_on_commit=False)
    task_id = uuid.uuid4().hex
    total = len(payload.get("blueprint") or [])
    task: dict[str, Any] = {
        "task_id": task_id,
        "status": "pending",
        "total": total,
        "done": 0,
        "message": "任务已提交",
        "paper_id": None,
        "error": None,
        "created_at": datetime.now(timezone.utc).isoformat(),
    }
    _TASKS[task_id] = task
    _prune()
    asyncio.create_task(_run_task(task_id, payload, user_id, session_factory))
    return dict(task)


async def _run_task(
    task_id: str,
    payload: dict[str, Any],
    user_id: UUID | None,
    session_factory: async_sessionmaker | None = None,
) -> None:
    task = _TASKS.get(task_id)
    if task is None:
        return
    task["status"] = "running"
    task["message"] = "正在生成试题…"
    if session_factory is None:
        session_factory = get_session_factory()
    try:
        async with session_factory() as session:
            paper = await question_service.generate_paper(
                session, payload, user_id=user_id, progress=task
            )
        task["paper_id"] = str(paper.id)
        task["done"] = task["total"]
        task["status"] = "done"
        task["message"] = "组卷完成"
    except Exception as exc:  # noqa: BLE001
        logger.exception("paper generation task %s failed", task_id)
        task["status"] = "failed"
        task["error"] = getattr(exc, "message", None) or str(exc) or "组卷失败"
        task["message"] = "组卷失败"


def get_task(task_id: str) -> dict[str, Any] | None:
    task = _TASKS.get(task_id)
    return dict(task) if task is not None else None
