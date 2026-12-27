"""Add backend learning progress snapshots.

Revision ID: 0011_learning_progress_snapshots
Revises: 0010_workflow_audit
Create Date: 2026-08-30
"""

from collections.abc import Sequence

from alembic import op
import sqlalchemy as sa


revision: str = "0011_learning_progress_snapshots"
down_revision: str | None = "0010_workflow_audit"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.create_table(
        "learning_progress_snapshots",
        sa.Column("user_id", sa.String(length=100), nullable=False),
        sa.Column("project_id", sa.String(length=40), nullable=False),
        sa.Column("job_id", sa.String(length=100), nullable=False),
        sa.Column("mode", sa.String(length=20), server_default=sa.text("'practice'"), nullable=False),
        sa.Column("snapshot_data", sa.JSON(), nullable=False),
        sa.Column("id", sa.Uuid(), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False),
        sa.PrimaryKeyConstraint("id", name="pk_learning_progress_snapshots"),
        sa.UniqueConstraint(
            "user_id",
            "project_id",
            "job_id",
            "mode",
            name="uq_lps_user_project_job_mode",
        ),
    )
    op.create_index("ix_learning_progress_snapshots_user_id", "learning_progress_snapshots", ["user_id"])
    op.create_index("ix_learning_progress_snapshots_project_id", "learning_progress_snapshots", ["project_id"])
    op.create_index("ix_learning_progress_snapshots_job_id", "learning_progress_snapshots", ["job_id"])


def downgrade() -> None:
    op.drop_index("ix_learning_progress_snapshots_job_id", table_name="learning_progress_snapshots")
    op.drop_index("ix_learning_progress_snapshots_project_id", table_name="learning_progress_snapshots")
    op.drop_index("ix_learning_progress_snapshots_user_id", table_name="learning_progress_snapshots")
    op.drop_table("learning_progress_snapshots")
