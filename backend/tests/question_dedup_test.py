"""M1 P1 查重算法测试：多维度相似度、题库/集合查重接口、组卷卷内去重、AI 生成落库查重。"""

from __future__ import annotations

import pytest
from sqlalchemy import select

from app.models import Question


def _q(
    stem: str,
    *,
    answer: str = "A",
    solution: str = "",
    options: list[str] | None = None,
    point_code: str = "H-T0-001-00",
    question_type: str = "单选",
    difficulty: str = "L1",
) -> Question:
    return Question(
        stem=stem,
        options=options or [],
        answer=answer,
        solution=solution,
        question_type=question_type,
        difficulty=difficulty,
        point_code=point_code,
        source="bank",
        review_status="approved",
        quality_flag="ok",
    )


def _q_a() -> Question:
    return _q(
        "已知函数 $f(x)=x^2-2x+3$，求 $f(1)$ 的值。",
        answer="2",
        solution="将 x=1 代入得 f(1)=1-2+3=2。",
        options=["A. 1", "B. 2", "C. 3", "D. 4"],
    )


def _q_a_twin() -> Question:
    """同模板换数变式：题干骨架一致、数字与答案/选项不同。"""
    return _q(
        "已知函数 $f(x)=x^2-2x+7$，求 $f(1)$ 的值。",
        answer="6",
        solution="将 x=1 代入得 f(1)=1-2+7=6。",
        options=["A. 5", "B. 6", "C. 7", "D. 8"],
    )


def _q_b() -> Question:
    return _q(
        "在 $\\triangle ABC$ 中，角 A、B、C 的对边分别为 a、b、c，若 a=3，b=4，$\\cos C=\\frac{1}{3}$，求边 c。",
        answer="$\\sqrt{17}$",
        solution="由余弦定理 c^2=a^2+b^2-2ab cosC=9+16-8=17，故 c=√17。",
        options=["A. $\\sqrt{17}$", "B. 5", "C. 3", "D. 4"],
    )


def _q_c() -> Question:
    return _q(
        "设集合 $A=\\{x \\mid x^2-3x+2<0\\}$，$B=\\{x \\mid x>1\\}$，求 $A \\cap B$。",
        answer="$(1,2)$",
        solution="解不等式得 A=(1,2)，与 B=(1,+∞) 取交集得 (1,2)。",
        options=["A. $(1,2)$", "B. $[1,2]$", "C. $(1,+\\infty)$", "D. $\\varnothing$"],
    )


def _q_d() -> Question:
    return _q(
        "已知等差数列 $\\{a_n\\}$ 的首项 $a_1=1$，公差 $d=2$，求 $a_5$。",
        answer="9",
        solution="由通项公式 a_n=a_1+(n-1)d，得 a_5=1+4×2=9。",
        options=["A. 7", "B. 8", "C. 9", "D. 10"],
    )


def test_similarity_dimensions():
    from app.services import similarity_service as sim

    p1 = sim.profile_from_question(_q_a())
    p2 = sim.profile_from_question(_q_a_twin())
    p3 = sim.profile_from_question(_q_b())

    same = sim.similarity(p1, sim.profile_from_question(_q_a()))
    assert same["total"] == 1.0 and same["exact"] is True

    # 同模板换数变式：题干/骨架高度相似 → 由骨架规则判为雷同（答案/选项不同导致综合分不高）
    twin = sim.similarity(p1, p2)
    assert twin["exact"] is False
    assert twin["stem"] >= 0.8 and twin["skeleton"] >= 0.9
    assert twin["solution"] is not None and twin["solution"] >= 0.8
    assert twin["total"] >= 0.6
    assert sim.is_duplicate(twin) is True

    # 不同题目：低相似度
    diff = sim.similarity(p1, p3)
    assert diff["total"] < 0.5
    assert sim.is_duplicate(diff) is False

    # 缺解析/缺选项时不报错，权重自动归一化
    bare_a = sim.QuestionProfile(id="a", stem="求函数 y=2x+1 在 x=3 处的函数值。", answer="7")
    bare_b = sim.QuestionProfile(id="b", stem="求函数 y=2x+1 在 x=3 处的函数值。", answer="7")
    assert sim.similarity(bare_a, bare_b)["total"] == 1.0


