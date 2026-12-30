"""细目表组卷 / 试卷管理 / 知识点与教材树接口测试。"""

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


@pytest.mark.asyncio
async def test_blueprint_paper_flow(client):
    headers = await _register(client, "paper-teacher@example.com")

    # 生成 2 道题并审核通过（test 环境 LLM 不可用 → 占位题，source=ai_generated）
    resp = await client.post(
        "/api/v1/question/generate",
        json={
            "point_codes": ["H-T0-001-00"],
            "difficulty": "L1",
            "question_type": "单选",
            "count": 2,
            "kind": "原创",
        },
        headers=headers,
    )
    assert resp.status_code == 200, resp.text
    generated = resp.json()
    assert all(q["source"] == "ai_generated" for q in generated)
    assert all(q["question_category"] == "original" for q in generated)
    for item in generated:
        resp = await client.post(
            f"/api/v1/question/{item['id']}/review",
            json={"decision": "approve"},
            headers=headers,
        )
        assert resp.status_code == 200

    # 细目表 fast 模式：精确匹配 2 题
    resp = await client.post(
        "/api/v1/papers/generate",
        json={
            "title": "细目表测试卷",
            "scene": "单元检测",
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
        headers=headers,
    )
    assert resp.status_code == 200, resp.text
    paper = resp.json()
    assert len(paper["items"]) == 2
    assert paper["total_score"] == 10.0
    report = paper["structure"]["fill_report"][0]
    assert report["requested"] == 2 and report["selected"] == 2 and report["missing"] == 0
    assert all(item["score"] == 5.0 for item in paper["items"])
    assert all(item["answer"] for item in paper["items"])
    assert all(item["point_code"] == "H-T0-001-00" for item in paper["items"])

    # 库存不足：fast 模式只提示缺口，不跨知识点补题
    resp = await client.post(
        "/api/v1/papers/generate",
        json={
            "title": "缺口测试卷",
            "source_mode": "fast",
            "blueprint": [
                {
                    "point_code": "H-T0-001-00",
                    "difficulty": "L1",
                    "question_type": "单选",
                    "count": 5,
                    "score": 5,
                }
            ],
        },
        headers=headers,
    )
    assert resp.status_code == 200, resp.text
    gap = resp.json()
    assert len(gap["items"]) == 2
    assert gap["structure"]["fill_report"][0]["missing"] == 3

    # 导出 Word（.docx）：包含标题、试题与参考答案解析
    resp = await client.get(f"/api/v1/papers/{paper['id']}/export/docx", headers=headers)
    assert resp.status_code == 200, resp.text
    assert resp.headers["content-type"].startswith(
        "application/vnd.openxmlformats-officedocument.wordprocessingml.document"
    )
    import io
    import zipfile

    with zipfile.ZipFile(io.BytesIO(resp.content)) as zf:
        document_xml = zf.read("word/document.xml").decode("utf-8")
    assert "细目表测试卷" in document_xml
    assert "参考答案与解析" in document_xml

    # 重命名
    resp = await client.patch(
        f"/api/v1/papers/{gap['id']}", json={"title": "改名卷"}, headers=headers
    )
    assert resp.status_code == 200
    assert resp.json()["title"] == "改名卷"

    # 从试卷移除一道题
    qid = gap["items"][0]["question_id"]
    resp = await client.delete(f"/api/v1/papers/{gap['id']}/items/{qid}", headers=headers)
    assert resp.status_code == 200
    assert len(resp.json()["items"]) == 1

    # 发布（均为已审核题）
    resp = await client.post(f"/api/v1/papers/{gap['id']}/publish", headers=headers)
    assert resp.status_code == 200, resp.text
    assert resp.json()["status"] == "published"

    # 删除
    resp = await client.delete(f"/api/v1/papers/{gap['id']}", headers=headers)
    assert resp.status_code == 204
    resp = await client.get(f"/api/v1/papers/{gap['id']}", headers=headers)
    assert resp.status_code == 404


@pytest.mark.asyncio
async def test_quick_generate_async_flow(client):
    import asyncio

    headers = await _register(client, "quick-teacher@example.com")

    resp = await client.post(
        "/api/v1/question/generate",
        json={
            "point_codes": ["H-T0-001-00"],
            "difficulty": "L1",
            "question_type": "单选",
            "count": 2,
            "kind": "原创",
        },
        headers=headers,
    )
    assert resp.status_code == 200, resp.text
    for item in resp.json():
        r = await client.post(
            f"/api/v1/question/{item['id']}/review",
            json={"decision": "approve"},
            headers=headers,
        )
        assert r.status_code == 200

    # 简化组卷：只传知识点 + 场景 + 总题量，后台异步生成
    resp = await client.post(
        "/api/v1/papers/quick-generate",
        json={
            "title": "异步简化卷",
            "scene": "单元检测",
            "point_codes": ["H-T0-001-00"],
            "question_count": 2,
        },
        headers=headers,
    )
    assert resp.status_code == 200, resp.text
    task = resp.json()
    assert task["task_id"]
    assert task["total"] >= 1

    final = task
    for _ in range(40):
        resp = await client.get(f"/api/v1/papers/tasks/{task['task_id']}", headers=headers)
        assert resp.status_code == 200, resp.text
        final = resp.json()
        if final["status"] in ("done", "failed"):
            break
        await asyncio.sleep(0.1)
    assert final["status"] == "done", final
    assert final["paper_id"]

    resp = await client.get(f"/api/v1/papers/{final['paper_id']}", headers=headers)
    assert resp.status_code == 200, resp.text
    paper = resp.json()
    assert paper["title"] == "异步简化卷"
    assert len(paper["items"]) == 2
    assert paper["structure"]["source_mode"] == "hybrid"


def test_allocate_type_diff_grid_decoupled():
    """题型与难度解耦：行和=题型构成、列和=难度比例，且同一题型内混合难度。"""
    from app.services.question_service import (
        SCENE_RATIO,
        SCENE_TYPE_MIX,
        _largest_remainder,
        allocate_type_diff_grid,
        build_blueprint_from_quick,
    )

    total = 10
    diff_counts = _largest_remainder(total, SCENE_RATIO["单元检测"])
    assert diff_counts == {"L1": 5, "L2": 4, "L3": 1}
    type_counts = _largest_remainder(total, SCENE_TYPE_MIX["单元检测"])
    assert type_counts == {"单选": 5, "填空": 4, "解答": 1}

    grid = allocate_type_diff_grid(total, diff_counts, SCENE_TYPE_MIX["单元检测"])
    assert sum(grid.values()) == total
    col = {d: 0 for d in diff_counts}
    row: dict[str, int] = {}
    for (t, d), n in grid.items():
        col[d] += n
        row[t] = row.get(t, 0) + n
    assert col == diff_counts
    assert row == type_counts
    # 难度不再与题型绑定：单选里应出现非 L1 题
    single_diffs = {d for (t, d) in grid if t == "单选"}
    assert single_diffs != {"L1"}

    # 手工指定格子优先保留，其余题量自动补齐
    fixed = {("解答", "L1"): 2}
    grid2 = allocate_type_diff_grid(total, diff_counts, SCENE_TYPE_MIX["单元检测"], fixed)
    assert grid2[("解答", "L1")] == 2
    assert sum(grid2.values()) == total

    # 简化组卷端到端：细目表合计=总题量，且出现「题型×难度」混合格
    bp = build_blueprint_from_quick(
        {
            "point_codes": ["H-T0-001-00", "H-T0-002-00"],
            "question_count": 10,
            "scene": "单元检测",
        }
    )
    assert sum(s["count"] for s in bp) == 10
    combos = {(s["question_type"], s["difficulty"]) for s in bp}
    assert len(combos) >= 3
    # 多知识点跨格全局轮转，避免所有格子都落在第一个知识点
    assert {s["point_code"] for s in bp} == {"H-T0-001-00", "H-T0-002-00"}


@pytest.mark.asyncio
async def test_llm_review_and_spot_check_flow(client):
    """质检流程：大模型一审（测试环境不可用→failed）→ 人工抽检抽样 → 抽检通过批量放行。"""
    headers = await _register(client, "qc-teacher@example.com")

    # 生成 2 道 AI 题（test 环境 LLM 不可用 → 占位题，source=ai_generated，pending）
    resp = await client.post(
        "/api/v1/question/generate",
        json={
            "point_codes": ["H-T0-001-00"],
            "difficulty": "L1",
            "question_type": "单选",
            "count": 2,
        },
        headers=headers,
    )
    assert resp.status_code == 200, resp.text
    qids = [q["id"] for q in resp.json()]

    resp = await client.post(
        "/api/v1/papers/generate",
        json={"title": "质检流程卷", "mode": "custom", "question_ids": qids},
        headers=headers,
    )
    assert resp.status_code == 200, resp.text
    paper_id = resp.json()["id"]

    # 大模型一审：测试环境模型不可用 → failed，保持待审核
    resp = await client.post(f"/api/v1/papers/{paper_id}/llm-review", headers=headers)
    assert resp.status_code == 200, resp.text
    summary = resp.json()
    assert summary["reviewed"] == 2 and summary["failed"] == 2 and summary["approved"] == 0

    # 抽检抽样：优先标记题，含答案供核验
    resp = await client.get(
        f"/api/v1/papers/{paper_id}/spot-check-sample?n=3", headers=headers
    )
    assert resp.status_code == 200, resp.text
    sample = resp.json()
    assert 1 <= len(sample["items"]) <= 3
    assert sample["pending_count"] == 2
    assert all(item["answer"] for item in sample["items"])
    assert all(item["llm_review_status"] == "failed" for item in sample["items"])

    # 抽检通过 → 批量放行剩余待审核 AI 题
    resp = await client.post(
        f"/api/v1/papers/{paper_id}/spot-check", json={"passed": True}, headers=headers
    )
    assert resp.status_code == 200, resp.text
    assert resp.json()["approved"] == 2 and resp.json()["remaining_pending"] == 0

    resp = await client.get(f"/api/v1/papers/{paper_id}", headers=headers)
    assert all(item["review_status"] == "approved" for item in resp.json()["items"])


@pytest.mark.asyncio
async def test_points_and_textbook_tree(client):
    headers = await _register(client, "points-teacher@example.com")

    resp = await client.get("/api/v1/question/points", headers=headers)
    assert resp.status_code == 200, resp.text
    assert resp.json()["total"] == 0

    resp = await client.get("/api/v1/papers/textbook-tree", headers=headers)
    assert resp.status_code == 200, resp.text
    tree = resp.json()
    assert tree["editions"] == [] and tree["books"] == []
