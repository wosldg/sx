"""Add spaced review schedule table.

Revision ID: 0007_spaced_reviews
Revises: 0006_learning_material_feedback
Create Date: 2026-08-28
"""

from collections.abc import Sequence

from alembic import op
import sqlalchemy as sa
from sqlalchemy.dialects import postgresql

revision: str = "0007_spaced_reviews"
down_revision: str | None = "0006_learning_material_feedback"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

json_type = sa.JSON().with_variant(postgresql.JSONB(), "postgresql")


def upgrade() -> None:
    op.create_table(
        "spaced_reviews",
        sa.Column("user_id", sa.String(length=38), nullable=False, comment="用户 UUID 的字符串形式"),
        sa.Column("unit_id", sa.String(length=60), nullable=False, comment="能力单元 slug"),
        sa.Column("step_index", sa.Integer(), server_default=sa.text("0"), nullable=False, comment="当前在第几步（0=首次）"),
        sa.Column("next_review_at", sa.DateTime(timezone=True), nullable=False, comment="下次复习时间"),
        sa.Column("status", sa.String(length=20), server_default=sa.text("'active'"), nullable=False, comment="active | completed（连续两次满分则完成） | degraded（降级重置）"),
        sa.Column("review_history", json_type, server_default=sa.text("'[]'"), nullable=False),
        sa.Column("id", sa.Uuid(), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False),
        sa.PrimaryKeyConstraint("id", name="pk_spaced_reviews"),
    )
    op.create_index("ix_spaced_reviews_user_id", "spaced_reviews", ["user_id"])
    op.create_index("ix_spaced_reviews_unit_id", "spaced_reviews", ["unit_id"])


def downgrade() -> None:
    op.drop_index("ix_spaced_reviews_unit_id", table_name="spaced_reviews")
    op.drop_index("ix_spaced_reviews_user_id", table_name="spaced_reviews")
    op.drop_table("spaced_reviews")
