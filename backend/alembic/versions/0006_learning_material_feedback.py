"""Add learning material feedback.

Revision ID: 0006_learning_material_feedback
Revises: 0005_custom_job_cards
Create Date: 2026-08-27
"""

from collections.abc import Sequence

from alembic import op
import sqlalchemy as sa

revision: str = "0006_learning_material_feedback"
down_revision: str | None = "0005_custom_job_cards"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.create_table(
        "learning_material_feedback",
        sa.Column("id", sa.Integer(), autoincrement=True, nullable=False),
        sa.Column("user_id", sa.String(length=36), nullable=False),
        sa.Column("project_id", sa.String(length=20), nullable=False),
        sa.Column("job_id", sa.String(length=80), nullable=False),
        sa.Column("resource_id", sa.String(length=120), nullable=False),
        sa.Column("resource_title", sa.String(length=240), nullable=False),
        sa.Column("resource_type", sa.String(length=40), nullable=False),
        sa.Column("reason", sa.String(length=40), nullable=False),
        sa.Column("comment", sa.Text(), nullable=False),
        sa.Column("status", sa.String(length=20), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.text("CURRENT_TIMESTAMP"), nullable=False),
        sa.PrimaryKeyConstraint("id", name="pk_learning_material_feedback"),
    )
    op.create_index(
        "ix_lmf_user_project_job",
        "learning_material_feedback",
        ["user_id", "project_id", "job_id"],
    )
    op.create_index("ix_lmf_resource", "learning_material_feedback", ["resource_id"])
    op.create_index("ix_lmf_reason", "learning_material_feedback", ["reason"])


def downgrade() -> None:
    op.drop_index("ix_lmf_reason", table_name="learning_material_feedback")
    op.drop_index("ix_lmf_resource", table_name="learning_material_feedback")
    op.drop_index("ix_lmf_user_project_job", table_name="learning_material_feedback")
    op.drop_table("learning_material_feedback")
