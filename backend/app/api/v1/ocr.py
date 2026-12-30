"""M2 手写识别 API（视觉模型识别题目内容 + 结构化输出）。"""

from __future__ import annotations

import base64
import logging
from uuid import UUID

from fastapi import APIRouter, File, Form, UploadFile

from app.api.dependencies import CurrentUser, SessionDependency
from app.schemas.correction import RecognizeResponse
from app.services import ocr_service
from app.services.vision_service import vision_service

router = APIRouter(prefix="/ocr", tags=["ocr"])

_MIME_BY_EXT = {"jpg": "jpeg", "jpeg": "jpeg", "png": "png", "webp": "webp", "gif": "gif", "bmp": "bmp"}


async def _vision_recognize(data: bytes, filename: str | None) -> str:
    """调用视觉模型识别图片中的题目内容，返回题目文本（含选项）；失败返回空串。"""
    try:
        ext = (filename or "").rsplit(".", 1)[-1].lower()
        mime = _MIME_BY_EXT.get(ext, "png")
        b64 = base64.b64encode(data).decode("utf-8")
        result = await vision_service.analyze_image(f"data:image/{mime};base64,{b64}")
        if not result.get("success"):
            logging.getLogger("ocr").warning("vision recognize failed: %s", result.get("error"))
            return ""
        parts = [str(result.get("question_text") or "").strip()]
        options = result.get("options") or []
        if options:
            parts.append("\n" + "\n".join(str(o).strip() for o in options if str(o).strip()))
        return "\n".join(p for p in parts if p).strip()
    except Exception:
        logging.getLogger("ocr").exception("vision recognize exception")
        return ""


@router.post("/math-recognize", response_model=RecognizeResponse)
async def math_recognize(
    session: SessionDependency,
    current_user: CurrentUser,
    file: UploadFile = File(...),
    text_hint: str | None = Form(default=None),
    class_id: UUID | None = Form(default=None),
) -> RecognizeResponse:
    """上传题目/手写图片，视觉模型识别题目内容后返回结构化识别结果。"""
    data = await file.read()
    # 优先使用前端传入的 text_hint；否则调用视觉模型识别图片内容
    hint = (text_hint or "").strip()
    if not hint:
        hint = await _vision_recognize(data, file.filename)
    submission = await ocr_service.recognize(
        session,
        filename=file.filename,
        data=data,
        user_id=current_user.id,
        class_id=class_id,
        text_hint=hint or None,
    )
    return RecognizeResponse(
        submission_id=submission.id,
        status=submission.status,
        latex=submission.recognized_latex or "",
        recognized_text=submission.recognized_text or "",
        structured_steps=submission.structured_steps or [],
    )
