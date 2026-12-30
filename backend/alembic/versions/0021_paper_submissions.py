"""作业提交与逐题评分表（M2 作业批改与学情闭环）。

Revision ID: 0021_paper_submissions
Revises: 0020_paper_deadline
Create Date: 2026-12-29

说明：
- paper_submissions：学生对试卷的作答提交（一人一卷一份，截止前重交=覆盖）；
- submission_question_grades：逐题评分（AI 批改 + AI 复核 + 抽样人工审核）；
- inspector 判断存在性，可重复执行。
"""

from collections.abc import Sequence

from alembic import op
import sqlalchemy as sa


revision: str = "0021_paper_submissions"
down_revision: str | Sequence[str] | None = "0020_paper_deadline"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    bind = op.get_bind()
    insp = sa.inspect(bind)
    tables = set(insp.get_table_names())

    if "paper_submissions" not in tables:
        op.create_table(
            "paper_submissions",
            sa.Column("id", sa.Uuid(), primary_key=True),
            sa.Column(
                "paper_id",
                sa.Uuid(),
                sa.ForeignKey("exam_papers.id", ondelete="CASCADE"),
                nullable=False,
            ),
            sa.Column(
                "class_id",
                sa.Uuid(),
                sa.ForeignKey("school_classes.id", ondelete="CASCADE"),
                nullable=False,
            ),
            sa.Column(
                "student_id",
                sa.Uuid(),
                sa.ForeignKey("users.id", ondelete="CASCADE"),
                nullable=False,
            ),
            sa.Column("answers", sa.JSON(), nullable=False, server_default="{}"),
            sa.Column("status", sa.String(20), nullable=False, server_default="submitted"),
            sa.Column("total_score", sa.Float(), nullable=True),
            sa.Column("sampling_done", sa.Boolean(), nullable=False, server_default=sa.false()),
            sa.Column(
                "submitted_at",
                sa.DateTime(timezone=True),
                nullable=False,
                server_default=sa.func.now(),
            ),
            sa.Column(
                "created_at",
                sa.DateTime(timezone=True),
                nullable=False,
                server_default=sa.func.now(),
            ),
            sa.Column(
                "updated_at",
                sa.DateTime(timezone=True),
                nullable=False,
                server_default=sa.func.now(),
            ),
            sa.UniqueConstraint(
                "paper_id", "student_id", name="uq_paper_submissions_paper_student"
            ),
        )
        op.create_index("ix_paper_submissions_paper_id", "paper_submissions", ["paper_id"])
        op.create_index("ix_paper_submissions_class_id", "paper_submissions", ["class_id"])
        op.create_index("ix_paper_submissions_student_id", "paper_submissions", ["student_id"])
        op.create_index("ix_paper_submissions_status", "paper_submissions", ["status"])

    if "submission_question_grades" not in tables:
        op.create_table(
            "submission_question_grades",
            sa.Column("id", sa.Uuid(), primary_key=True),
            sa.Column(
                "submission_id",
                sa.Uuid(),
                sa.ForeignKey("paper_submissions.id", ondelete="CASCADE"),
                nullable=False,
            ),
            sa.Column(
                "question_id",
                sa.Uuid(),
                sa.ForeignKey("questions.id", ondelete="CASCADE"),
                nullable=False,
            ),
            sa.Column("order_index", sa.Integer(), nullable=False, server_default="0"),
            sa.Column("full_score", sa.Float(), nullable=False, server_default="0"),
            sa.Column("answer", sa.Text(), nullable=True),
            sa.Column("answer_images", sa.JSON(), nullable=False, server_default="[]"),
            sa.Column(
                "grade_status", sa.String(20), nullable=False, server_default="ai_graded"
            ),
            sa.Column("ai_score", sa.Float(), nullable=True),
            sa.Column("error_type", sa.String(40), nullable=True),
            sa.Column("feedback", sa.Text(), nullable=True),
            sa.Column("ai_review", sa.String(20), nullable=True),
            sa.Column("ai_review_comment", sa.Text(), nullable=True),
            sa.Column("sampled", sa.Boolean(), nullable=False, server_default=sa.false()),
            sa.Column("teacher_review", sa.String(20), nullable=True),
            sa.Column("teacher_score", sa.Float(), nullable=True),
            sa.Column("teacher_comment", sa.Text(), nullable=True),
            sa.Column("point_code", sa.String(40), nullable=True),
            sa.Column("question_type", sa.String(20), nullable=True),
            sa.Column(
                "created_at",
                sa.DateTime(timezone=True),
                nullable=False,
                server_default=sa.func.now(),
            ),
            sa.Column(
                "updated_at",
                sa.DateTime(timezone=True),
                nullable=False,
                server_default=sa.func.now(),
            ),
            sa.UniqueConstraint(
                "submission_id", "question_id", name="uq_submission_question_grades_sub_q"
            ),
        )
        op.create_index(
            "ix_submission_question_grades_submission_id",
            "submission_question_grades",
            ["submission_id"],
        )
        op.create_index(
            "ix_submission_question_grades_question_id",
            "submission_question_grades",
            ["question_id"],
        )
        op.create_index(
            "ix_submission_question_grades_point_code",
            "submission_question_grades",
            ["point_code"],
        )

    _add_notebook_question_id()


def _add_notebook_question_id() -> None:
    bind = op.get_bind()
    insp = sa.inspect(bind)
    if "error_notebooks" not in insp.get_table_names():
        return
    cols = {c["name"] for c in insp.get_columns("error_notebooks")}
    if "question_id" not in cols:
        op.add_column(
            "error_notebooks",
            sa.Column("question_id", sa.Uuid(), nullable=True),
        )
        op.create_index(
            "ix_error_notebooks_question_id", "error_notebooks", ["question_id"]
        )


def downgrade() -> None:
    bind = op.get_bind()
    insp = sa.inspect(bind)
    tables = set(insp.get_table_names())
    if "error_notebooks" in tables:
        cols = {c["name"] for c in insp.get_columns("error_notebooks")}
        if "question_id" in cols:
            op.drop_index("ix_error_notebooks_question_id", table_name="error_notebooks")
            op.drop_column("error_notebooks", "question_id")
    if "submission_question_grades" in tables:
        op.drop_index(
            "ix_submission_question_grades_point_code", table_name="submission_question_grades"
        )
        op.drop_index(
            "ix_submission_question_grades_question_id", table_name="submission_question_grades"
        )
        op.drop_index(
            "ix_submission_question_grades_submission_id", table_name="submission_question_grades"
        )
        op.drop_table("submission_question_grades")
    if "paper_submissions" in tables:
        op.drop_index("ix_paper_submissions_status", table_name="paper_submissions")
        op.drop_index("ix_paper_submissions_student_id", table_name="paper_submissions")
        op.drop_index("ix_paper_submissions_class_id", table_name="paper_submissions")
        op.drop_index("ix_paper_submissions_paper_id", table_name="paper_submissions")
        op.drop_table("paper_submissions")