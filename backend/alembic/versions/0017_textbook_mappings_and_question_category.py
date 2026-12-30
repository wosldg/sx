"""教材版本映射表 + 题目类别字段。

Revision ID: 0017_textbook_and_category
Revises: 0016_exam_curriculum
Create Date: 2026-12-28

说明：
- 建 `textbook_mappings`（knowledge/layer2_教材版本映射_*.csv，版本→册→章→节→考点）；
- `questions` 增加 `question_category`（原创/变式/压轴）与 `mother_question_id`（变式母题）；
- inspector 判断存在性，可重复执行。
"""

from collections.abc import Sequence

from alembic import op
import sqlalchemy as sa


revision: str = "0017_textbook_and_category"
down_revision: str | Sequence[str] | None = "0016_exam_curriculum"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def _has_table(insp: sa.Inspector, name: str) -> bool:
    return name in insp.get_table_names()


def _columns(insp: sa.Inspector, table: str) -> set[str]:
    if not _has_table(insp, table):
        return set()
    return {col["name"] for col in insp.get_columns(table)}


def upgrade() -> None:
    bind = op.get_bind()
    insp = sa.inspect(bind)

    if not _has_table(insp, "textbook_mappings"):
        op.create_table(
            "textbook_mappings",
            sa.Column("edition", sa.String(30), primary_key=True),
            sa.Column("point_code", sa.String(40), primary_key=True),
            sa.Column("edition_name", sa.String(40), nullable=False, server_default=""),
            sa.Column("book", sa.String(80), nullable=False),
            sa.Column("chapter", sa.String(120), nullable=False),
            sa.Column("section", sa.String(60), nullable=True),
            sa.Column("order_index", sa.Integer(), nullable=False, server_default="0"),
            sa.Column("treatment", sa.String(20), nullable=True),
            sa.Column("depth", sa.String(20), nullable=True),
            sa.Column("remark", sa.Text(), nullable=True),
            sa.Column("created_at", sa.DateTime(timezone=True), nullable=False, server_default=sa.func.now()),
            sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False, server_default=sa.func.now()),
        )
        op.create_index("ix_textbook_mappings_book", "textbook_mappings", ["book"])
        op.create_index("ix_textbook_mappings_chapter", "textbook_mappings", ["chapter"])

    q_cols = _columns(insp, "questions")
    if "question_category" not in q_cols:
        op.add_column("questions", sa.Column("question_category", sa.String(20), nullable=True))
    if "mother_question_id" not in q_cols:
        op.add_column("questions", sa.Column("mother_question_id", sa.Uuid(), nullable=True))

    q_indexes = {idx["name"] for idx in insp.get_indexes("questions")} if _has_table(insp, "questions") else set()
    if "ix_questions_question_category" not in q_indexes:
        op.create_index("ix_questions_question_category", "questions", ["question_category"])


def downgrade() -> None:
    bind = op.get_bind()
    insp = sa.inspect(bind)
    q_indexes = {idx["name"] for idx in insp.get_indexes("questions")} if _has_table(insp, "questions") else set()
    if "ix_questions_question_category" in q_indexes:
        op.drop_index("ix_questions_question_category", table_name="questions")
    q_cols = _columns(insp, "questions")
    with op.batch_alter_table("questions") as batch:
        if "mother_question_id" in q_cols:
            batch.drop_column("mother_question_id")
        if "question_category" in q_cols:
            batch.drop_column("question_category")
    if _has_table(insp, "textbook_mappings"):
        op.drop_index("ix_textbook_mappings_chapter", table_name="textbook_mappings")
        op.drop_index("ix_textbook_mappings_book", table_name="textbook_mappings")
        op.drop_table("textbook_mappings")
