"""Expand capability unit code length.

Revision ID: 0009_expand_capability_code_len
Revises: 0008_test_out_attempts
Create Date: 2026-08-28
"""

from collections.abc import Sequence

from alembic import op
import sqlalchemy as sa

revision: str = "0009_expand_capability_code_len"
down_revision: str | None = "0008_test_out_attempts"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    with op.batch_alter_table("capability_units") as batch_op:
        batch_op.alter_column(
            "code",
            existing_type=sa.String(length=20),
            type_=sa.String(length=60),
            existing_nullable=False,
        )


def downgrade() -> None:
    with op.batch_alter_table("capability_units") as batch_op:
        batch_op.alter_column(
            "code",
            existing_type=sa.String(length=60),
            type_=sa.String(length=20),
            existing_nullable=False,
        )
