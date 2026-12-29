"""数学教学平台粗版骨架冒烟测试（M1~M6）。"""

from __future__ import annotations

import pytest


async def _register(client, email: str, role: str) -> dict:
    resp = await client.post(
        "/api/v1/auth/register",
        json={
            "email": email,
            "username": email.split("@")[0],
            "password": "password123",
            "role": role,
        },
    )
    assert resp.status_code == 201, resp.text
    data = resp.json()
    assert data["user"]["role"] == role
    return {"Authorization": f"Bearer {data['access_token']}"}


@pytest.mark.asyncio
async def test_math_platform_core_flow(client):
    teacher_headers = await _register(client, "teacher@example.com", "teacher")
    student_headers = await _register(client, "student@example.com", "student")

    # M5 知识库检索（内存库为空，返回结构正常即可）
    resp = await client.post(
        "/api/v1/rag/retrieve", json={"query": "集合"}, headers=teacher_headers
    )
    assert resp.status_code == 200, resp.text
    assert resp.json()["mode"] == "keyword"

    # M1 出题 → 审核 → 组卷 → 导出
    resp = await client.post(
        "/api/v1/question/generate",
        json={
            "point_codes": ["H-T0-001-00"],
            "difficulty": "L1",
            "question_type": "单选",
            "count": 2,
        },
        headers=teacher_headers,
    )
    assert resp.status_code == 200, resp.text
    questions = resp.json()
    assert len(questions) == 2
    assert all(q["review_status"] == "pending" for q in questions)

    qid = questions[0]["id"]
    for item in questions:
        resp = await client.post(
            f"/api/v1/question/{item['id']}/review",
            json={"decision": "approve"},
            headers=teacher_headers,
        )
        assert resp.status_code == 200
        assert resp.json()["review_status"] == "approved"

    resp = await client.post(
        "/api/v1/question/difficulty-predict",
        json={"stem": "证明函数单调性并求取值范围", "solution": "求导"},
        headers=teacher_headers,
    )
    assert resp.status_code == 200
    assert resp.json()["difficulty"].startswith("L")

    resp = await client.post(
        "/api/v1/papers/generate",
        json={"title": "单元检测卷", "question_count": 2},
        headers=teacher_headers,
    )
    assert resp.status_code == 200, resp.text
    paper = resp.json()
    assert len(paper["items"]) == 2

    resp = await client.get(
        f"/api/v1/papers/{paper['id']}/export", headers=teacher_headers
    )
    assert resp.status_code == 200
    assert "单元检测卷" in resp.text

    # M2 手写识别 → 诊断 → 辅导 → 错题本
    resp = await client.post(
        "/api/v1/ocr/math-recognize",
        files={"file": ("answer.png", b"fake-image-bytes", "image/png")},
        data={"text_hint": "第一步：求导\n第二步：令导数为 0"},
        headers=student_headers,
    )
    assert resp.status_code == 200, resp.text
    submission = resp.json()
    assert len(submission["structured_steps"]) == 2

    resp = await client.post(
        "/api/v1/correction/diagnose",
        json={
            "submission_id": submission["submission_id"],
            "question_text": "求函数单调区间",
            "point_code": "H-T0-001-00",
            "standard_solution": "求导后判断导数符号",
        },
        headers=student_headers,
    )
    assert resp.status_code == 200, resp.text
    diag = resp.json()
    assert diag["notebook_id"] is not None

    resp = await client.post(
        "/api/v1/correction/tutor/chat",
        json={"message": "我不知道怎么开始", "submission_id": submission["submission_id"]},
        headers=student_headers,
    )
    assert resp.status_code == 200, resp.text
    assert resp.json()["answer"]

    resp = await client.get("/api/v1/notebook", headers=student_headers)
    assert resp.status_code == 200
    assert resp.json()["total"] >= 1

    # M3 教案生成
    resp = await client.post(
        "/api/v1/lesson-plans/generate",
        json={"topic": "函数单调性", "lesson_type": "新授课"},
        headers=teacher_headers,
    )
    assert resp.status_code == 200, resp.text
    plan = resp.json()
    assert plan["content"].get("objectives")

    # M4 学情分析
    resp = await client.post(
        "/api/v1/analytics/class/report", json={"title": "高一(1)班学情"}, headers=teacher_headers
    )
    assert resp.status_code == 200, resp.text
    assert "total_submissions" in resp.json()["payload"]

    # M6 班级与成员
    resp = await client.post(
        "/api/v1/classes", json={"name": "高一(1)班"}, headers=teacher_headers
    )
    assert resp.status_code == 200, resp.text
    class_id = resp.json()["id"]

    resp = await client.post(
        f"/api/v1/classes/{class_id}/members",
        json={"student_email": "student@example.com"},
        headers=teacher_headers,
    )
    assert resp.status_code == 200, resp.text

    resp = await client.get(f"/api/v1/classes/{class_id}/members", headers=teacher_headers)
    assert resp.status_code == 200
    assert len(resp.json()) == 1
