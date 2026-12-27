"""Add learning events.

Revision ID: 0012_learning_events
Revises: 0011_learning_progress_snapshots
Create Date: 2026-08-30
"""

from collections.abc import Sequence

from alembic import op
import sqlalchemy as sa
from sqlalchemy.dialects import postgresql


revision: str = "0012_learning_events"
down_revision: str | None = "0011_learning_progress_snapshots"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

json_type = sa.JSON().with_variant(postgresql.JSONB(), "postgresql")


def upgrade() -> None:
    op.create_table(
        "learning_events",
        sa.Column("user_id", sa.Uuid(), nullable=False),
        sa.Column("job_id", sa.String(length=100), nullable=False),
        sa.Column("project_id", sa.String(length=40), nullable=False),
        sa.Column("unit_id", sa.String(length=60), nullable=False),
        sa.Column("event_type", sa.String(length=40), nullable=False),
        sa.Column("source_type", sa.String(length=40), nullable=False),
        sa.Column("source_id", sa.String(length=120), nullable=True),
        sa.Column("score", sa.Integer(), nullable=True),
        sa.Column("passed", sa.Boolean(), nullable=True),
        sa.Column("evidence_snapshot", json_type, nullable=False),
        sa.Column("agent_trace", json_type, nullable=False),
        sa.Column("id", sa.Uuid(), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False),
        sa.ForeignKeyConstraint(
            ["user_id"],
            ["users.id"],
            name="fk_learning_events_user_id_users",
            ondelete="CASCADE",
        ),
        sa.PrimaryKeyConstraint("id", name="pk_learning_events"),
    )
    op.create_index("ix_learning_events_user_id", "learning_events", ["user_id"])
    op.create_index("ix_learning_events_unit_id", "learning_events", ["unit_id"])
    op.create_index(
        "ix_learning_events_user_project",
        "learning_events",
        ["user_id", "project_id"],
    )
    op.create_index(
        "ix_learning_events_user_unit",
        "learning_events",
        ["user_id", "unit_id"],
    )


def downgrade() -> None:
    op.drop_index("ix_learning_events_user_unit", table_name="learning_events")
    op.drop_index("ix_learning_events_user_project", table_name="learning_events")
    op.drop_index("ix_learning_events_unit_id", table_name="learning_events")
    op.drop_index("ix_learning_events_user_id", table_name="learning_events")
    op.drop_table("learning_events")
