"""题目大模型一审字段（llm_review_status / llm_review_comment）。

Revision ID: 0019_question_llm_review
Revises: 0018_paper_assignments
Create Date: 2026-12-29

说明：
- 试卷质检「大模型一审 + 人工抽检二审」：AI 题先过大模型审核，
  ok 自动通过，needs_review 标记后由教师抽检确认；
- inspector 判断存在性，可重复执行。
"""

from collections.abc import Sequence

from alembic import op
import sqlalchemy as sa


revision: str = "0019_question_llm_review"
down_revision: str | Sequence[str] | None = "0018_paper_assignments"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    bind = op.get_bind()
    inspector = sa.inspect(bind)
    cols = {c["name"] for c in inspector.get_columns("questions")}
    if "llm_review_status" not in cols:
        op.add_column("questions", sa.Column("llm_review_status", sa.String(20), nullable=True))
    if "llm_review_comment" not in cols:
        op.add_column("questions", sa.Column("llm_review_comment", sa.Text(), nullable=True))


def downgrade() -> None:
    bind = op.get_bind()
    inspector = sa.inspect(bind)
    cols = {c["name"] for c in inspector.get_columns("questions")}
    if "llm_review_comment" in cols:
        op.drop_column("questions", "llm_review_comment")
    if "llm_review_status" in cols:
        op.drop_column("questions", "llm_review_status")