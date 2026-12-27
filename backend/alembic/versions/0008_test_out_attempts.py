"""Add test-out attempt tracking table.

Revision ID: 0008_test_out_attempts
Revises: 0007_spaced_reviews
Create Date: 2026-08-28
"""

from collections.abc import Sequence

from alembic import op
import sqlalchemy as sa

revision: str = "0008_test_out_attempts"
down_revision: str | None = "0007_spaced_reviews"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.create_table(
        "test_out_attempts",
        sa.Column("user_id", sa.String(length=38), nullable=False),
        sa.Column("job_id", sa.String(length=40), nullable=False),
        sa.Column("project_id", sa.String(length=40), nullable=False),
        sa.Column("status", sa.String(length=20), server_default=sa.text("'in_progress'"), nullable=False),
        sa.Column("quiz_id", sa.String(length=40), nullable=True),
        sa.Column("quiz_passed", sa.Boolean(), server_default=sa.text("false"), nullable=False),
        sa.Column("quiz_score", sa.Integer(), nullable=True),
        sa.Column("quiz_feedback", sa.Text(), nullable=True),
        sa.Column("practical_submission_id", sa.String(length=40), nullable=True),
        sa.Column("practical_score", sa.Integer(), nullable=True),
        sa.Column("failure_reason", sa.Text(), nullable=True),
        sa.Column("completed_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("id", sa.Uuid(), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False),
        sa.PrimaryKeyConstraint("id", name="pk_test_out_attempts"),
        sa.UniqueConstraint("user_id", "job_id", "project_id", name="uq_toa_user_job_project"),
    )
    op.create_index("ix_test_out_attempts_user_id", "test_out_attempts", ["user_id"])
    op.create_index("ix_test_out_attempts_job_id", "test_out_attempts", ["job_id"])
    op.create_index("ix_test_out_attempts_project_id", "test_out_attempts", ["project_id"])


def downgrade() -> None:
    op.drop_index("ix_test_out_attempts_project_id", table_name="test_out_attempts")
    op.drop_index("ix_test_out_attempts_job_id", table_name="test_out_attempts")
    op.drop_index("ix_test_out_attempts_user_id", table_name="test_out_attempts")
    op.drop_table("test_out_attempts")
