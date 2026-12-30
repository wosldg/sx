"""教案环节表 + 切片质量列 + 清理拆旧模块遗留表（合并 0014 与 439925fb76b9 两个 head）。

Revision ID: 0015_chunks_and_cleanup
Revises: 0014_math_platform_tables, 439925fb76b9
Create Date: 2026-12-28

说明：
- 建 `lesson_plan_chunks`（M3 教案环节切片，79 + 108 = 187 条数据来源 newdata/chunks/lesson_plans.jsonl）；
- 补列：math_knowledge_points.level / literacy / quality_flag，questions.quality_flag，
  math_methods.quality_flag / error_type；
- 删除拆旧模块后遗留的表（capability_* / profile_* / workflow_* / git_workspaces 等 25 张）；
- 均用 inspector 判断存在性，可重复执行；dev 库（create_all 建的）先 stamp 到 0014 两个 head 再 upgrade。
"""

from collections.abc import Sequence

from alembic import op
import sqlalchemy as sa


revision: str = "0015_chunks_and_cleanup"
down_revision: tuple[str, ...] = ("0014_math_platform_tables", "439925fb76b9")
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

LEGACY_TABLES = [
    "capability_evidences",
    "capability_units",
    "container_sessions",
    "custom_job_cards",
    "evidence_unit_results",
    "git_workspaces",
    "golden_cases",
    "job_capability_requirements",
    "job_roles",
    "learning_events",
    "learning_material_feedback",
    "learning_progress_snapshots",
    "profile_conversations",
    "profile_messages",
    "project_reviews",
    "project_templates",
    "spaced_reviews",
    "sync_status",
    "test_out_attempts",
    "unit_dependencies",
    "user_capabilities",
    "user_profiles",
    "workflow_runs",
    "workflow_trace_events",
    "workspace_files",
]

# (表名, 列名, 列定义)
NEW_COLUMNS: list[tuple[str, str, sa.Column]] = [
    ("math_knowledge_points", "level", sa.Column("level", sa.String(10), nullable=True)),
    ("math_knowledge_points", "literacy", sa.Column("literacy", sa.JSON(), nullable=False, server_default=sa.text("'[]'"))),
    ("math_knowledge_points", "quality_flag", sa.Column("quality_flag", sa.String(20), nullable=False, server_default="ok")),
    ("questions", "quality_flag", sa.Column("quality_flag", sa.String(20), nullable=False, server_default="ok")),
    ("math_methods", "quality_flag", sa.Column("quality_flag", sa.String(20), nullable=False, server_default="ok")),
    ("math_methods", "error_type", sa.Column("error_type", sa.String(20), nullable=True)),
]


def _has_table(insp: sa.Inspector, name: str) -> bool:
    return name in insp.get_table_names()


def upgrade() -> None:
    bind = op.get_bind()
    insp = sa.inspect(bind)

    # 1) lesson_plan_chunks
    if not _has_table(insp, "lesson_plan_chunks"):
        op.create_table(
            "lesson_plan_chunks",
            sa.Column("chunk_id", sa.String(80), primary_key=True),
            sa.Column("plan_id", sa.String(40), nullable=False),
            sa.Column("plan_title", sa.String(200), nullable=False),
            sa.Column("lesson_type", sa.String(40), nullable=False),
            sa.Column("section_name", sa.String(200), nullable=False),
            sa.Column("section_index", sa.Integer(), nullable=False),
            sa.Column("point_codes", sa.JSON(), nullable=False),
            sa.Column("content", sa.Text(), nullable=False),
            sa.Column("embed_text", sa.Text(), nullable=True),
            sa.Column("quality_flag", sa.String(20), nullable=False),
            sa.Column("source", sa.JSON(), nullable=False),
            sa.Column("status", sa.String(20), nullable=False),
            sa.Column("created_at", sa.DateTime(timezone=True), nullable=False, server_default=sa.func.now()),
            sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False, server_default=sa.func.now()),
        )
        op.create_index("ix_lesson_plan_chunks_plan_id", "lesson_plan_chunks", ["plan_id"])
        op.create_index("ix_lesson_plan_chunks_lesson_type", "lesson_plan_chunks", ["lesson_type"])

    # 2) 切片质量/层级列
    for table, col, column in NEW_COLUMNS:
        if not _has_table(insp, table):
            continue
        existing = {c["name"] for c in insp.get_columns(table)}
        if col not in existing:
            op.add_column(table, column)

    # 3) 清理拆旧模块遗留表
    for table in LEGACY_TABLES:
        if _has_table(insp, table):
            op.drop_table(table)


def downgrade() -> None:
    # 遗留表与历史数据不可逆恢复；仅回退新增结构
    bind = op.get_bind()
    insp = sa.inspect(bind)
    for table, col, _ in NEW_COLUMNS:
        if _has_table(insp, table):
            existing = {c["name"] for c in insp.get_columns(table)}
            if col in existing:
                with op.batch_alter_table(table) as batch:
                    batch.drop_column(col)
    if _has_table(insp, "lesson_plan_chunks"):
        op.drop_index("ix_lesson_plan_chunks_lesson_type", table_name="lesson_plan_chunks")
        op.drop_index("ix_lesson_plan_chunks_plan_id", table_name="lesson_plan_chunks")
        op.drop_table("lesson_plan_chunks")
