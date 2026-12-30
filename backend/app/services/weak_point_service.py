"""薄弱考点定位服务（FR-12）。

基于班级批改诊断（HandwrittenSubmission.diagnosis）与错题本（ErrorNotebook）
数据，按考点聚合错误次数并计算错误率，定位班级薄弱考点。
统计为全量聚合（不做任意截断），排序含确定性平局处理，同一份数据结果一致。
访问控制：仅管理员与本班班主任可查（班级数据隔离）。
"""

from __future__ import annotations

from collections import Counter
from typing import Any
from uuid import UUID

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.errors import ForbiddenError, NotFoundError
from app.models import (
    ClassMember,
    ErrorNotebook,
    HandwrittenSubmission,
    MathKnowledgePoint,
    SchoolClass,
    User,
)


async def get_weak_points(
    session: AsyncSession, class_id: UUID, user: User, top_n: int = 10
) -> dict[str, Any]:
    school_class = await session.get(SchoolClass, class_id)
    if school_class is None:
        raise NotFoundError("class_not_found", "班级不存在")
    # 仅管理员与本班班主任可查（班级数据隔离），其他角色一律 403
    if user.role != "admin":
        if user.role != "teacher" or school_class.teacher_id != user.id:
            raise ForbiddenError("no_class_access", "仅本班班主任或管理员可查询薄弱考点")

    # 全量读取（不做任意截断），保证同一份数据每次统计结果一致
    submissions = list(
        (
            await session.scalars(
                select(HandwrittenSubmission)
                .where(HandwrittenSubmission.class_id == class_id)
                .order_by(HandwrittenSubmission.created_at.desc(), HandwrittenSubmission.id)
            )
        ).all()
    )
    diagnosed = [s for s in submissions if s.status == "diagnosed" or (s.diagnosis or {}).get("errors")]

    member_ids = list(
        (
            await session.scalars(
                select(ClassMember.student_id).where(ClassMember.class_id == class_id)
            )
        ).all()
    )
    notebooks: list[ErrorNotebook] = []
    if member_ids:
        notebooks = list(
            (
                await session.scalars(
                    select(ErrorNotebook)
                    .where(ErrorNotebook.user_id.in_(member_ids))
                    .order_by(ErrorNotebook.created_at.desc(), ErrorNotebook.id)
                )
            ).all()
        )

    # 按考点聚合
    # error_count = 错误条目总数（一份提交可含多个错误）
    # error_sample_count = 含错误的样本数（一份诊断提交计 1 条、一条错题本计 1 条）
    # error_rate = error_sample_count / (诊断数 + 错题本数)，恒 ≤ 1
    submission_by_point: Counter[str] = Counter()
    diagnosed_by_point: Counter[str] = Counter()
    notebook_by_point: Counter[str] = Counter()
    error_by_point: Counter[str] = Counter()
    error_sample_by_point: Counter[str] = Counter()
    error_types_by_point: dict[str, Counter[str]] = {}
    error_type_distribution: Counter[str] = Counter()

    for sub in submissions:
        if sub.point_code:
            submission_by_point[sub.point_code] += 1
    for sub in diagnosed:
        if not sub.point_code:
            continue
        diagnosed_by_point[sub.point_code] += 1
        errors = (sub.diagnosis or {}).get("errors") or []
        if errors:
            error_by_point[sub.point_code] += len(errors)
            error_sample_by_point[sub.point_code] += 1
        types = error_types_by_point.setdefault(sub.point_code, Counter())
        for err in errors:
            etype = (err or {}).get("error_type") or "未分类"
            types[etype] += 1
            error_type_distribution[etype] += 1

    for note in notebooks:
        if not note.point_code:
            continue
        notebook_by_point[note.point_code] += 1
        error_by_point[note.point_code] += 1
        error_sample_by_point[note.point_code] += 1
        etype = note.error_type or "未分类"
        error_types_by_point.setdefault(note.point_code, Counter())[etype] += 1
        error_type_distribution[etype] += 1

    # 考点名称/主题映射
    all_codes = set(submission_by_point) | set(diagnosed_by_point) | set(notebook_by_point)
    point_meta: dict[str, tuple[str, str | None]] = {}
    if all_codes:
        rows = (
            await session.execute(
                select(
                    MathKnowledgePoint.point_code,
                    MathKnowledgePoint.name,
                    MathKnowledgePoint.theme,
                ).where(MathKnowledgePoint.point_code.in_(all_codes))
            )
        ).all()
        point_meta = {row[0]: (row[1], row[2]) for row in rows}

    items: list[dict[str, Any]] = []
    for code in all_codes:
        diagnosed_count = diagnosed_by_point.get(code, 0)
        notebook_count = notebook_by_point.get(code, 0)
        error_count = error_by_point.get(code, 0)
        error_sample_count = error_sample_by_point.get(code, 0)
        denominator = diagnosed_count + notebook_count
        error_rate = round(error_sample_count / denominator, 4) if denominator else 0.0
        if error_count == 0:
            continue
        name, theme = point_meta.get(code, (None, None))
        # 平局时按错因名称排序，保证结果确定性
        top_types = [
            t for t, _ in sorted(
                error_types_by_point.get(code, Counter()).items(),
                key=lambda kv: (-kv[1], kv[0]),
            )[:3]
        ]
        items.append(
            {
                "point_code": code,
                "point_name": name,
                "theme": theme,
                "submission_count": submission_by_point.get(code, 0),
                "diagnosed_count": diagnosed_count,
                "notebook_count": notebook_count,
                "error_count": error_count,
                "error_sample_count": error_sample_count,
                "error_rate": error_rate,
                "top_error_types": top_types,
            }
        )
    # 平局时按 point_code 排序，保证同一份数据每次结果完全一致
    items.sort(key=lambda item: (-item["error_rate"], -item["error_count"], item["point_code"]))

    return {
        "class_id": class_id,
        "class_name": school_class.name,
        "total_submissions": len(submissions),
        "diagnosed_submissions": len(diagnosed),
        "notebook_count": len(notebooks),
        "error_type_distribution": dict(
            sorted(error_type_distribution.items(), key=lambda kv: (-kv[1], kv[0]))
        ),
        "weak_points": items[:top_n],
        "error_rate_definition": (
            "错误率 = 含错样本数 /（已诊断提交数 + 错题本条数）；"
            "一份含多个错误的提交或一条错题本均计 1 个含错样本，取值 0~1。"
        ),
    }