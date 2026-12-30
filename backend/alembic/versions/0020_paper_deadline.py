"""试卷作答截止时间（exam_papers.deadline，可空=不限时间）。

Revision ID: 0020_paper_deadline
Revises: 0019_question_llm_review
Create Date: 2026-12-29

说明：
- 发布试卷时可限定作答截止时间，超过后学生端不可见/不可做；
- inspector 判断存在性，可重复执行。
"""

from collections.abc import Sequence

from alembic import op
import sqlalchemy as sa


revision: str = "0020_paper_deadline"
down_revision: str | Sequence[str] | None = "0019_question_llm_review"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    bind = op.get_bind()
    inspector = sa.inspect(bind)
    cols = {c["name"] for c in inspector.get_columns("exam_papers")}
    if "deadline" not in cols:
        op.add_column(
            "exam_papers",
            sa.Column("deadline", sa.DateTime(timezone=True), nullable=True),
        )


def downgrade() -> None:
    bind = op.get_bind()
    inspector = sa.inspect(bind)
    cols = {c["name"] for c in inspector.get_columns("exam_papers")}
    if "deadline" in cols:
        op.drop_column("exam_papers", "deadline")