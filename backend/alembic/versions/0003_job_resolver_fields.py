"""Add job resolver fields to user_profiles.

Revision ID: 0003_job_resolver_fields
Revises: 0002_capability_units
Create Date: 2026-08-18
"""

from collections.abc import Sequence

from alembic import op
import sqlalchemy as sa
from sqlalchemy.dialects import postgresql

revision: str = "0003_job_resolver_fields"
down_revision: str | None = "0002_capability_units"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

json_type = sa.JSON().with_variant(postgresql.JSONB(), "postgresql")


def upgrade() -> None:
    op.add_column("user_profiles", sa.Column("target_job_id", sa.String(60), nullable=True))
    op.add_column("user_profiles", sa.Column("target_job_confidence", sa.Float(), nullable=True))
    op.add_column("user_profiles", sa.Column("target_job_source", sa.String(20), nullable=True))
    op.add_column("user_profiles", sa.Column("target_job_candidates", json_type, nullable=True))


def downgrade() -> None:
    op.drop_column("user_profiles", "target_job_candidates")
    op.drop_column("user_profiles", "target_job_source")
    op.drop_column("user_profiles", "target_job_confidence")
    op.drop_column("user_profiles", "target_job_id")
