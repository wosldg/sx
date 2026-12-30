"""合并双 head：439925fb76b9（admin_knowledge 分支）与 0015_user_operation_logs（主分支）。

Revision ID: 0016_merge_heads
Revises: 439925fb76b9, 0015_user_operation_logs
Create Date: 2026-12-28
"""

from collections.abc import Sequence

from alembic import op
import sqlalchemy as sa


revision: str = "0016_merge_heads"
down_revision: str | Sequence[str] | None = ("439925fb76b9", "0015_user_operation_logs")
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    pass


def downgrade() -> None:
    pass