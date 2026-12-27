"""数学教学平台业务表（粗版骨架）。

Revision ID: 0014_math_platform_tables
Revises: 0013_activity_logs
Create Date: 2026-12-27
"""

from collections.abc import Sequence

from alembic import op
import sqlalchemy as sa


revision: str = "0014_math_platform_tables"
down_revision: str | None = "0013_activity_logs"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def _ts():
    return sa.DateTime(timezone=True)


def upgrade() -> None:
    op.create_table(
        "school_classes",
        sa.Column("id", sa.Uuid(), primary_key=True),
        sa.Column("name", sa.String(120), nullable=False),
        sa.Column("description", sa.Text(), nullable=True),
        sa.Column("teacher_id", sa.Uuid(), sa.ForeignKey("users.id", ondelete="CASCADE"), nullable=False),
        sa.Column("created_at", _ts(), server_default=sa.func.now(), nullable=False),
        sa.Column("updated_at", _ts(), server_default=sa.func.now(), nullable=False),
    )
    op.create_table(
        "class_members",
        sa.Column("id", sa.Uuid(), primary_key=True),
        sa.Column("class_id", sa.Uuid(), sa.ForeignKey("school_classes.id", ondelete="CASCADE"), nullable=False),
        sa.Column("student_id", sa.Uuid(), sa.ForeignKey("users.id", ondelete="CASCADE"), nullable=False),
        sa.Column("created_at", _ts(), server_default=sa.func.now(), nullable=False),
        sa.Column("updated_at", _ts(), server_default=sa.func.now(), nullable=False),
        sa.UniqueConstraint("class_id", "student_id", name="uq_class_members_class_student"),
    )
    op.create_table(
        "math_knowledge_points",
        sa.Column("chunk_id", sa.String(80), primary_key=True),
        sa.Column("point_code", sa.String(40), nullable=False, index=True),
        sa.Column("name", sa.String(200), nullable=False, index=True),
        sa.Column("theme", sa.String(100), nullable=True, index=True),
        sa.Column("standard", sa.Text(), nullable=True),
        sa.Column("definition", sa.Text(), nullable=True),
        sa.Column("note", sa.Text(), nullable=True),
        sa.Column("keywords", sa.JSON(), nullable=False),
        sa.Column("misconceptions", sa.JSON(), nullable=False),
        sa.Column("prerequisite", sa.JSON(), nullable=False),
        sa.Column("follow_up", sa.JSON(), nullable=False),
        sa.Column("embed_text", sa.Text(), nullable=True),
        sa.Column("source", sa.JSON(), nullable=False),
        sa.Column("status", sa.String(20), nullable=False, server_default="active"),
        sa.Column("created_at", _ts(), server_default=sa.func.now(), nullable=False),
        sa.Column("updated_at", _ts(), server_default=sa.func.now(), nullable=False),
    )
    op.create_table(
        "questions",
        sa.Column("id", sa.Uuid(), primary_key=True),
        sa.Column("chunk_id", sa.String(120), nullable=True, unique=True),
        sa.Column("stem", sa.Text(), nullable=False),
        sa.Column("options", sa.JSON(), nullable=False),
        sa.Column("answer", sa.Text(), nullable=True),
        sa.Column("solution", sa.Text(), nullable=True),
        sa.Column("question_type", sa.String(20), nullable=False, server_default="单选"),
        sa.Column("difficulty", sa.String(10), nullable=False, server_default="L1"),
        sa.Column("point_code", sa.String(40), nullable=True, index=True),
        sa.Column("source", sa.String(20), nullable=False, server_default="generated"),
        sa.Column("review_status", sa.String(20), nullable=False, server_default="pending", index=True),
        sa.Column("review_comment", sa.Text(), nullable=True),
        sa.Column("predicted_difficulty", sa.String(10), nullable=True),
        sa.Column("dedup_hash", sa.String(64), nullable=True, index=True),
        sa.Column("content", sa.Text(), nullable=True),
        sa.Column("source_meta", sa.JSON(), nullable=False),
        sa.Column("created_by", sa.Uuid(), sa.ForeignKey("users.id", ondelete="SET NULL"), nullable=True),
        sa.Column("created_at", _ts(), server_default=sa.func.now(), nullable=False),
        sa.Column("updated_at", _ts(), server_default=sa.func.now(), nullable=False),
    )
    op.create_table(
        "exam_papers",
        sa.Column("id", sa.Uuid(), primary_key=True),
        sa.Column("title", sa.String(200), nullable=False),
        sa.Column("scene", sa.String(40), nullable=True),
        sa.Column("total_score", sa.Float(), nullable=False, server_default="100"),
        sa.Column("structure", sa.JSON(), nullable=False),
        sa.Column("status", sa.String(20), nullable=False, server_default="draft"),
        sa.Column("created_by", sa.Uuid(), sa.ForeignKey("users.id", ondelete="SET NULL"), nullable=True),
        sa.Column("created_at", _ts(), server_default=sa.func.now(), nullable=False),
        sa.Column("updated_at", _ts(), server_default=sa.func.now(), nullable=False),
    )
    op.create_table(
        "paper_questions",
        sa.Column("id", sa.Uuid(), primary_key=True),
        sa.Column("paper_id", sa.Uuid(), sa.ForeignKey("exam_papers.id", ondelete="CASCADE"), nullable=False, index=True),
        sa.Column("question_id", sa.Uuid(), sa.ForeignKey("questions.id", ondelete="CASCADE"), nullable=False, index=True),
        sa.Column("order_index", sa.Integer(), nullable=False, server_default="0"),
        sa.Column("score", sa.Float(), nullable=False, server_default="5"),
        sa.Column("section", sa.String(60), nullable=True),
    )
    op.create_table(
        "handwritten_submissions",
        sa.Column("id", sa.Uuid(), primary_key=True),
        sa.Column("user_id", sa.Uuid(), sa.ForeignKey("users.id", ondelete="SET NULL"), nullable=True, index=True),
        sa.Column("class_id", sa.Uuid(), sa.ForeignKey("school_classes.id", ondelete="SET NULL"), nullable=True, index=True),
        sa.Column("image_path", sa.String(500), nullable=True),
        sa.Column("original_filename", sa.String(255), nullable=True),
        sa.Column("recognized_latex", sa.Text(), nullable=True),
        sa.Column("recognized_text", sa.Text(), nullable=True),
        sa.Column("structured_steps", sa.JSON(), nullable=False),
        sa.Column("diagnosis", sa.JSON(), nullable=False),
        sa.Column("point_code", sa.String(40), nullable=True),
        sa.Column("status", sa.String(20), nullable=False, server_default="uploaded"),
        sa.Column("created_at", _ts(), server_default=sa.func.now(), nullable=False),
        sa.Column("updated_at", _ts(), server_default=sa.func.now(), nullable=False),
    )
    op.create_table(
        "tutoring_sessions",
        sa.Column("id", sa.Uuid(), primary_key=True),
        sa.Column("user_id", sa.Uuid(), sa.ForeignKey("users.id", ondelete="SET NULL"), nullable=True, index=True),
        sa.Column("submission_id", sa.Uuid(), sa.ForeignKey("handwritten_submissions.id", ondelete="SET NULL"), nullable=True),
        sa.Column("point_code", sa.String(40), nullable=True),
        sa.Column("summary", sa.Text(), nullable=True),
        sa.Column("created_at", _ts(), server_default=sa.func.now(), nullable=False),
        sa.Column("updated_at", _ts(), server_default=sa.func.now(), nullable=False),
    )
    op.create_table(
        "tutoring_messages",
        sa.Column("id", sa.Uuid(), primary_key=True),
        sa.Column("session_id", sa.Uuid(), sa.ForeignKey("tutoring_sessions.id", ondelete="CASCADE"), nullable=False, index=True),
        sa.Column("role", sa.String(20), nullable=False),
        sa.Column("content", sa.Text(), nullable=False),
        sa.Column("created_at", _ts(), server_default=sa.func.now(), nullable=False),
        sa.Column("updated_at", _ts(), server_default=sa.func.now(), nullable=False),
    )
    op.create_table(
        "error_notebooks",
        sa.Column("id", sa.Uuid(), primary_key=True),
        sa.Column("user_id", sa.Uuid(), sa.ForeignKey("users.id", ondelete="CASCADE"), nullable=False, index=True),
        sa.Column("submission_id", sa.Uuid(), sa.ForeignKey("handwritten_submissions.id", ondelete="SET NULL"), nullable=True),
        sa.Column("question_text", sa.Text(), nullable=True),
        sa.Column("point_code", sa.String(40), nullable=True, index=True),
        sa.Column("error_type", sa.String(40), nullable=True, index=True),
        sa.Column("diagnosis", sa.JSON(), nullable=False),
        sa.Column("tutoring_summary", sa.Text(), nullable=True),
        sa.Column("created_at", _ts(), server_default=sa.func.now(), nullable=False),
        sa.Column("updated_at", _ts(), server_default=sa.func.now(), nullable=False),
    )
    op.create_table(
        "lesson_plans",
        sa.Column("id", sa.Uuid(), primary_key=True),
        sa.Column("title", sa.String(200), nullable=False),
        sa.Column("topic", sa.String(200), nullable=False),
        sa.Column("lesson_type", sa.String(40), nullable=False),
        sa.Column("content", sa.JSON(), nullable=False),
        sa.Column("full_text", sa.Text(), nullable=True),
        sa.Column("point_codes", sa.JSON(), nullable=False),
        sa.Column("created_by", sa.Uuid(), sa.ForeignKey("users.id", ondelete="SET NULL"), nullable=True),
        sa.Column("created_at", _ts(), server_default=sa.func.now(), nullable=False),
        sa.Column("updated_at", _ts(), server_default=sa.func.now(), nullable=False),
    )
    op.create_table(
        "class_analytics_reports",
        sa.Column("id", sa.Uuid(), primary_key=True),
        sa.Column("class_id", sa.Uuid(), sa.ForeignKey("school_classes.id", ondelete="SET NULL"), nullable=True, index=True),
        sa.Column("title", sa.String(200), nullable=False, server_default="班级学情分析报告"),
        sa.Column("payload", sa.JSON(), nullable=False),
        sa.Column("created_by", sa.Uuid(), sa.ForeignKey("users.id", ondelete="SET NULL"), nullable=True),
        sa.Column("created_at", _ts(), server_default=sa.func.now(), nullable=False),
        sa.Column("updated_at", _ts(), server_default=sa.func.now(), nullable=False),
    )


def downgrade() -> None:
    for table in (
        "class_analytics_reports",
        "lesson_plans",
        "error_notebooks",
        "tutoring_messages",
        "tutoring_sessions",
        "handwritten_submissions",
        "paper_questions",
        "exam_papers",
        "questions",
        "math_knowledge_points",
        "class_members",
        "school_classes",
    ):
        op.drop_table(table)
