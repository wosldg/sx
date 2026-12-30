"""试卷发放记录表（试卷 → 班级）。

Revision ID: 0018_paper_assignments
Revises: 0017_textbook_and_category
Create Date: 2026-12-28

说明：
- 教师发布试卷时指定接收班级，学生端按班级接收已发布试卷；
- inspector 判断存在性，可重复执行。
"""

from collections.abc import Sequence

from alembic import op
import sqlalchemy as sa


revision: str = "0018_paper_assignments"
down_revision: str | Sequence[str] | None = "0017_textbook_and_category"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    insp = sa.inspect(op.get_bind())
    if "paper_assignments" in insp.get_table_names():
        return
    op.create_table(
        "paper_assignments",
        sa.Column("id", sa.Uuid(), primary_key=True),
        sa.Column(
            "paper_id",
            sa.Uuid(),
            sa.ForeignKey("exam_papers.id", ondelete="CASCADE"),
            nullable=False,
        ),
        sa.Column(
            "class_id",
            sa.Uuid(),
            sa.ForeignKey("school_classes.id", ondelete="CASCADE"),
            nullable=False,
        ),
        sa.Column(
            "assigned_by",
            sa.Uuid(),
            sa.ForeignKey("users.id", ondelete="SET NULL"),
            nullable=True,
        ),
        sa.Column(
            "created_at",
            sa.DateTime(timezone=True),
            nullable=False,
            server_default=sa.func.now(),
        ),
        sa.Column(
            "updated_at",
            sa.DateTime(timezone=True),
            nullable=False,
            server_default=sa.func.now(),
        ),
        sa.UniqueConstraint(
            "paper_id", "class_id", name="uq_paper_assignments_paper_class"
        ),
    )
    op.create_index("ix_paper_assignments_paper_id", "paper_assignments", ["paper_id"])
    op.create_index("ix_paper_assignments_class_id", "paper_assignments", ["class_id"])


def downgrade() -> None:
    insp = sa.inspect(op.get_bind())
    if "paper_assignments" not in insp.get_table_names():
        return
    op.drop_index("ix_paper_assignments_class_id", table_name="paper_assignments")
    op.drop_index("ix_paper_assignments_paper_id", table_name="paper_assignments")
    op.drop_table("paper_assignments")