async def _seed(factory, questions: list[Question]) -> list[str]:
    async with factory() as session:
        for q in questions:
            session.add(q)
        await session.commit()
        return [str(q.id) for q in questions]


@pytest.mark.asyncio
async def test_dedup_endpoint(client, db_session_factory):
    reg = await client.post(
        "/api/v1/auth/register",
        json={
            "email": "dedup-teacher@example.com",
            "username": "dedupT",
            "password": "password123",
            "role": "teacher",
        },
    )
    headers = {"Authorization": f"Bearer {reg.json()['access_token']}"}
    q1, q2, q3, q4 = await _seed(db_session_factory, [_q_a(), _q_a_twin(), _q_b(), _q_c()])

    # 给定题目集合查重：q1/q2 雷同归为一组，q3/q4 保留
    resp = await client.post("/api/v1/question/dedup", json={"question_ids": [q1, q2, q3, q4]}, headers=headers)
    assert resp.status_code == 200, resp.text
    data = resp.json()
    assert len(data["duplicate_groups"]) == 1
    group = set(data["duplicate_groups"][0])
    assert group == {q1, q2}
    assert q1 in data["kept_ids"] and q3 in data["kept_ids"] and q4 in data["kept_ids"]
    assert len(data["matches"]) == 1
    m = data["matches"][0]
    assert m["kept_id"] == q1 and m["duplicate_id"] == q2
    assert m["total"] >= 0.6 and m["skeleton"] >= 0.9
    assert data["threshold"] == pytest.approx(0.8)

    # 全题库查重（question_ids 为空）
    resp = await client.post("/api/v1/question/dedup", json={"question_ids": []}, headers=headers)
    assert resp.status_code == 200, resp.text
    full = resp.json()
    assert any(set(g) == {q1, q2} for g in full["duplicate_groups"])
    assert len(full["kept_ids"]) == 3


@pytest.mark.asyncio
async def test_paper_assembly_excludes_similar(client, db_session_factory):
    reg = await client.post(
        "/api/v1/auth/register",
        json={
            "email": "dedup-paper@example.com",
            "username": "dedupP",
            "password": "password123",
            "role": "teacher",
        },
    )
    headers = {"Authorization": f"Bearer {reg.json()['access_token']}"}
    q1, q2, q3, q4, _q5 = await _seed(
        db_session_factory, [_q_a(), _q_a_twin(), _q_b(), _q_c(), _q_d()]
    )

    # 细目表 fast 模式：同格 5 题中 q1/q2 雷同，卷内应排除其一，取 3 题
    resp = await client.post(
        "/api/v1/papers/generate",
        json={
            "title": "查重组卷测试",
            "source_mode": "fast",
            "blueprint": [
                {
                    "point_code": "H-T0-001-00",
                    "difficulty": "L1",
                    "question_type": "单选",
                    "count": 3,
                    "score": 5,
                }
            ],
        },
        headers=headers,
    )
    assert resp.status_code == 200, resp.text
    paper = resp.json()
    picked = [item["question_id"] for item in paper["items"]]
    assert len(picked) == 3
    # q1/q2 至多出现一道，其余为不相似题
    assert len({q1, q2} & set(picked)) <= 1
    assert set(picked) - {q1, q2} <= {q3, q4, _q5}


@pytest.mark.asyncio
async def test_ai_created_question_dedup_against_bank(db_session_factory):
    from app.services import question_service

    await _seed(db_session_factory, [_q_a()])
    twin, novel = _q_a_twin(), _q_d()
    async with db_session_factory() as session:
        items = [
            {"stem": twin.stem, "options": twin.options, "answer": twin.answer, "solution": twin.solution},
            {"stem": novel.stem, "options": novel.options, "answer": novel.answer, "solution": novel.solution},
        ]
        created = await question_service._create_ai_questions(
            session,
            point_code="H-T0-001-00",
            difficulty="L1",
            question_type="单选",
            items=items,
            user_id=None,
        )
        assert len(created) == 1
        assert "等差数列" in created[0].stem
        rows = (await session.scalars(select(Question).where(Question.source == "ai_generated"))).all()
        assert len(rows) == 1