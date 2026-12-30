"""M2 作业批改闭环测试：提交 → 自动批改 → 抽样审核 → 发布 → 学生结果 → 错题本。"""

from __future__ import annotations

from uuid import UUID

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
    return {"Authorization": f"Bearer {resp.json()['access_token']}"}


@pytest.mark.asyncio
async def test_grading_closed_loop(client, db_session_factory):
    from app.services import grading_service

    teacher = await _register(client, "gr-teacher@example.com", "teacher")
    student = await _register(client, "gr-student@example.com", "student")

    resp = await client.post("/api/v1/classes", json={"name": "批改测试班"}, headers=teacher)
    assert resp.status_code == 200, resp.text
    class_id = resp.json()["id"]
    resp = await client.post(
        f"/api/v1/classes/{class_id}/members",
        json={"student_email": "gr-student@example.com"},
        headers=teacher,
    )
    assert resp.status_code == 200, resp.text

    # 生成并审核 2 道单选题 → 组卷 → 发布到班级
    resp = await client.post(
        "/api/v1/question/generate",
        json={
            "point_codes": ["H-T0-001-00"],
            "difficulty": "L1",
            "question_type": "单选",
            "count": 2,
            "kind": "原创",
        },
        headers=teacher,
    )
    assert resp.status_code == 200, resp.text
    for item in resp.json():
        r = await client.post(
            f"/api/v1/question/{item['id']}/review",
            json={"decision": "approve"},
            headers=teacher,
        )
        assert r.status_code == 200
    resp = await client.post(
        "/api/v1/papers/generate",
        json={
            "title": "批改闭环测试卷",
            "source_mode": "fast",
            "blueprint": [
                {
                    "point_code": "H-T0-001-00",
                    "difficulty": "L1",
                    "question_type": "单选",
                    "count": 2,
                    "score": 5,
                }
            ],
        },
        headers=teacher,
    )
    assert resp.status_code == 200, resp.text
    paper = resp.json()
    resp = await client.post(
        f"/api/v1/papers/{paper['id']}/publish",
        json={"class_ids": [class_id]},
        headers=teacher,
    )
    assert resp.status_code == 200, resp.text

    # 教师视角取正确答案（学生视角不含答案）
    detail = (await client.get(f"/api/v1/papers/{paper['id']}", headers=teacher)).json()
    items = detail["items"]
    assert len(items) == 2
    answers = {}
    for i, item in enumerate(items):
        correct = item["answer"]
        answers[item["question_id"]] = {
            "text": correct if i == 0 else ("E" if correct != "E" else "A"),
            "images": [],
        }

    # 学生提交
    resp = await client.post(
        f"/api/v1/student/papers/{paper['id']}/submit",
        json={"answers": answers},
        headers=student,
    )
    assert resp.status_code == 200, resp.text
    sub_id = resp.json()["submission_id"]

    # 后台批改在测试环境（内存库）无法走独立会话，直接调用服务层
    async with db_session_factory() as session:
        await grading_service.grade_submission(session, UUID(sub_id))

    # 教师查看提交详情：一题满分一题 0 分，抽样至少 1 题
    resp = await client.get(f"/api/v1/grading/submissions/{sub_id}", headers=teacher)
    assert resp.status_code == 200, resp.text
    grades = resp.json()["items"]
    assert [g["ai_score"] for g in grades] == [5.0, 0.0]
    assert sum(1 for g in grades if g["sampled"]) >= 1
    assert grades[0]["error_type"] is None and grades[1]["error_type"] is None

    # 未完成抽样审核时发布应被拒绝（409）
    resp = await client.post(
        f"/api/v1/grading/assignments/{paper['id']}/publish", headers=teacher
    )
    assert resp.status_code == 409, resp.text

    # 抽样审核：确认通过
    review_items = [
        {"question_id": g["question_id"], "action": "approve"}
        for g in grades
        if g["sampled"]
    ]
    resp = await client.post(
        f"/api/v1/grading/submissions/{sub_id}/review",
        json={"items": review_items},
        headers=teacher,
    )
    assert resp.status_code == 200, resp.text
    assert resp.json()["sampling_done"] is True

    # 发布成功
    resp = await client.post(
        f"/api/v1/grading/assignments/{paper['id']}/publish", headers=teacher
    )
    assert resp.status_code == 200, resp.text
    assert resp.json()["published"] == 1

    # 学生可见结果与逐题得分
    resp = await client.get(f"/api/v1/student/papers/{paper['id']}/my-result", headers=student)
    assert resp.status_code == 200, resp.text
    result = resp.json()
    assert result["status"] == "published"
    assert result["total_score"] == 5.0
    assert len(result["items"]) == 2

    # 低分错题自动收录错题本（0/5 < 60%）
    resp = await client.get("/api/v1/notebook", headers=student)
    assert resp.status_code == 200, resp.text
    assert resp.json()["total"] == 1

    # 作业统计可读取
    resp = await client.get(f"/api/v1/grading/assignments/{paper['id']}/stats", headers=teacher)
    assert resp.status_code == 200, resp.text
    stats = resp.json()
    assert stats["n_submissions"] == 1
    assert stats["score_stats"]["avg"] == 5.0