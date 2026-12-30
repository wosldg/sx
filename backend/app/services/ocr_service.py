"""M2 手写识别服务：保存图片 + 解题步骤结构化。

优先使用 text_hint；未提供时视觉 LLM 整图转写手写解题过程（每行一步）。
"""

from __future__ import annotations

import re
import uuid
from pathlib import Path
from typing import Optional
from uuid import UUID

from sqlalchemy.ext.asyncio import AsyncSession

from app.models import HandwrittenSubmission

UPLOAD_DIR = Path(__file__).resolve().parent.parent.parent / "storage" / "uploads"

# 行首「第N步：」前缀（前端按 index 统一编号，避免重复显示）
_STEP_PREFIX_RE = re.compile(r"^第\s*[0-9一二三四五六七八九十百]+\s*步\s*[、:：.．]?\s*")


def _to_steps(text: str) -> list[dict]:
    steps: list[dict] = []
    for index, line in enumerate([ln.strip() for ln in text.splitlines() if ln.strip()], start=1):
        steps.append({"index": index, "content": _STEP_PREFIX_RE.sub("", line).strip()})
    return steps


async def recognize(
    session: AsyncSession,
    *,
    filename: str | None,
    data: bytes,
    user_id: UUID | None = None,
    class_id: UUID | None = None,
    text_hint: str | None = None,
) -> HandwrittenSubmission:
    """保存上传图片并生成结构化解题步骤（text_hint 优先，否则视觉 LLM 转写）。"""
    UPLOAD_DIR.mkdir(parents=True, exist_ok=True)
    suffix = Path(filename or "upload.png").suffix or ".png"
    saved_path = UPLOAD_DIR / f"{uuid.uuid4().hex}{suffix}"
    saved_path.write_bytes(data)

    text = (text_hint or "").strip()
    if not text:
        # 纯图片上传：视觉 LLM 转写手写解题过程为文本步骤
        from app.services import formula_recognition_service as frs

        text = await frs.transcribe_solution_steps(str(saved_path)) or ""
    steps = _to_steps(text) if text else []

    submission = HandwrittenSubmission(
        user_id=user_id,
        class_id=class_id,
        image_path=str(saved_path),
        original_filename=filename,
        recognized_text=text or None,
        recognized_latex=None,
        structured_steps=steps,
        diagnosis={},
        status="recognized" if steps else "uploaded",
    )
    session.add(submission)
    await session.commit()
    await session.refresh(submission)
    return submission


async def get_submission(session: AsyncSession, submission_id: UUID) -> Optional[HandwrittenSubmission]:
    return await session.get(HandwrittenSubmission, submission_id)
