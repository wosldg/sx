"""试卷结构校验（纯逻辑，不依赖数据库）。

组卷完成后校验三类指标：
- 知识点覆盖率：设置的每个知识点至少覆盖 1 题；
- 难度层级占比：实际占比与目标比例（场景模板或教师设置）偏差是否在容差内；
- 题型分布与题量：题型占比偏差是否在容差内、题量是否达到要求。

容差随题量自适应：题量越少，离散取整带来的偏差越大（如 3 题无法精确凑出 50%/50%）。
自动补题/换题的数据库操作在 question_service 中完成，本模块只负责评估与给出失衡方向。
"""

from __future__ import annotations

from datetime import datetime, timezone
from typing import Any

DIFFICULTY_LEVELS = ["L1", "L2", "L3", "L4"]
BASE_TOLERANCE = 0.15
MAX_TOLERANCE = 0.5


def normalize_ratio(raw: dict[str, Any] | None) -> dict[str, float]:
    """把权重/比例归一化为和为 1 的比例（丢弃非正数项）。"""
    if not raw:
        return {}
    values: dict[str, float] = {}
    for key, value in raw.items():
        try:
            num = float(value)
        except (TypeError, ValueError):
            continue
        if num > 0:
            values[str(key)] = num
    total = sum(values.values())
    if total <= 0:
        return {}
    return {k: v / total for k, v in values.items()}


def effective_tolerance(total: int, base: float = BASE_TOLERANCE) -> float:
    """题量越少容差越大，避免小样本离散取整被误判为失衡。"""
    if total <= 0:
        return MAX_TOLERANCE
    return min(MAX_TOLERANCE, max(base, 0.6 / total))


def level_imbalances(
    actual_counts: dict[str, int],
    target_ratio: dict[str, float],
    *,
    total: int,
    tolerance: float,
) -> tuple[list[str], list[str]]:
    """返回 (deficits, excesses)：实际占比低于/高于目标比例超过容差的层级（按偏差降序）。"""
    if total <= 0:
        return [], []
    keys = list(dict.fromkeys([*target_ratio.keys(), *actual_counts.keys()]))
    deficits: list[tuple[float, str]] = []
    excesses: list[tuple[float, str]] = []
    for key in keys:
        target = float(target_ratio.get(key, 0.0))
        actual = int(actual_counts.get(key, 0)) / total
        diff = actual - target
        if diff < -tolerance:
            deficits.append((diff, key))
        elif diff > tolerance:
            excesses.append((diff, key))
    deficits.sort(key=lambda item: item[0])
    excesses.sort(key=lambda item: item[0], reverse=True)
    return [key for _, key in deficits], [key for _, key in excesses]


