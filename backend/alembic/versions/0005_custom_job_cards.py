"""Add custom job cards.

Revision ID: 0005_custom_job_cards
Revises: 0004_project_workspace
Create Date: 2026-08-27
"""

from collections.abc import Sequence

from alembic import op
import sqlalchemy as sa
from sqlalchemy.dialects import postgresql

revision: str = "0005_custom_job_cards"
down_revision: str | None = "0004_project_workspace"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

json_type = sa.JSON().with_variant(postgresql.JSONB(), "postgresql")


def upgrade() -> None:
    op.create_table(
        "custom_job_cards",
        sa.Column("owner_user_id", sa.Uuid(), nullable=False),
        sa.Column("job_id", sa.String(length=60), nullable=False),
        sa.Column("job_name", sa.String(length=160), nullable=False),
        sa.Column("summary", sa.Text(), nullable=False),
        sa.Column("icon", sa.String(length=10), nullable=False),
        sa.Column("difficulty", sa.String(length=20), nullable=False),
        sa.Column("recommended_cycle", sa.String(length=40), nullable=False),
        sa.Column("match_degree", sa.Integer(), nullable=False),
        sa.Column("recommend_reason", sa.Text(), nullable=False),
        sa.Column("source_jd_text", sa.Text(), nullable=False),
        sa.Column("source_role_raw", sa.String(length=200), nullable=False),
        sa.Column("source_job_id", sa.String(length=60), nullable=False),
        sa.Column("source_job_name", sa.String(length=160), nullable=False),
        sa.Column("source_signature", sa.String(length=64), nullable=False),
        sa.Column("graph_data", json_type, nullable=False),
        sa.Column("is_deleted", sa.Boolean(), server_default=sa.text("false"), nullable=False),
        sa.Column("deleted_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("id", sa.Uuid(), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False),
        sa.ForeignKeyConstraint(["owner_user_id"], ["users.id"], ondelete="CASCADE"),
        sa.PrimaryKeyConstraint("id", name="pk_custom_job_cards"),
        sa.UniqueConstraint("owner_user_id", "source_signature", name="uq_custom_job_owner_signature"),
        sa.UniqueConstraint("job_id", name="uq_custom_job_cards_job_id"),
    )
    op.create_index("ix_custom_job_cards_owner_user_id", "custom_job_cards", ["owner_user_id"])
    op.create_index("ix_custom_job_cards_job_id", "custom_job_cards", ["job_id"])


def downgrade() -> None:
    op.drop_index("ix_custom_job_cards_job_id", table_name="custom_job_cards")
    op.drop_index("ix_custom_job_cards_owner_user_id", table_name="custom_job_cards")
    op.drop_table("custom_job_cards")
