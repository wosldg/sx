"""试卷结构校验测试：覆盖率/难度占比/题型分布/题量评估 + 组卷自动补题换题 + 重新校验接口。"""

from __future__ import annotations

import pytest


async def _register(client, email: str) -> dict:
    resp = await client.post(
        "/api/v1/auth/register",
        json={
            "email": email,
            "username": email.split("@")[0],
            "password": "password123",
            "role": "teacher",
        },
    )
    assert resp.status_code == 201, resp.text
    return {"Authorization": f"Bearer {resp.json()['access_token']}"}


async def _seed_bank(factory, specs: list[tuple[str, str, str, str]]) -> list[str]:
    """直接写入已审核题库题：specs = [(point_code, difficulty, question_type, stem), ...]。"""
    from app.models import Question

    async with factory() as session:
        rows = [
            Question(
                stem=stem,
                options=["A. 1", "B. 2", "C. 3", "D. 4"] if qtype in ("单选", "多选") else [],
                answer="A" if qtype in ("单选", "多选") else "略",
                solution=f"解析：{stem}",
                question_type=qtype,
                difficulty=difficulty,
                point_code=point_code,
                source="bank",
                review_status="approved",
                quality_flag="ok",
            )
            for point_code, difficulty, qtype, stem in specs
        ]
        session.add_all(rows)
        await session.commit()
        return [str(row.id) for row in rows]


def test_evaluate_structure_pure():
    from app.services.paper_structure_service import evaluate_structure

    targets = {
        "point_codes": ["A", "B"],
        "difficulty_ratio": {"L1": 1, "L2": 1},
        "type_mix": {"单选": 1, "填空": 1},
        "question_count": 4,
    }
    bad = [
        {"point_code": "A", "difficulty": "L1", "question_type": "单选", "score": 5}
        for _ in range(4)
    ]
    res = evaluate_structure(bad, targets)
    assert res["passed"] is False
    codes = {issue["code"] for issue in res["issues"]}
    assert {"point_uncovered", "difficulty_deviation", "type_deviation"} <= codes
    assert res["point_coverage"]["missing"] == ["B"]
    assert res["point_coverage"]["ratio"] == 0.5
    assert res["question_count"] == {"actual": 4, "target": 4}

    good = [
        {"point_code": "A", "difficulty": "L1", "question_type": "单选", "score": 5},
        {"point_code": "B", "difficulty": "L1", "question_type": "单选", "score": 5},
        {"point_code": "A", "difficulty": "L2", "question_type": "填空", "score": 5},
        {"point_code": "B", "difficulty": "L2", "question_type": "填空", "score": 5},
    ]
    ok = evaluate_structure(good, targets)
    assert ok["passed"] is True
    assert ok["issues"] == []
    assert ok["point_coverage"]["ratio"] == 1.0
    assert ok["difficulty"]["actual_counts"] == {"L1": 2, "L2": 2}
    assert ok["type"]["actual_counts"] == {"单选": 2, "填空": 2}

    # 题量不足
    short = evaluate_structure(good[:3], {**targets, "point_codes": []})
    assert short["passed"] is False
    assert any(issue["code"] == "question_count_short" for issue in short["issues"])

    # 跨册大范围（如高考模拟）：知识点数远多于题量时，只要求题均摊到不同知识点
    wide_targets = {
        "point_codes": ["A", "B", "C", "D", "E"],
        "question_count": 2,
    }
    spread = [
        {"point_code": "A", "difficulty": "L1", "question_type": "单选", "score": 5},
        {"point_code": "B", "difficulty": "L2", "question_type": "解答", "score": 5},
    ]
    wide_ok = evaluate_structure(spread, wide_targets)
    assert wide_ok["passed"] is True, wide_ok["issues"]
    assert wide_ok["point_coverage"]["expected_count"] == 2
    assert wide_ok["point_coverage"]["missing"] == ["C", "D", "E"]

    clustered = [
        {"point_code": "A", "difficulty": "L1", "question_type": "单选", "score": 5},
        {"point_code": "A", "difficulty": "L2", "question_type": "解答", "score": 5},
    ]
    wide_bad = evaluate_structure(clustered, wide_targets)
    assert wide_bad["passed"] is False
    assert any(issue["code"] == "point_uncovered" for issue in wide_bad["issues"])
    assert wide_bad["point_coverage"]["expected_count"] == 2


