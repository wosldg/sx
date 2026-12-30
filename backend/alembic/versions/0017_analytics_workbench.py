"""教师端「学情数据分析」工作台四张在线数据表。

Revision ID: 0017_analytics_workbench
Revises: 0016_merge_heads
Create Date: 2026-12-29
"""

from collections.abc import Sequence

from alembic import op
import sqlalchemy as sa


revision: str = "0017_analytics_workbench"
down_revision: str | None = "0016_merge_heads"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def _ts():
    return sa.DateTime(timezone=True)


def upgrade() -> None:
    op.create_table(
        "analytics_raw_records",
        sa.Column("id", sa.Uuid(), primary_key=True),
        sa.Column("owner_id", sa.String(36), nullable=True, index=True),
        sa.Column("period", sa.String(64), nullable=False, default="", index=True),
        sa.Column("data_type", sa.String(20), nullable=False, default="成绩"),
        sa.Column("student_name", sa.String(100), nullable=False, default=""),
        sa.Column("class_name", sa.String(100), nullable=False, default="", index=True),
        sa.Column("point_code", sa.String(64), nullable=False, default="", index=True),
        sa.Column("knowledge_name", sa.String(200), nullable=False, default=""),
        sa.Column("theme", sa.String(100), nullable=False, default=""),
        sa.Column("score_rate", sa.Float(), nullable=True),
        sa.Column("attendance_rate", sa.Float(), nullable=True),
        sa.Column("note", sa.Text(), nullable=False, default=""),
        sa.Column("source", sa.String(20), nullable=False, default="手工"),
        sa.Column("recorded_at", sa.String(64), nullable=False, default=""),
        sa.Column("created_at", _ts(), server_default=sa.func.now(), nullable=False),
        sa.Column("updated_at", _ts(), server_default=sa.func.now(), nullable=False),
    )
    op.create_table(
        "analytics_knowledge_stats",
        sa.Column("id", sa.Uuid(), primary_key=True),
        sa.Column("owner_id", sa.String(36), nullable=True, index=True),
        sa.Column("period", sa.String(64), nullable=False, default="", index=True),
        sa.Column("point_code", sa.String(64), nullable=False, default="", index=True),
        sa.Column("knowledge_name", sa.String(200), nullable=False, default=""),
        sa.Column("theme", sa.String(100), nullable=False, default=""),
        sa.Column("mastery", sa.Float(), nullable=True),
        sa.Column("prev_mastery", sa.Float(), nullable=True),
        sa.Column("delta", sa.Float(), nullable=True),
        sa.Column("weak_level", sa.String(20), nullable=False, default="良好"),
        sa.Column("remedy_advice", sa.Text(), nullable=False, default=""),
        sa.Column("remedy_status", sa.String(20), nullable=False, default="待补讲"),
        sa.Column("source", sa.String(20), nullable=False, default="生成"),
        sa.Column("updated_label", sa.String(64), nullable=False, default=""),
        sa.Column("created_at", _ts(), server_default=sa.func.now(), nullable=False),
        sa.Column("updated_at", _ts(), server_default=sa.func.now(), nullable=False),
    )
    op.create_table(
        "analytics_workbench_reports",
        sa.Column("id", sa.Uuid(), primary_key=True),
        sa.Column("owner_id", sa.String(36), nullable=True, index=True),
        sa.Column("title", sa.String(200), nullable=False, default="学情分析报告"),
        sa.Column("period", sa.String(64), nullable=False, default="", index=True),
        sa.Column("compare_period", sa.String(64), nullable=False, default=""),
        sa.Column("class_name", sa.String(100), nullable=False, default=""),
        sa.Column("class_avg", sa.Float(), nullable=True),
        sa.Column("prev_avg", sa.Float(), nullable=True),
        sa.Column("improvement", sa.Float(), nullable=True),
        sa.Column("weak_count", sa.Integer(), nullable=False, default=0),
        sa.Column("improved_count", sa.Integer(), nullable=False, default=0),
        sa.Column("tier_summary", sa.Text(), nullable=False, default=""),
        sa.Column("body", sa.Text(), nullable=False, default=""),
        sa.Column("author", sa.String(100), nullable=False, default="数学教师"),
        sa.Column("generated_at", sa.String(64), nullable=False, default=""),
        sa.Column("source", sa.String(20), nullable=False, default="生成"),
        sa.Column("created_at", _ts(), server_default=sa.func.now(), nullable=False),
        sa.Column("updated_at", _ts(), server_default=sa.func.now(), nullable=False),
    )
    op.create_table(
        "analytics_workbench_settings",
        sa.Column("id", sa.Uuid(), primary_key=True),
        sa.Column("owner_id", sa.String(36), nullable=True, index=True),
        sa.Column("config_name", sa.String(100), nullable=False, default="个人设置"),
        sa.Column("teacher_name", sa.String(100), nullable=False, default="数学教师"),
        sa.Column("class_name", sa.String(100), nullable=False, default="高一(1)班"),
        sa.Column("current_period", sa.String(64), nullable=False, default=""),
        sa.Column("compare_period", sa.String(64), nullable=False, default=""),
        sa.Column("weak_line", sa.Float(), nullable=False, default=60),
        sa.Column("watch_line", sa.Float(), nullable=False, default=75),
        sa.Column("extend_line", sa.Float(), nullable=False, default=85),
        sa.Column("basic_line", sa.Float(), nullable=False, default=60),
        sa.Column("attendance_warn_line", sa.Float(), nullable=False, default=95),
        sa.Column("note", sa.Text(), nullable=False, default=""),
        sa.Column("demo_state", sa.String(20), nullable=False, default="演示中"),
        sa.Column("updated_label", sa.String(64), nullable=False, default=""),
        sa.Column("created_at", _ts(), server_default=sa.func.now(), nullable=False),
        sa.Column("updated_at", _ts(), server_default=sa.func.now(), nullable=False),
    )


def downgrade() -> None:
    op.drop_table("analytics_workbench_settings")
    op.drop_table("analytics_workbench_reports")
    op.drop_table("analytics_knowledge_stats")
    op.drop_table("analytics_raw_records")
