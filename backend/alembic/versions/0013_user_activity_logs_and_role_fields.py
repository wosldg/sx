"""Add user activity logs and user role fields.

Revision ID: 0013_user_activity_logs_and_role_fields
Revises: 0012_learning_events
Create Date: 2026-09-01
"""

from collections.abc import Sequence

from alembic import op
import sqlalchemy as sa


revision: str = "0013_activity_logs"
down_revision: str | None = "0012_learning_events"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    # Add new columns to users table
    op.add_column("users", sa.Column("role", sa.String(length=20), nullable=True, server_default="user"))
    op.add_column("users", sa.Column("disabled", sa.Boolean(), nullable=True, server_default="false"))
    op.add_column("users", sa.Column("last_login_at", sa.DateTime(), nullable=True))
    op.add_column("users", sa.Column("last_active_at", sa.DateTime(), nullable=True))

    # Create user_activity_logs table
    op.create_table(
        "user_activity_logs",
        sa.Column("id", sa.Uuid(), nullable=False),
        sa.Column("user_id", sa.Uuid(), nullable=False),
        sa.Column("event_name", sa.String(length=50), nullable=False),
        sa.Column("resource_type", sa.String(length=50), nullable=True),
        sa.Column("resource_id", sa.String(length=50), nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False),
        sa.ForeignKeyConstraint(
            ["user_id"],
            ["users.id"],
            name="fk_user_activity_logs_user_id_users",
            ondelete="CASCADE",
        ),
        sa.PrimaryKeyConstraint("id", name="pk_user_activity_logs"),
    )
    op.create_index("ix_user_activity_logs_user_id", "user_activity_logs", ["user_id"])
    op.create_index("ix_user_activity_logs_event_name", "user_activity_logs", ["event_name"])
    op.create_index("ix_user_activity_logs_created_at", "user_activity_logs", ["created_at"])


def downgrade() -> None:
    op.drop_index("ix_user_activity_logs_created_at", table_name="user_activity_logs")
    op.drop_index("ix_user_activity_logs_event_name", table_name="user_activity_logs")
    op.drop_index("ix_user_activity_logs_user_id", table_name="user_activity_logs")
    op.drop_table("user_activity_logs")
    op.drop_column("users", "last_active_at")
    op.drop_column("users", "last_login_at")
    op.drop_column("users", "disabled")
    op.drop_column("users", "role")