def evaluate_structure(
    records: list[dict[str, Any]],
    targets: dict[str, Any] | None,
    *,
    tolerance: float | None = None,
) -> dict[str, Any]:
    """评估试卷结构。

    records 每项含 point_code / difficulty / question_type / score。
    targets 可含 point_codes / difficulty_ratio / type_mix / question_count / scene。
    """
    targets = targets or {}
    total = len(records)
    base_tol = BASE_TOLERANCE if tolerance is None else float(tolerance)
    tol = effective_tolerance(total, base_tol)

    issues: list[dict[str, Any]] = []

    # 1) 知识点覆盖率
    target_points = [str(c) for c in (targets.get("point_codes") or []) if str(c).strip()]
    target_points = list(dict.fromkeys(target_points))
    actual_points = {str(r.get("point_code")) for r in records if r.get("point_code")}
    if target_points:
        covered = [c for c in target_points if c in actual_points]
        missing = [c for c in target_points if c not in actual_points]
        coverage_ratio = round(len(covered) / len(target_points), 4)
        # 题量足够时要求每个目标知识点至少 1 题；题量少于知识点数时要求题均摊到不同知识点
        expected_covered = min(len(target_points), total)
    else:
        covered, missing, coverage_ratio, expected_covered = [], [], 1.0, 0
    if target_points and len(covered) < expected_covered:
        preview = "、".join(missing[:12]) + (" 等" if len(missing) > 12 else "")
        issues.append(
            {
                "code": "point_uncovered",
                "message": (
                    f"知识点覆盖不足：已覆盖 {len(covered)} 个，至少应覆盖 {expected_covered} 个"
                    + (f"（未覆盖：{preview}）" if preview else "")
                ),
                "detail": {
                    "expected": expected_covered,
                    "covered": len(covered),
                    "missing_count": len(missing),
                    "missing": missing[:50],
                },
            }
        )

    # 2) 难度层级占比
    diff_target = normalize_ratio(targets.get("difficulty_ratio"))
    diff_counts: dict[str, int] = {}
    for r in records:
        key = str(r.get("difficulty") or "")
        diff_counts[key] = diff_counts.get(key, 0) + 1
    diff_actual = {k: (v / total if total else 0.0) for k, v in diff_counts.items()}
    diff_deviations: dict[str, float] = {}
    if diff_target:
        diff_keys = list(dict.fromkeys([*DIFFICULTY_LEVELS, *diff_target.keys(), *diff_counts.keys()]))
        for level in diff_keys:
            target_v = float(diff_target.get(level, 0.0))
            actual_v = diff_actual.get(level, 0.0)
            diff_deviations[level] = round(actual_v - target_v, 4)
            if actual_v - target_v < -tol:
                if target_v <= 0:
                    continue
                issues.append(
                    {
                        "code": "difficulty_deviation",
                        "message": (
                            f"难度 {level} 占比 {actual_v:.0%} 低于目标 {target_v:.0%}"
                            if actual_v > 0
                            else f"缺少目标难度 {level}（目标占比 {target_v:.0%}）"
                        ),
                        "detail": {
                            "level": level,
                            "direction": "deficit",
                            "target_ratio": round(target_v, 4),
                            "actual_ratio": round(actual_v, 4),
                            "deviation": round(actual_v - target_v, 4),
                        },
                    }
                )
            elif actual_v - target_v > tol:
                issues.append(
                    {
                        "code": "difficulty_deviation",
                        "message": (
                            f"难度 {level} 占比 {actual_v:.0%} 高于目标 {target_v:.0%}"
                            if target_v > 0
                            else f"出现未要求的难度 {level}（占比 {actual_v:.0%}）"
                        ),
                        "detail": {
                            "level": level,
                            "direction": "excess",
                            "target_ratio": round(target_v, 4),
                            "actual_ratio": round(actual_v, 4),
                            "deviation": round(actual_v - target_v, 4),
                        },
                    }
                )

    # 3) 题型分布
    type_target = normalize_ratio(targets.get("type_mix"))
    type_counts: dict[str, int] = {}
    for r in records:
        key = str(r.get("question_type") or "")
        type_counts[key] = type_counts.get(key, 0) + 1
    type_actual = {k: (v / total if total else 0.0) for k, v in type_counts.items()}
    type_deviations: dict[str, float] = {}
    if type_target:
        type_keys = list(dict.fromkeys([*type_target.keys(), *type_counts.keys()]))
        for qtype in type_keys:
            target_v = float(type_target.get(qtype, 0.0))
            actual_v = type_actual.get(qtype, 0.0)
            type_deviations[qtype] = round(actual_v - target_v, 4)
            if actual_v - target_v < -tol:
                if target_v <= 0:
                    continue
                issues.append(
                    {
                        "code": "type_deviation",
                        "message": (
                            f"题型 {qtype} 占比 {actual_v:.0%} 低于目标 {target_v:.0%}"
                            if actual_v > 0
                            else f"缺少目标题型 {qtype}（目标占比 {target_v:.0%}）"
                        ),
                        "detail": {
                            "question_type": qtype,
                            "direction": "deficit",
                            "target_ratio": round(target_v, 4),
                            "actual_ratio": round(actual_v, 4),
                            "deviation": round(actual_v - target_v, 4),
                        },
                    }
                )
            elif actual_v - target_v > tol:
                issues.append(
                    {
                        "code": "type_deviation",
                        "message": (
                            f"题型 {qtype} 占比 {actual_v:.0%} 高于目标 {target_v:.0%}"
                            if target_v > 0
                            else f"出现未要求的题型 {qtype}（占比 {actual_v:.0%}）"
                        ),
                        "detail": {
                            "question_type": qtype,
                            "direction": "excess",
                            "target_ratio": round(target_v, 4),
                            "actual_ratio": round(actual_v, 4),
                            "deviation": round(actual_v - target_v, 4),
                        },
                    }
                )

    # 4) 题量
    target_count: int | None = None
    raw_count = targets.get("question_count")
    if raw_count is not None:
        try:
            target_count = int(raw_count)
        except (TypeError, ValueError):
            target_count = None
    if target_count is not None and target_count > 0 and total < target_count:
        issues.append(
            {
                "code": "question_count_short",
                "message": f"题量不足：当前 {total} 题，目标 {target_count} 题",
                "detail": {
                    "target": target_count,
                    "actual": total,
                    "missing": target_count - total,
                },
            }
        )

    return {
        "passed": len(issues) == 0,
        "tolerance": round(tol, 4),
        "issues": issues,
        "point_coverage": {
            "target": target_points,
            "covered": covered,
            "missing": missing,
            "ratio": coverage_ratio,
            "target_count": len(target_points),
            "covered_count": len(covered),
            "expected_count": expected_covered,
        },
        "difficulty": {
            "target_ratio": {k: round(v, 4) for k, v in diff_target.items()},
            "actual_counts": diff_counts,
            "actual_ratio": {k: round(v, 4) for k, v in diff_actual.items()},
            "deviations": diff_deviations,
        },
        "type": {
            "target_ratio": {k: round(v, 4) for k, v in type_target.items()},
            "actual_counts": type_counts,
            "actual_ratio": {k: round(v, 4) for k, v in type_actual.items()},
            "deviations": type_deviations,
        },
        "question_count": {"actual": total, "target": target_count},
        "checked_at": datetime.now(timezone.utc).isoformat(),
    }
