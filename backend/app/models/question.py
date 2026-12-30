"""试题库与试卷模型（M1 智能出题与组卷）。"""

from __future__ import annotations

from datetime import datetime
from typing import Optional, Union
from uuid import UUID

from sqlalchemy import DateTime, Float, ForeignKey, Integer, String, Text, UniqueConstraint, Uuid
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.models._types import json_type
from app.models.base import Base, TimestampMixin, UUIDPrimaryKeyMixin


class Question(UUIDPrimaryKeyMixin, TimestampMixin, Base):
    """试题（来源：bank=导入题库 / ai_generated=模型生成 / manual=人工录入）。"""

    __tablename__ = "questions"

    chunk_id: Mapped[Union[str, None]] = mapped_column(String(120), nullable=True, unique=True)
    stem: Mapped[str] = mapped_column(Text(), nullable=False)
    options: Mapped[list] = mapped_column(json_type, nullable=False, default=list)
    answer: Mapped[Union[str, None]] = mapped_column(Text(), nullable=True)
    solution: Mapped[Union[str, None]] = mapped_column(Text(), nullable=True)
    question_type: Mapped[str] = mapped_column(String(20), nullable=False, default="单选")
    difficulty: Mapped[str] = mapped_column(String(10), nullable=False, default="L1")
    point_code: Mapped[Union[str, None]] = mapped_column(String(40), nullable=True, index=True)
    source: Mapped[str] = mapped_column(String(20), nullable=False, default="ai_generated")
    # 题目类别：original=原创 / variant=变式 / final=综合压轴；题库题为空
    question_category: Mapped[Union[str, None]] = mapped_column(String(20), nullable=True, index=True)
    # 变式题绑定的母题 ID（题库原题）
    mother_question_id: Mapped[Union[UUID, None]] = mapped_column(Uuid, nullable=True)
    review_status: Mapped[str] = mapped_column(
        String(20), nullable=False, default="pending", index=True
    )
    review_comment: Mapped[Union[str, None]] = mapped_column(Text(), nullable=True)
    # 大模型一审：ok=自动通过 / needs_review=待人工抽检 / failed=模型不可用
    llm_review_status: Mapped[Union[str, None]] = mapped_column(String(20), nullable=True)
    llm_review_comment: Mapped[Union[str, None]] = mapped_column(Text(), nullable=True)
    predicted_difficulty: Mapped[Union[str, None]] = mapped_column(String(10), nullable=True)
    dedup_hash: Mapped[Union[str, None]] = mapped_column(String(64), nullable=True, index=True)
    quality_flag: Mapped[str] = mapped_column(String(20), nullable=False, default="ok")
    content: Mapped[Union[str, None]] = mapped_column(Text(), nullable=True)
    source_meta: Mapped[dict] = mapped_column(json_type, nullable=False, default=dict)
    created_by: Mapped[Union[UUID, None]] = mapped_column(
        ForeignKey("users.id", ondelete="SET NULL"), nullable=True
    )


class ExamPaper(UUIDPrimaryKeyMixin, TimestampMixin, Base):
    """试卷。"""

    __tablename__ = "exam_papers"

    title: Mapped[str] = mapped_column(String(200), nullable=False)
    scene: Mapped[Union[str, None]] = mapped_column(String(40), nullable=True)
    total_score: Mapped[float] = mapped_column(Float, nullable=False, default=100.0)
    structure: Mapped[dict] = mapped_column(json_type, nullable=False, default=dict)
    status: Mapped[str] = mapped_column(String(20), nullable=False, default="draft")
    # 作答截止时间（None=不限时间），超过后学生端不可见/不可做
    deadline: Mapped[Union[datetime, None]] = mapped_column(
        DateTime(timezone=True), nullable=True
    )
    created_by: Mapped[Union[UUID, None]] = mapped_column(
        ForeignKey("users.id", ondelete="SET NULL"), nullable=True
    )

    items: Mapped[list[PaperQuestion]] = relationship(
        back_populates="paper", cascade="all, delete-orphan"
    )


class PaperQuestion(UUIDPrimaryKeyMixin, Base):
    """试卷题目关联（顺序 + 分值 + 大题分组）。"""

    __tablename__ = "paper_questions"

    paper_id: Mapped[UUID] = mapped_column(
        ForeignKey("exam_papers.id", ondelete="CASCADE"), nullable=False, index=True
    )
    question_id: Mapped[UUID] = mapped_column(
        ForeignKey("questions.id", ondelete="CASCADE"), nullable=False, index=True
    )
    order_index: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    score: Mapped[float] = mapped_column(Float, nullable=False, default=5.0)
    section: Mapped[Union[str, None]] = mapped_column(String(60), nullable=True)

    paper: Mapped[ExamPaper] = relationship(back_populates="items")
    question: Mapped[Optional[Question]] = relationship()


class PaperAssignment(UUIDPrimaryKeyMixin, TimestampMixin, Base):
    """试卷发放记录：教师发布试卷时指定接收班级，学生端按班级接收。"""

    __tablename__ = "paper_assignments"
    __table_args__ = (
        UniqueConstraint("paper_id", "class_id", name="uq_paper_assignments_paper_class"),
    )

    paper_id: Mapped[UUID] = mapped_column(
        ForeignKey("exam_papers.id", ondelete="CASCADE"), nullable=False, index=True
    )
    class_id: Mapped[UUID] = mapped_column(
        ForeignKey("school_classes.id", ondelete="CASCADE"), nullable=False, index=True
    )
    assigned_by: Mapped[Union[UUID, None]] = mapped_column(
        ForeignKey("users.id", ondelete="SET NULL"), nullable=True
    )
    # 该班级作业的抽样审核比例（0~1）；为空时使用全局默认 GRADING_SAMPLE_RATE
    sampling_ratio: Mapped[Union[float, None]] = mapped_column(Float, nullable=True)
