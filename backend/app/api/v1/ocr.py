"""M2 手写识别 API（粗版：上传保存 + 占位结构化，TODO 接入公式识别模型）。"""

from __future__ import annotations

from uuid import UUID

from fastapi import APIRouter, File, Form, UploadFile

from app.api.dependencies import CurrentUser, SessionDependency
from app.schemas.correction import RecognizeResponse
from app.services import ocr_service

router = APIRouter(prefix="/ocr", tags=["ocr"])


@router.post("/math-recognize", response_model=RecognizeResponse)
async def math_recognize(
    session: SessionDependency,
    current_user: CurrentUser,
    file: UploadFile = File(...),
    text_hint: str | None = Form(default=None),
    class_id: UUID | None = Form(default=None),
) -> RecognizeResponse:
    """上传手写解题图片，返回结构化识别结果（粗版占位）。"""
    data = await file.read()
    submission = await ocr_service.recognize(
        session,
        filename=file.filename,
        data=data,
        user_id=current_user.id,
        class_id=class_id,
        text_hint=text_hint,
    )
    return RecognizeResponse(
        submission_id=submission.id,
        status=submission.status,
        latex=submission.recognized_latex or "",
        recognized_text=submission.recognized_text or "",
        structured_steps=submission.structured_steps or [],
    )
