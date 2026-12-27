"""Add durable multi-agent workflow audit tables.

Revision ID: 0010_workflow_audit
Revises: 0009_expand_capability_code_len
Create Date: 2026-08-28
"""

from collections.abc import Sequence

from alembic import op
import sqlalchemy as sa


revision: str = "0010_workflow_audit"
down_revision: str | None = "0009_expand_capability_code_len"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.create_table(
        "workflow_runs",
        sa.Column("workflow_id", sa.String(length=100), nullable=False),
        sa.Column("quiz_id", sa.String(length=100), nullable=False),
        sa.Column("project_id", sa.String(length=100), nullable=False),
        sa.Column("user_id", sa.String(length=100), nullable=False),
        sa.Column("job_id", sa.String(length=100), nullable=True),
        sa.Column("mode", sa.String(length=20), nullable=False),
        sa.Column("status", sa.String(length=30), nullable=False),
        sa.Column("final_decision", sa.String(length=30), nullable=True),
        sa.Column("state_snapshot", sa.JSON(), nullable=False),
        sa.Column("error_summary", sa.Text(), nullable=True),
        sa.Column("id", sa.Uuid(), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False),
        sa.PrimaryKeyConstraint("id", name="pk_workflow_runs"),
        sa.UniqueConstraint("workflow_id", name="uq_workflow_runs_workflow_id"),
    )
    op.create_index("ix_workflow_runs_quiz_id", "workflow_runs", ["quiz_id"])
    op.create_index("ix_workflow_runs_project_id", "workflow_runs", ["project_id"])
    op.create_index("ix_workflow_runs_user_id", "workflow_runs", ["user_id"])

    op.create_table(
        "workflow_trace_events",
        sa.Column("workflow_run_id", sa.Uuid(), nullable=False),
        sa.Column("workflow_id", sa.String(length=100), nullable=False),
        sa.Column("event_id", sa.String(length=100), nullable=False),
        sa.Column("sequence", sa.Integer(), nullable=False),
        sa.Column("node_name", sa.String(length=100), nullable=False),
        sa.Column("agent_role", sa.String(length=100), nullable=False),
        sa.Column("status", sa.String(length=20), nullable=False),
        sa.Column("input_summary", sa.Text(), nullable=False),
        sa.Column("output_summary", sa.Text(), nullable=False),
        sa.Column("decision", sa.String(length=50), nullable=True),
        sa.Column("started_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("ended_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("latency_ms", sa.Integer(), nullable=True),
        sa.Column("model_name", sa.String(length=100), nullable=True),
        sa.Column("token_usage", sa.JSON(), nullable=False),
        sa.Column("issue_ids", sa.JSON(), nullable=False),
        sa.Column("id", sa.Uuid(), nullable=False),
        sa.PrimaryKeyConstraint("id", name="pk_workflow_trace_events"),
        sa.ForeignKeyConstraint(
            ["workflow_run_id"],
            ["workflow_runs.id"],
            name="fk_workflow_trace_events_workflow_run_id_workflow_runs",
            ondelete="CASCADE",
        ),
        sa.UniqueConstraint("event_id", name="uq_workflow_trace_events_event_id"),
    )
    op.create_index("ix_workflow_trace_events_workflow_id", "workflow_trace_events", ["workflow_id"])
    op.create_index(
        "ix_workflow_trace_events_run_sequence",
        "workflow_trace_events",
        ["workflow_run_id", "sequence"],
    )


def downgrade() -> None:
    op.drop_index("ix_workflow_trace_events_run_sequence", table_name="workflow_trace_events")
    op.drop_index("ix_workflow_trace_events_workflow_id", table_name="workflow_trace_events")
    op.drop_table("workflow_trace_events")
    op.drop_index("ix_workflow_runs_user_id", table_name="workflow_runs")
    op.drop_index("ix_workflow_runs_project_id", table_name="workflow_runs")
    op.drop_index("ix_workflow_runs_quiz_id", table_name="workflow_runs")
    op.drop_table("workflow_runs")
