"""M2 手写识别服务（粗版：保存图片 + 结构化占位，TODO 接入自训练公式识别模型）。"""

from __future__ import annotations

import uuid
from pathlib import Path
from typing import Optional
from uuid import UUID

from sqlalchemy.ext.asyncio import AsyncSession

from app.models import HandwrittenSubmission

UPLOAD_DIR = Path(__file__).resolve().parent.parent.parent / "storage" / "uploads"


async def recognize(
    session: AsyncSession,
    *,
    filename: str | None,
    data: bytes,
    user_id: UUID | None = None,
    class_id: UUID | None = None,
    text_hint: str | None = None,
) -> HandwrittenSubmission:
    """保存上传图片并生成结构化步骤占位。

    TODO(M2/M7): 调用 ml/training/train_formula_recognition.py 训练出的模型识别 LaTeX，
    再用 LLM 将 LaTeX + 题干结构化为解题步骤。
    """
    UPLOAD_DIR.mkdir(parents=True, exist_ok=True)
    suffix = Path(filename or "upload.png").suffix or ".png"
    saved_path = UPLOAD_DIR / f"{uuid.uuid4().hex}{suffix}"
    saved_path.write_bytes(data)

    text = (text_hint or "").strip()
    steps: list[dict] = []
    if text:
        for index, line in enumerate([ln.strip() for ln in text.splitlines() if ln.strip()], start=1):
            steps.append({"index": index, "content": line})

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
