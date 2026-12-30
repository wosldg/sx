"""试卷发放到班级 + 学生端接收试卷测试。"""

from __future__ import annotations

from datetime import datetime, timedelta, timezone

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
async def test_publish_paper_to_class_and_student_receives(client):
    teacher = await _register(client, "sp-teacher@example.com", "teacher")
    student1 = await _register(client, "sp-student1@example.com", "student")
    student2 = await _register(client, "sp-student2@example.com", "student")

    # 教师创建班级并加入学生 1
    resp = await client.post(
        "/api/v1/classes", json={"name": "高一(1)班"}, headers=teacher
    )
    assert resp.status_code == 200, resp.text
    class_id = resp.json()["id"]
    resp = await client.post(
        f"/api/v1/classes/{class_id}/members",
        json={"student_email": "sp-student1@example.com"},
        headers=teacher,
    )
    assert resp.status_code == 200, resp.text

    # 生成并审核 2 道题，细目表组卷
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
            "title": "发放测试卷",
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

    # 发布到班级
    resp = await client.post(
        f"/api/v1/papers/{paper['id']}/publish",
        json={"class_ids": [class_id]},
        headers=teacher,
    )
    assert resp.status_code == 200, resp.text
    published = resp.json()
    assert published["status"] == "published"
    assert [c["class_id"] for c in published["assigned_classes"]] == [class_id]
    assert published["assigned_classes"][0]["class_name"] == "高一(1)班"

    # 学生 1 收到试卷，且做题视图不含答案 / 解析
    resp = await client.get("/api/v1/student/papers", headers=student1)
    assert resp.status_code == 200, resp.text
    assert resp.json()["total"] == 1
    resp = await client.get(f"/api/v1/student/papers/{paper['id']}", headers=student1)
    assert resp.status_code == 200, resp.text
    detail = resp.json()
    assert len(detail["items"]) == 2
    assert all(item["stem"] for item in detail["items"])
    assert all("answer" not in item and "solution" not in item for item in detail["items"])

    # 学生 2 不在班级：列表为空，直接访问详情被拒绝
    resp = await client.get("/api/v1/student/papers", headers=student2)
    assert resp.status_code == 200
    assert resp.json()["total"] == 0
    resp = await client.get(f"/api/v1/student/papers/{paper['id']}", headers=student2)
    assert resp.status_code == 409

    # 学生不能调用教师端试卷管理接口
    resp = await client.get("/api/v1/papers", headers=student1)
    assert resp.status_code == 403

    # 教师清空发放班级后，学生端不再可见
    resp = await client.post(
        f"/api/v1/papers/{paper['id']}/publish",
        json={"class_ids": []},
        headers=teacher,
    )
    assert resp.status_code == 200
    assert resp.json()["assigned_classes"] == []
    resp = await client.get("/api/v1/student/papers", headers=student1)
    assert resp.status_code == 200
    assert resp.json()["total"] == 0


async def _make_published_paper(client, teacher, class_id) -> dict:
    """生成 2 道已审核题并细目表组卷、发布到班级，返回试卷。"""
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
            "title": "截止时间测试卷",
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
    return resp.json()


@pytest.mark.asyncio
async def test_paper_deadline_hides_expired_from_student(client):
    teacher = await _register(client, "dl-teacher@example.com", "teacher")
    student = await _register(client, "dl-student@example.com", "student")
    resp = await client.post("/api/v1/classes", json={"name": "高一(2)班"}, headers=teacher)
    assert resp.status_code == 200, resp.text
    class_id = resp.json()["id"]
    resp = await client.post(
        f"/api/v1/classes/{class_id}/members",
        json={"student_email": "dl-student@example.com"},
        headers=teacher,
    )
    assert resp.status_code == 200, resp.text

    # 发布并设置一个「未来」截止时间 → 学生可见
    paper = await _make_published_paper(client, teacher, class_id)
    future = (datetime.now(timezone.utc) + timedelta(hours=1)).isoformat()
    resp = await client.post(
        f"/api/v1/papers/{paper['id']}/publish",
        json={"class_ids": [class_id], "deadline": future},
        headers=teacher,
    )
    assert resp.status_code == 200, resp.text
    assert resp.json()["deadline"] is not None
    resp = await client.get("/api/v1/student/papers", headers=student)
    assert resp.status_code == 200, resp.text
    assert resp.json()["total"] == 1
    assert resp.json()["items"][0]["deadline"] is not None

    # 改成「过去」截止时间 → 学生列表不可见、详情被拦截
    past = (datetime.now(timezone.utc) - timedelta(hours=1)).isoformat()
    resp = await client.post(
        f"/api/v1/papers/{paper['id']}/publish",
        json={"class_ids": [class_id], "deadline": past},
        headers=teacher,
    )
    assert resp.status_code == 200, resp.text
    resp = await client.get("/api/v1/student/papers", headers=student)
    assert resp.status_code == 200, resp.text
    assert resp.json()["total"] == 0
    resp = await client.get(f"/api/v1/student/papers/{paper['id']}", headers=student)
    assert resp.status_code == 404

    # 不限时间（deadline=None）→ 学生重新可见
    resp = await client.post(
        f"/api/v1/papers/{paper['id']}/publish",
        json={"class_ids": [class_id], "deadline": None},
        headers=teacher,
    )
    assert resp.status_code == 200, resp.text
    assert resp.json()["deadline"] is None
    resp = await client.get("/api/v1/student/papers", headers=student)
    assert resp.status_code == 200, resp.text
    assert resp.json()["total"] == 1
