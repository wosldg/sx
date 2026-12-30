"""按作业配置抽样审核比例（paper_assignments.sampling_ratio，可空=用全局默认）。

Revision ID: 0022_assignment_sampling_ratio
Revises: 0021_paper_submissions
Create Date: 2026-12-29

说明：
- 发布试卷到班级时可指定该班级作业的抽样比例（0~1）；为空则使用环境变量 GRADING_SAMPLE_RATE（默认 0.2）；
- inspector 判断存在性，可重复执行。
"""

from collections.abc import Sequence

from alembic import op
import sqlalchemy as sa


revision: str = "0022_assignment_sampling_ratio"
down_revision: str | Sequence[str] | None = "0021_paper_submissions"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    bind = op.get_bind()
    insp = sa.inspect(bind)
    cols = {c["name"] for c in insp.get_columns("paper_assignments")}
    if "sampling_ratio" not in cols:
        op.add_column(
            "paper_assignments",
            sa.Column("sampling_ratio", sa.Float(), nullable=True),
        )


def downgrade() -> None:
    bind = op.get_bind()
    insp = sa.inspect(bind)
    cols = {c["name"] for c in insp.get_columns("paper_assignments")}
    if "sampling_ratio" in cols:
        op.drop_column("paper_assignments", "sampling_ratio")