"""Add capability unit system tables.

Revision ID: 0002_capability_units
Revises: 0001_initial_schema
Create Date: 2026-07-31
"""

from collections.abc import Sequence

from alembic import op
import sqlalchemy as sa
from sqlalchemy.dialects import postgresql

revision: str = "0002_capability_units"
down_revision: str | None = "0001_initial_schema"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

json_type = sa.JSON().with_variant(postgresql.JSONB(), "postgresql")


def upgrade() -> None:
    # ─── capability_units ───
    op.create_table(
        "capability_units",
        sa.Column("id", sa.String(60), nullable=False),
        sa.Column("code", sa.String(20), nullable=False),
        sa.Column("name", sa.String(200), nullable=False),
        sa.Column("course_id", sa.String(40), nullable=False),
        sa.Column("course_name", sa.String(100), nullable=True),
        sa.Column("domain", sa.String(100), nullable=True),
        sa.Column("description", sa.Text(), nullable=True),
        sa.Column("difficulty", sa.String(20), nullable=True),
        sa.Column("typical_hours", sa.Float(), nullable=True),
        sa.Column("level_specs", json_type, nullable=False, server_default=sa.text("'{}'")),
        sa.Column("aliases", json_type, nullable=False, server_default=sa.text("'[]'")),
        sa.Column("tools", json_type, nullable=False, server_default=sa.text("'[]'")),
        sa.Column("assessment_types", json_type, nullable=False, server_default=sa.text("'[]'")),
        sa.Column("learning_objectives", json_type, nullable=False, server_default=sa.text("'[]'")),
        sa.Column("key_concepts", json_type, nullable=False, server_default=sa.text("'[]'")),
        sa.Column("common_misconceptions", json_type, nullable=False, server_default=sa.text("'[]'")),
        sa.Column("is_active", sa.Boolean(), nullable=False, server_default=sa.text("true")),
        sa.Column("version", sa.Integer(), nullable=False, server_default=sa.text("1")),
        sa.Column(
            "created_at",
            sa.DateTime(timezone=True),
            server_default=sa.text("CURRENT_TIMESTAMP"),
            nullable=False,
        ),
        sa.Column(
            "updated_at",
            sa.DateTime(timezone=True),
            server_default=sa.text("CURRENT_TIMESTAMP"),
            nullable=False,
        ),
        sa.PrimaryKeyConstraint("id", name="pk_capability_units"),
    )
    op.create_index("ix_cu_course", "capability_units", ["course_id"])
    op.create_index("ix_cu_domain", "capability_units", ["domain"])

    # ─── job_roles ───
    op.create_table(
        "job_roles",
        sa.Column("id", sa.String(40), nullable=False),
        sa.Column("name", sa.String(100), nullable=False),
        sa.Column("icon", sa.String(10), nullable=True),
        sa.Column("description", sa.Text(), nullable=True),
        sa.Column("difficulty", sa.String(20), nullable=True),
        sa.Column("recommended_cycle", sa.String(40), nullable=True),
        sa.Column("education_requirement", sa.Text(), nullable=True),
        sa.Column("responsibilities", json_type, nullable=False, server_default=sa.text("'[]'")),
        sa.Column("is_active", sa.Boolean(), nullable=False, server_default=sa.text("true")),
        sa.Column("sort_order", sa.Integer(), nullable=False, server_default=sa.text("0")),
        sa.Column(
            "created_at",
            sa.DateTime(timezone=True),
            server_default=sa.text("CURRENT_TIMESTAMP"),
            nullable=False,
        ),
        sa.Column(
            "updated_at",
            sa.DateTime(timezone=True),
            server_default=sa.text("CURRENT_TIMESTAMP"),
            nullable=False,
        ),
        sa.PrimaryKeyConstraint("id", name="pk_job_roles"),
    )

    # ─── job_capability_requirements ───
    op.create_table(
        "job_capability_requirements",
        sa.Column("id", sa.Integer(), autoincrement=True, nullable=False),
        sa.Column("job_id", sa.String(40), nullable=False),
        sa.Column("unit_id", sa.String(60), nullable=False),
        sa.Column("required_level", sa.Integer(), nullable=False),
        sa.Column("importance", sa.String(20), nullable=False),
        sa.Column("weight", sa.Float(), nullable=False, server_default=sa.text("1.0")),
        sa.Column("rationale", sa.Text(), nullable=True),
        sa.ForeignKeyConstraint(
            ["job_id"], ["job_roles.id"],
            name="fk_jcr_job_id", ondelete="CASCADE",
        ),
        sa.ForeignKeyConstraint(
            ["unit_id"], ["capability_units.id"],
            name="fk_jcr_unit_id", ondelete="CASCADE",
        ),
        sa.PrimaryKeyConstraint("id", name="pk_job_capability_requirements"),
        sa.UniqueConstraint("job_id", "unit_id", name="uq_jcr_job_unit"),
    )
    op.create_index("ix_jcr_job", "job_capability_requirements", ["job_id"])
    op.create_index("ix_jcr_unit", "job_capability_requirements", ["unit_id"])

    # ─── unit_dependencies ───
    op.create_table(
        "unit_dependencies",
        sa.Column("id", sa.Integer(), autoincrement=True, nullable=False),
        sa.Column("from_unit_id", sa.String(60), nullable=False),
        sa.Column("to_unit_id", sa.String(60), nullable=False),
        sa.Column(
            "dep_type", sa.String(20), nullable=False, server_default=sa.text("'hard'")
        ),
        sa.Column("require_level", sa.Integer(), nullable=False, server_default=sa.text("1")),
        sa.Column("rationale", sa.Text(), nullable=True),
        sa.ForeignKeyConstraint(
            ["from_unit_id"], ["capability_units.id"],
            name="fk_ud_from", ondelete="CASCADE",
        ),
        sa.ForeignKeyConstraint(
            ["to_unit_id"], ["capability_units.id"],
            name="fk_ud_to", ondelete="CASCADE",
        ),
        sa.PrimaryKeyConstraint("id", name="pk_unit_dependencies"),
        sa.UniqueConstraint("from_unit_id", "to_unit_id", name="uq_ud_from_to"),
    )
    op.create_index("ix_ud_from", "unit_dependencies", ["from_unit_id"])
    op.create_index("ix_ud_to", "unit_dependencies", ["to_unit_id"])

    # ─── user_capabilities ───
    op.create_table(
        "user_capabilities",
        sa.Column("id", sa.Uuid(), nullable=False),
        sa.Column("user_id", sa.Uuid(), nullable=False),
        sa.Column("unit_id", sa.String(60), nullable=False),
        sa.Column("inferred_level", sa.Integer(), nullable=False, server_default=sa.text("0")),
        sa.Column("inferred_confidence", sa.Float(), nullable=False, server_default=sa.text("0.0")),
        sa.Column("inferred_source", sa.String(40), nullable=True),
        sa.Column("inferred_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("verified_level", sa.Integer(), nullable=True),
        sa.Column("verified_confidence", sa.Float(), nullable=False, server_default=sa.text("0.0")),
        sa.Column("verified_by", sa.String(40), nullable=True),
        sa.Column("last_verified_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("level_history", json_type, nullable=False, server_default=sa.text("'[]'")),
        sa.Column("last_practiced_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("decay_factor", sa.Float(), nullable=False, server_default=sa.text("0.0")),
        sa.Column(
            "created_at",
            sa.DateTime(timezone=True),
            server_default=sa.text("CURRENT_TIMESTAMP"),
            nullable=False,
        ),
        sa.Column(
            "updated_at",
            sa.DateTime(timezone=True),
            server_default=sa.text("CURRENT_TIMESTAMP"),
            nullable=False,
        ),
        sa.ForeignKeyConstraint(
            ["user_id"], ["users.id"],
            name="fk_uc_user_id", ondelete="CASCADE",
        ),
        sa.ForeignKeyConstraint(
            ["unit_id"], ["capability_units.id"],
            name="fk_uc_unit_id", ondelete="CASCADE",
        ),
        sa.PrimaryKeyConstraint("id", name="pk_user_capabilities"),
        sa.UniqueConstraint("user_id", "unit_id", name="uq_uc_user_unit"),
    )
    op.create_index("ix_uc_user", "user_capabilities", ["user_id"])
    op.create_index("ix_uc_unit", "user_capabilities", ["unit_id"])

    # ─── capability_evidences ───
    op.create_table(
        "capability_evidences",
        sa.Column("id", sa.Uuid(), nullable=False),
        sa.Column("user_id", sa.Uuid(), nullable=False),
        sa.Column("type", sa.String(30), nullable=False),
        sa.Column("title", sa.String(200), nullable=False),
        sa.Column("content", json_type, nullable=False, server_default=sa.text("'{}'")),
        sa.Column("overall_score", sa.Integer(), nullable=True),
        sa.Column("reviewed", sa.Boolean(), nullable=False, server_default=sa.text("false")),
        sa.Column("reviewer_id", sa.Uuid(), nullable=True),
        sa.Column("review_comment", sa.Text(), nullable=True),
        sa.Column("reviewed_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column(
            "created_at",
            sa.DateTime(timezone=True),
            server_default=sa.text("CURRENT_TIMESTAMP"),
            nullable=False,
        ),
        sa.Column(
            "updated_at",
            sa.DateTime(timezone=True),
            server_default=sa.text("CURRENT_TIMESTAMP"),
            nullable=False,
        ),
        sa.ForeignKeyConstraint(
            ["user_id"], ["users.id"],
            name="fk_ce_user_id", ondelete="CASCADE",
        ),
        sa.ForeignKeyConstraint(
            ["reviewer_id"], ["users.id"],
            name="fk_ce_reviewer_id", ondelete="SET NULL",
        ),
        sa.PrimaryKeyConstraint("id", name="pk_capability_evidences"),
    )
    op.create_index("ix_ce_user", "capability_evidences", ["user_id"])
    op.create_index("ix_ce_type", "capability_evidences", ["type"])

    # ─── evidence_unit_results ───
    op.create_table(
        "evidence_unit_results",
        sa.Column("id", sa.Integer(), autoincrement=True, nullable=False),
        sa.Column("evidence_id", sa.Uuid(), nullable=False),
        sa.Column("unit_id", sa.String(60), nullable=False),
        sa.Column("claimed_level", sa.Integer(), nullable=False),
        sa.Column("actual_level", sa.Integer(), nullable=False),
        sa.Column("score", sa.Integer(), nullable=True),
        sa.Column("comment", sa.Text(), nullable=True),
        sa.ForeignKeyConstraint(
            ["evidence_id"], ["capability_evidences.id"],
            name="fk_eur_evidence_id", ondelete="CASCADE",
        ),
        sa.ForeignKeyConstraint(
            ["unit_id"], ["capability_units.id"],
            name="fk_eur_unit_id", ondelete="CASCADE",
        ),
        sa.PrimaryKeyConstraint("id", name="pk_evidence_unit_results"),
        sa.UniqueConstraint("evidence_id", "unit_id", name="uq_eur_evidence_unit"),
    )
    op.create_index("ix_eur_evidence", "evidence_unit_results", ["evidence_id"])
    op.create_index("ix_eur_unit", "evidence_unit_results", ["unit_id"])

    # ─── sync_status ───
    op.create_table(
        "sync_status",
        sa.Column("id", sa.Integer(), autoincrement=True, nullable=False),
        sa.Column("entity_type", sa.String(40), nullable=False),
        sa.Column("entity_id", sa.String(100), nullable=False),
        sa.Column("pg_updated_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("milvus_synced_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("vector_hash", sa.String(64), nullable=True),
        sa.PrimaryKeyConstraint("id", name="pk_sync_status"),
        sa.UniqueConstraint("entity_type", "entity_id", name="uq_ss_type_id"),
    )


def downgrade() -> None:
    op.drop_table("sync_status")
    op.drop_index("ix_eur_unit", table_name="evidence_unit_results")
    op.drop_index("ix_eur_evidence", table_name="evidence_unit_results")
    op.drop_table("evidence_unit_results")
    op.drop_index("ix_ce_type", table_name="capability_evidences")
    op.drop_index("ix_ce_user", table_name="capability_evidences")
    op.drop_table("capability_evidences")
    op.drop_index("ix_uc_unit", table_name="user_capabilities")
    op.drop_index("ix_uc_user", table_name="user_capabilities")
    op.drop_table("user_capabilities")
    op.drop_index("ix_ud_to", table_name="unit_dependencies")
    op.drop_index("ix_ud_from", table_name="unit_dependencies")
    op.drop_table("unit_dependencies")
    op.drop_index("ix_jcr_unit", table_name="job_capability_requirements")
    op.drop_index("ix_jcr_job", table_name="job_capability_requirements")
    op.drop_table("job_capability_requirements")
    op.drop_table("job_roles")
    op.drop_index("ix_cu_domain", table_name="capability_units")
    op.drop_index("ix_cu_course", table_name="capability_units")
    op.drop_table("capability_units")