@pytest.mark.asyncio
async def test_paper_structure_auto_repair_and_recheck(client, db_session_factory):
    headers = await _register(client, "structure-teacher@example.com")
    point_a, point_b = "H-T0-001-00", "H-T0-002-00"
    await _seed_bank(
        db_session_factory,
        [
            (point_a, "L1", "单选", "已知集合 $A=\\{1,2\\}$，求 $A$ 的元素个数。"),
            (point_a, "L1", "单选", "计算 $3+4\\times 2$ 的值。"),
            (point_a, "L2", "填空", "函数 $f(x)=x^2$ 在 $x=3$ 处的导数为____。"),
            (point_a, "L2", "填空", "等差数列首项为 2、公差为 3，第 4 项为____。"),
            (point_b, "L1", "单选", "不等式 $x-1>0$ 的解集是（ ）。"),
            (point_b, "L1", "单选", "已知 $\\sin 30^\\circ$ 的值是（ ）。"),
        ],
    )

    # 细目表只要求 A 的 2 道 L1 单选（4 题中缺 2 题），但结构目标要求覆盖 A/B、
    # 难度 L1:L2=1:1、题型 单选:填空=1:1、题量 4 → 组卷后应自动补题/换题修复
    resp = await client.post(
        "/api/v1/papers/generate",
        json={
            "title": "结构校验卷",
            "scene": "单元检测",
            "mode": "blueprint",
            "source_mode": "fast",
            "point_codes": [point_a, point_b],
            "difficulty_ratio": {"L1": 1, "L2": 1},
            "type_mix": {"单选": 1, "填空": 1},
            "blueprint": [
                {
                    "point_code": point_a,
                    "difficulty": "L1",
                    "question_type": "单选",
                    "count": 4,
                    "score": 5,
                }
            ],
        },
        headers=headers,
    )
    assert resp.status_code == 200, resp.text
    paper = resp.json()
    assert len(paper["items"]) == 4, paper["structure"]["structure_check"]
    check = paper["structure"]["structure_check"]
    assert check["passed"] is True, check["issues"]
    assert check["point_coverage"]["missing"] == []
    assert check["point_coverage"]["covered"] == [point_a, point_b]
    assert check["difficulty"]["actual_counts"] == {"L1": 2, "L2": 2}
    assert check["type"]["actual_counts"] == {"单选": 2, "填空": 2}
    reasons = {item["reason"] for item in check["repairs"]}
    assert {"point_uncovered", "difficulty", "question_count_short"} <= reasons
    assert check["repaired"] == len(check["repairs"])
    assert paper["structure"]["structure_targets"]["point_codes"] == [point_a, point_b]

    # 人工移除一道 B 知识点题 → 重新校验（不修复）应报未覆盖/题量不足
    target_item = next(item for item in paper["items"] if item["point_code"] == point_b)
    resp = await client.delete(
        f"/api/v1/papers/{paper['id']}/items/{target_item['question_id']}", headers=headers
    )
    assert resp.status_code == 200, resp.text
    assert len(resp.json()["items"]) == 3

    resp = await client.post(
        f"/api/v1/papers/{paper['id']}/structure-check?repair=false", headers=headers
    )
    assert resp.status_code == 200, resp.text
    unchecked = resp.json()
    assert len(unchecked["items"]) == 3
    check2 = unchecked["structure"]["structure_check"]
    assert check2["passed"] is False
    assert check2["repaired"] == 0
    codes = {issue["code"] for issue in check2["issues"]}
    assert "point_uncovered" in codes and "question_count_short" in codes

    # 一键修复：自动补回缺失知识点题，重新达标
    resp = await client.post(
        f"/api/v1/papers/{paper['id']}/structure-check?repair=true", headers=headers
    )
    assert resp.status_code == 200, resp.text
    repaired = resp.json()
    assert len(repaired["items"]) == 4
    check3 = repaired["structure"]["structure_check"]
    assert check3["passed"] is True, check3["issues"]
    assert check3["repaired"] >= 1
    assert any(item["point_code"] == point_b for item in repaired["items"])
