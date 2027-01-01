"""M2 批改 / 辅导 / 错题本 Schema（粗版）。"""

from __future__ import annotations

from datetime import datetime
from typing import Literal, Optional
from uuid import UUID

from pydantic import BaseModel, ConfigDict, Field


class RecognizeResponse(BaseModel):
    submission_id: UUID
    status: str
    latex: str = ""
    recognized_text: str = ""
    structured_steps: list[dict] = Field(default_factory=list)
    note: str = ""


class DiagnoseRequest(BaseModel):
    submission_id: Optional[UUID] = None
    steps_text: Optional[str] = None
    standard_solution: Optional[str] = None
    point_code: Optional[str] = None
    question_text: Optional[str] = None


class ErrorItem(BaseModel):
    step_index: Optional[int] = None
    error_type: str
    location: Optional[str] = None
    reason: Optional[str] = None


class DiagnoseResponse(BaseModel):
    submission_id: Optional[UUID] = None
    # False=未提供可诊断的解题步骤（无步骤时 errors 为空不代表"无错误"）
    diagnosed: bool = True
    error_count: int = 0
    errors: list[ErrorItem] = Field(default_factory=list)
    weak_points: list[str] = Field(default_factory=list)
    summary: str = ""
    notebook_id: Optional[UUID] = None


class TutorChatRequest(BaseModel):
    message: str = Field(min_length=1)
    session_id: Optional[UUID] = None
    submission_id: Optional[UUID] = None
    context: Optional[str] = None


class TutorChatResponse(BaseModel):
    session_id: UUID
    answer: str


class NotebookItemOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: UUID
    user_id: UUID
    submission_id: Optional[UUID] = None
    question_text: Optional[str] = None
    # 题目类型（单选/多选/填空/解答）与选项，保持与原题一致
    question_type: Optional[str] = None
    options: list[str] = Field(default_factory=list)
    point_code: Optional[str] = None
    error_type: Optional[str] = None
    diagnosis: dict = Field(default_factory=dict)
    tutoring_summary: Optional[str] = None
    # 是否已掌握（答对「去做错题」后置为 true）
    mastered: bool = False
    mastered_at: Optional[str] = None
    # 学生当时的作答内容（作业批改取逐题作答，诊断收录取识别文本），用于「导入错题本即诊断」
    student_answer: Optional[str] = None
    created_at: datetime


class NotebookListResponse(BaseModel):
    total: int
    items: list[NotebookItemOut]


class NotebookCheckRequest(BaseModel):
    """错题本「去做错题」答案核对请求。"""

    source: Literal["notebook", "agent"] = "notebook"
    item_id: str = Field(min_length=1)
    answer_text: str = Field(min_length=1, max_length=4000)


class NotebookCheckResponse(BaseModel):
    correct: bool
    mastered: bool
    feedback: str = ""
    correct_answer: Optional[str] = None
    solution: Optional[str] = None
