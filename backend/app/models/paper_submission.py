"""作业提交与逐题评分模型（M2 作业批改与学情闭环）。"""

from __future__ import annotations

from datetime import datetime
from typing import Optional, Union
from uuid import UUID

from sqlalchemy import (
    Boolean,
    DateTime,
    Float,
    ForeignKey,
    Integer,
    String,
    Text,
    UniqueConstraint,
    func,
)
from sqlalchemy.orm import Mapped, mapped_column

from app.models._types import json_type
from app.models.base import Base, TimestampMixin, UUIDPrimaryKeyMixin


class PaperSubmission(UUIDPrimaryKeyMixin, TimestampMixin, Base):
    """学生对某份试卷的作答提交（一人一卷一份，截止前重交=覆盖）。

    状态机：submitted（待批改）→ grading（AI 批改中）→ graded（待抽样审核）→ published（已发布）
    """

    __tablename__ = "paper_submissions"
    __table_args__ = (
        UniqueConstraint("paper_id", "student_id", name="uq_paper_submissions_paper_student"),
    )

    paper_id: Mapped[UUID] = mapped_column(
        ForeignKey("exam_papers.id", ondelete="CASCADE"), nullable=False, index=True
    )
    class_id: Mapped[UUID] = mapped_column(
        ForeignKey("school_classes.id", ondelete="CASCADE"), nullable=False, index=True
    )
    student_id: Mapped[UUID] = mapped_column(
        ForeignKey("users.id", ondelete="CASCADE"), nullable=False, index=True
    )
    # {question_id: {"text": "...", "images": [路径...]}}
    answers: Mapped[dict] = mapped_column(json_type, nullable=False, default=dict)
    status: Mapped[str] = mapped_column(String(20), nullable=False, default="submitted", index=True)
    total_score: Mapped[Union[float, None]] = mapped_column(Float, nullable=True)
    sampling_done: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)
    submitted_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, server_default=func.now()
    )


class SubmissionQuestionGrade(UUIDPrimaryKeyMixin, TimestampMixin, Base):
    """逐题评分记录（AI 批改 + AI 审核 + 抽样人工审核）。

    final_score = teacher_score ?? ai_score（教师改分优先）。
    """

    __tablename__ = "submission_question_grades"
    __table_args__ = (
        UniqueConstraint("submission_id", "question_id", name="uq_submission_question_grades_sub_q"),
    )

    submission_id: Mapped[UUID] = mapped_column(
        ForeignKey("paper_submissions.id", ondelete="CASCADE"), nullable=False, index=True
    )
    question_id: Mapped[UUID] = mapped_column(
        ForeignKey("questions.id", ondelete="CASCADE"), nullable=False, index=True
    )
    order_index: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    full_score: Mapped[float] = mapped_column(Float, nullable=False, default=0.0)
    answer: Mapped[Union[str, None]] = mapped_column(Text(), nullable=True)
    answer_images: Mapped[list] = mapped_column(json_type, nullable=False, default=list)
    # ai_graded=AI 已批改 / pending_manual=图片批改失败待人工
    grade_status: Mapped[str] = mapped_column(String(20), nullable=False, default="ai_graded")
    ai_score: Mapped[Union[float, None]] = mapped_column(Float, nullable=True)
    # 错误类型 E1–E7（对题为空）
    error_type: Mapped[Union[str, None]] = mapped_column(String(40), nullable=True)
    feedback: Mapped[Union[str, None]] = mapped_column(Text(), nullable=True)
    # AI 复核：pass / needs_review
    ai_review: Mapped[Union[str, None]] = mapped_column(String(20), nullable=True)
    ai_review_comment: Mapped[Union[str, None]] = mapped_column(Text(), nullable=True)
    sampled: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)
    # 教师审核：pending / approved / rejected（未入样为 null）
    teacher_review: Mapped[Union[str, None]] = mapped_column(String(20), nullable=True)
    teacher_score: Mapped[Union[float, None]] = mapped_column(Float, nullable=True)
    teacher_comment: Mapped[Union[str, None]] = mapped_column(Text(), nullable=True)
    # 冗余字段（供学情统计）
    point_code: Mapped[Union[str, None]] = mapped_column(String(40), nullable=True, index=True)
    question_type: Mapped[Union[str, None]] = mapped_column(String(20), nullable=True)