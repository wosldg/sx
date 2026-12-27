"""Add project workspace tables.

Revision ID: 0004_project_workspace
Revises: 0003_job_resolver_fields
Create Date: 2026-08-19
"""

from collections.abc import Sequence

from alembic import op
import sqlalchemy as sa
from sqlalchemy.dialects import postgresql

revision: str = "0004_project_workspace"
down_revision: str | None = "0003_job_resolver_fields"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

json_type = sa.JSON().with_variant(postgresql.JSONB(), "postgresql")


def upgrade() -> None:
    # project_templates
    op.create_table(
        "project_templates",
        sa.Column("id", sa.Integer(), autoincrement=True, nullable=False),
        sa.Column("project_id", sa.String(10), nullable=False),
        sa.Column("title", sa.String(120), nullable=False),
        sa.Column("description", sa.Text(), nullable=False),
        sa.Column("artifact", sa.Text(), nullable=False),
        sa.Column("file_tree", json_type, nullable=False),
        sa.Column("run_command", sa.String(256), nullable=False),
        sa.Column("test_command", sa.String(256), nullable=False),
        sa.Column("deliverables", json_type, nullable=False),
        sa.Column("git_policy", sa.String(20), nullable=False),
        sa.Column("target_capabilities", json_type, nullable=False),
        sa.Column("milestones", json_type, nullable=False),
        sa.Column("difficulty", sa.Integer(), nullable=False),
        sa.Column("estimated_hours", sa.Integer(), nullable=False),
        sa.Column("active", sa.Boolean(), server_default=sa.text("true"), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.text("CURRENT_TIMESTAMP"), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), server_default=sa.text("CURRENT_TIMESTAMP"), nullable=False),
        sa.PrimaryKeyConstraint("id"),
        sa.UniqueConstraint("project_id"),
    )
    op.create_index("ix_pt_project_id", "project_templates", ["project_id"], unique=True)

    # workspace_files
    op.create_table(
        "workspace_files",
        sa.Column("id", sa.Integer(), autoincrement=True, nullable=False),
        sa.Column("project_id", sa.String(10), nullable=False),
        sa.Column("user_id", sa.String(36), nullable=False),
        sa.Column("path", sa.String(256), nullable=False),
        sa.Column("content", sa.Text(), nullable=False),
        sa.Column("version", sa.Integer(), nullable=False),
        sa.Column("ai_generated", sa.Boolean(), nullable=False),
        sa.Column("generation_reason", sa.Text(), nullable=False),
        sa.Column("evidence_ids", json_type, nullable=False),
        sa.Column("audited_status", sa.String(20), nullable=False),
        sa.Column("audit_comment", sa.Text(), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.text("CURRENT_TIMESTAMP"), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), server_default=sa.text("CURRENT_TIMESTAMP"), nullable=False),
        sa.PrimaryKeyConstraint("id"),
    )
    op.create_index("ix_wf_project_user", "workspace_files", ["project_id", "user_id"])
    op.create_index("ix_wf_path", "workspace_files", ["project_id", "user_id", "path"], unique=True)

    # container_sessions
    op.create_table(
        "container_sessions",
        sa.Column("id", sa.Integer(), autoincrement=True, nullable=False),
        sa.Column("project_id", sa.String(10), nullable=False),
        sa.Column("user_id", sa.String(36), nullable=False),
        sa.Column("container_id", sa.String(64), nullable=False),
        sa.Column("image_name", sa.String(128), nullable=False),
        sa.Column("status", sa.String(20), nullable=False),
        sa.Column("run_command", sa.String(512), nullable=False),
        sa.Column("exit_code", sa.Integer(), nullable=True),
        sa.Column("stdout", sa.Text(), nullable=False),
        sa.Column("stderr", sa.Text(), nullable=False),
        sa.Column("started_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("finished_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.text("CURRENT_TIMESTAMP"), nullable=False),
        sa.PrimaryKeyConstraint("id"),
    )
    op.create_index("ix_cs_project_user", "container_sessions", ["project_id", "user_id"])

    # git_workspaces
    op.create_table(
        "git_workspaces",
        sa.Column("id", sa.Integer(), autoincrement=True, nullable=False),
        sa.Column("project_id", sa.String(10), nullable=False),
        sa.Column("user_id", sa.String(36), nullable=False),
        sa.Column("local_path", sa.String(512), nullable=False),
        sa.Column("local_branch", sa.String(64), nullable=False),
        sa.Column("remote_provider", sa.String(20), nullable=False),
        sa.Column("remote_url", sa.String(512), nullable=False),
        sa.Column("last_commit_sha", sa.String(40), nullable=False),
        sa.Column("last_commit_message", sa.Text(), nullable=False),
        sa.Column("commit_count", sa.Integer(), nullable=False),
        sa.Column("pushed", sa.Boolean(), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.text("CURRENT_TIMESTAMP"), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), server_default=sa.text("CURRENT_TIMESTAMP"), nullable=False),
        sa.PrimaryKeyConstraint("id"),
    )
    op.create_index("ix_gw_project_user", "git_workspaces", ["project_id", "user_id"], unique=True)

    # project_reviews
    op.create_table(
        "project_reviews",
        sa.Column("id", sa.Integer(), autoincrement=True, nullable=False),
        sa.Column("project_id", sa.String(10), nullable=False),
        sa.Column("user_id", sa.String(36), nullable=False),
        sa.Column("verdict", sa.String(20), nullable=False),
        sa.Column("risk_level", sa.String(10), nullable=False),
        sa.Column("score", sa.Float(), nullable=False),
        sa.Column("evidence_ids", json_type, nullable=False),
        sa.Column("check_results", json_type, nullable=False),
        sa.Column("comments", sa.Text(), nullable=False),
        sa.Column("next_step", sa.Text(), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.text("CURRENT_TIMESTAMP"), nullable=False),
        sa.PrimaryKeyConstraint("id"),
    )
    op.create_index("ix_pr_project_user", "project_reviews", ["project_id", "user_id"])


def downgrade() -> None:
    op.drop_index("ix_pr_project_user", table_name="project_reviews")
    op.drop_table("project_reviews")
    op.drop_index("ix_gw_project_user", table_name="git_workspaces")
    op.drop_table("git_workspaces")
    op.drop_index("ix_cs_project_user", table_name="container_sessions")
    op.drop_table("container_sessions")
    op.drop_index("ix_wf_path", table_name="workspace_files")
    op.drop_index("ix_wf_project_user", table_name="workspace_files")
    op.drop_table("workspace_files")
    op.drop_index("ix_pt_project_id", table_name="project_templates")
    op.drop_table("project_templates")