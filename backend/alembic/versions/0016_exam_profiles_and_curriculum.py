"""高考考情表 + 课标原文入 DB（t5）。

Revision ID: 0016_exam_curriculum
Revises: 0015_chunks_and_cleanup
Create Date: 2026-12-28

说明：
- 建 `exam_profiles`（knowledge/layer3_考点考情表.csv，XGK-2 54 个考点）；
- 建 `curriculum_documents`（knowledge/课标原文_2017版2020修订.md 按章 + 学业质量水平）；
- inspector 判断存在性，可重复执行。
"""

from collections.abc import Sequence

from alembic import op
import sqlalchemy as sa


revision: str = "0016_exam_curriculum"
down_revision: str | Sequence[str] | None = "0015_chunks_and_cleanup"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def _has_table(insp: sa.Inspector, name: str) -> bool:
    return name in insp.get_table_names()


def upgrade() -> None:
    bind = op.get_bind()
    insp = sa.inspect(bind)

    if not _has_table(insp, "exam_profiles"):
        op.create_table(
            "exam_profiles",
            sa.Column("chunk_id", sa.String(80), primary_key=True),
            sa.Column("paper_code", sa.String(20), nullable=False),
            sa.Column("point_code", sa.String(40), nullable=False),
            sa.Column("freq", sa.String(10), nullable=False),
            sa.Column("freq_stat", sa.String(200), nullable=False),
            sa.Column("appear_years", sa.String(100), nullable=False),
            sa.Column("typical_type", sa.String(100), nullable=False),
            sa.Column("typical_level", sa.String(20), nullable=False),
            sa.Column("exam_angle", sa.Text(), nullable=False),
            sa.Column("score_avg", sa.String(20), nullable=False),
            sa.Column("source", sa.JSON(), nullable=False),
            sa.Column("status", sa.String(20), nullable=False),
            sa.Column("created_at", sa.DateTime(timezone=True), nullable=False, server_default=sa.func.now()),
            sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False, server_default=sa.func.now()),
        )
        op.create_index("ix_exam_profiles_paper_code", "exam_profiles", ["paper_code"])
        op.create_index("ix_exam_profiles_point_code", "exam_profiles", ["point_code"])

    if not _has_table(insp, "curriculum_documents"):
        op.create_table(
            "curriculum_documents",
            sa.Column("chunk_id", sa.String(80), primary_key=True),
            sa.Column("doc_type", sa.String(30), nullable=False),
            sa.Column("title", sa.String(200), nullable=False),
            sa.Column("chapter", sa.String(100), nullable=True),
            sa.Column("page_start", sa.Integer(), nullable=True),
            sa.Column("page_end", sa.Integer(), nullable=True),
            sa.Column("content", sa.Text(), nullable=False),
            sa.Column("embed_text", sa.Text(), nullable=True),
            sa.Column("source", sa.JSON(), nullable=False),
            sa.Column("status", sa.String(20), nullable=False),
            sa.Column("created_at", sa.DateTime(timezone=True), nullable=False, server_default=sa.func.now()),
            sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False, server_default=sa.func.now()),
        )
        op.create_index("ix_curriculum_documents_doc_type", "curriculum_documents", ["doc_type"])
        op.create_index("ix_curriculum_documents_chapter", "curriculum_documents", ["chapter"])


def downgrade() -> None:
    bind = op.get_bind()
    insp = sa.inspect(bind)
    if _has_table(insp, "curriculum_documents"):
        op.drop_index("ix_curriculum_documents_chapter", table_name="curriculum_documents")
        op.drop_index("ix_curriculum_documents_doc_type", table_name="curriculum_documents")
        op.drop_table("curriculum_documents")
    if _has_table(insp, "exam_profiles"):
        op.drop_index("ix_exam_profiles_point_code", table_name="exam_profiles")
        op.drop_index("ix_exam_profiles_paper_code", table_name="exam_profiles")
        op.drop_table("exam_profiles")
