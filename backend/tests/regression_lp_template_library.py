"""教案模板库 + 教案生成扩展字段 回归测试（自包含，不依赖 pytest）。

运行方式（在 backend 目录下）：
    python tests/regression_lp_template_library.py

使用进程内 httpx.ASGITransport 打真实端点，走独立测试库，不污染 dev 库，
不调用真实 LLM（ENVIRONMENT=test 时 _call_llm 默认返回 None 走模板回退；
需要校验 prompt 注入时 monkeypatch 捕获 prompt）。
"""

from __future__ import annotations

import json
import os
import sys
import uuid
from datetime import timedelta

# 必须在导入 app 之前设置，确保走测试环境与独立测试库
os.environ["ENVIRONMENT"] = "test"
os.environ["DATABASE_URL"] = "sqlite+aiosqlite:///./storage/test_lp_templates.db"
os.environ.setdefault("JWT_SECRET", "test-secret-key-with-at-least-32-characters-xxxx")

BACKEND_DIR = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, BACKEND_DIR)

import asyncio  # noqa: E402

import httpx  # noqa: E402
from sqlalchemy import create_engine, delete  # noqa: E402
from sqlalchemy.ext.asyncio import async_sessionmaker, create_async_engine  # noqa: E402
from sqlalchemy.orm import Session  # noqa: E402

import app.core.database as dbmod  # noqa: E402
import app.models  # noqa: E402  注册全部模型到 Base.metadata
from app.core.config import get_settings  # noqa: E402
# 注意：必须在 import app.models 之后，否则 `app` 名会被包模块覆盖
from app.main import app  # noqa: E402  FastAPI 实例
from app.core.security import create_token, hash_password  # noqa: E402
from app.models.base import Base  # noqa: E402
from app.models.classroom import SchoolClass  # noqa: E402
from app.models.lesson_plan import LessonPlan, LessonPlanTemplate  # noqa: E402
from app.models.user import User  # noqa: E402
from app.services import lesson_plan_service  # noqa: E402

get_settings.cache_clear()

TEST_DB_PATH = os.path.join(BACKEND_DIR, "storage", "test_lp_templates.db")
TEST_DB_URL = "sqlite:///" + TEST_DB_PATH.replace("\\", "/")
TEST_DB_ASYNC_URL = "sqlite+aiosqlite:///" + TEST_DB_PATH.replace("\\", "/")

T1 = uuid.uuid4()
T2 = uuid.uuid4()
ADMIN = uuid.uuid4()
CLS = uuid.uuid4()

PASS = 0
FAIL = 0


def check(name: str, cond: bool, detail: str = "") -> None:
    global PASS, FAIL
    if cond:
        PASS += 1
        print(f"  [PASS] {name}")
    else:
        FAIL += 1
        print(f"  [FAIL] {name} {detail}")


def setup_db():
    """建独立测试库表结构，并接管 app 的数据库会话。"""
    if os.path.exists(TEST_DB_PATH):
        os.remove(TEST_DB_PATH)
    sync_eng = create_engine(TEST_DB_URL, connect_args={"check_same_thread": False})
    Base.metadata.create_all(sync_eng)
    aeng = create_async_engine(TEST_DB_ASYNC_URL, connect_args={"check_same_thread": False})
    dbmod._async_engine = aeng
    dbmod._async_session = async_sessionmaker(aeng, expire_on_commit=False)
    dbmod._initialized = True
    dbmod._sync_engine = sync_eng
    return sync_eng


def seed(sync_eng) -> None:
    with Session(sync_eng) as s:
        s.execute(delete(LessonPlanTemplate))
        s.execute(delete(LessonPlan))
        s.execute(delete(SchoolClass))
        s.execute(delete(User))
        s.commit()
        rows = [
            User(id=T1, email="t1@test.com", username="t1",
                 password_hash=hash_password("x"), role="teacher",
                 disabled=False, refresh_token_version=0, profile_completed=True),
            User(id=T2, email="t2@test.com", username="t2",
                 password_hash=hash_password("x"), role="teacher",
                 disabled=False, refresh_token_version=0, profile_completed=True),
            User(id=ADMIN, email="admin@test.com", username="admin",
                 password_hash=hash_password("x"), role="admin",
                 disabled=False, refresh_token_version=0, profile_completed=True),
        ]
        s.add_all(rows)
        s.add(SchoolClass(id=CLS, name="测试班", teacher_id=T1, description="回归测试班"))
        s.commit()


def token(user_id: uuid.UUID) -> str:
    return create_token(user_id, "access", timedelta(hours=1))


def headers(user_id: uuid.UUID) -> dict:
    return {"Authorization": f"Bearer {token(user_id)}"}


async def main() -> None:
    sync_eng = setup_db()
    seed(sync_eng)

    transport = httpx.ASGITransport(app=app)
    async with httpx.AsyncClient(transport=transport, base_url="http://test") as client:
        # 1) 未登录访问模板库 -> 401
        r = await client.get("/api/v1/lesson-plans/template-library")
        check("未登录访问模板库返回 401", r.status_code == 401, f"got {r.status_code}")

        # 2) 教师访问模板库 -> 200，含 15 个内置，0 个上传
        r = await client.get("/api/v1/lesson-plans/template-library", headers=headers(T1))
        check("教师访问模板库返回 200", r.status_code == 200, f"got {r.status_code}")
        body = r.json()
        check("模板库含 15 个内置模板", body.get("builtin_count") == 15,
              f"got {body.get('builtin_count')}")
        check("模板库初始上传数为 0", body.get("upload_count") == 0,
              f"got {body.get('upload_count')}")
        check("内置模板 can_delete 为 False",
              all(not i["can_delete"] for i in body["items"] if i["is_builtin"]),
              "存在可删除的内置模板")

        # 3) 上传 .md 模板，校验章节解析
        md_content = (
            "# 第一章 集合与函数概念\n"
            "## 1.1 集合的概念\n"
            "这里是正文，不应被识别为标题。\n"
            "## 1.2 集合间的基本关系\n"
            "# 第二章 函数概念与基本初等函数\n"
        )
        r = await client.post(
            "/api/v1/lesson-plans/template-library/upload",
            headers=headers(T1),
            files={"file": ("学校教案模板.md", md_content.encode("utf-8"), "text/markdown")},
            data={"description": "测试用md模板"},
        )
        check("上传 .md 返回 200", r.status_code == 200, f"got {r.status_code} {r.text[:120]}")
        md_item = r.json()
        md_id = md_item.get("id")
        titles = [c["title"] for c in md_item.get("chapters", [])]
        check("md 解析出 4 个章节", len(md_item.get("chapters", [])) == 4,
              f"got {md_item.get('chapters')}")
        check("md 章节标题正确",
              "第一章 集合与函数概念" in titles and "1.2 集合间的基本关系" in titles,
              f"got {titles}")
        check("上传者 can_delete=True", md_item.get("can_delete") is True)
        check("上传格式记录为 md", md_item.get("format") == "md")

        # 4) 列表含刚上传模板
        r = await client.get("/api/v1/lesson-plans/template-library", headers=headers(T1))
        body = r.json()
        check("列表上传数变为 1", body.get("upload_count") == 1,
              f"got {body.get('upload_count')}")
        check("列表中上传模板 can_delete=True（本人视角）",
              any(i["id"] == md_id and i["can_delete"] for i in body["items"]))
        # 他人视角 can_delete=False
        r2 = await client.get("/api/v1/lesson-plans/template-library", headers=headers(T2))
        check("他人视角下他人模板 can_delete=False",
              all(not i["can_delete"] for i in r2.json()["items"] if not i["is_builtin"]))

        # 5) 上传 .docx（带 Heading 样式），校验章节解析
        try:
            import io
            from docx import Document
            doc = Document()
            doc.add_heading("第一章 运动的描述", level=1)
            doc.add_paragraph("正文段落")
            doc.add_heading("1.1 质点 参考系", level=2)
            doc.add_heading("第二章 匀变速直线运动", level=1)
            buf = io.BytesIO()
            doc.save(buf)
            docx_bytes = buf.getvalue()
            r = await client.post(
                "/api/v1/lesson-plans/template-library/upload",
                headers=headers(T1),
                files={"file": ("物理模板.docx", docx_bytes,
                                "application/vnd.openxmlformats-officedocument.wordprocessingml.document")},
            )
            check("上传 .docx 返回 200", r.status_code == 200, f"got {r.status_code} {r.text[:120]}")
            docx_chapters = r.json().get("chapters", [])
            docx_titles = [c["title"] for c in docx_chapters]
            check("docx 解析出 3 个章节", len(docx_chapters) == 3,
                  f"got {docx_chapters}")
            check("docx 标题样式识别正确",
                  "第一章 运动的描述" in docx_titles and "1.1 质点 参考系" in docx_titles,
                  f"got {docx_titles}")
        except Exception as e:  # pragma: no cover
            check("docx 上传与解析", False, f"异常 {e!r}")

        # 6) 上传不允许的格式 .pdf -> 400
        r = await client.post(
            "/api/v1/lesson-plans/template-library/upload",
            headers=headers(T1),
            files={"file": ("bad.pdf", b"%PDF-1.4 fake", "application/pdf")},
        )
        check("上传 .pdf 返回 400", r.status_code == 400, f"got {r.status_code}")

        # 7) 删除权限：他人删 -> 403
        r = await client.delete(f"/api/v1/lesson-plans/template-library/{md_id}", headers=headers(T2))
        check("他人删除上传模板返回 403", r.status_code == 403, f"got {r.status_code}")

        # 8) 删除内置模板 -> 403
        r = await client.delete("/api/v1/lesson-plans/template-library/lesson-type:新授课",
                                headers=headers(T1))
        check("删除内置模板返回 403", r.status_code == 403, f"got {r.status_code}")

        # 9) 删除不存在 -> 404
        r = await client.delete(f"/api/v1/lesson-plans/template-library/{uuid.uuid4()}",
                                headers=headers(T1))
        check("删除不存在模板返回 404", r.status_code == 404, f"got {r.status_code}")

        # 10) 本人删除上传模板 -> 200，列表上传数归零
        r = await client.delete(f"/api/v1/lesson-plans/template-library/{md_id}", headers=headers(T1))
        check("本人删除上传模板返回 200", r.status_code == 200, f"got {r.status_code}")
        r = await client.get("/api/v1/lesson-plans/template-library", headers=headers(T1))
        body = r.json()
        check("删除 md 后上传数剩 1（docx 仍在）", body.get("upload_count") == 1,
              f"got {body.get('upload_count')}")
        check("被删模板已不在列表中", all(i["id"] != md_id for i in body["items"]))

        # 11) 生成：不传新字段 -> 向后兼容，content 不含新字段
        r = await client.post(
            "/api/v1/lesson-plans/generate",
            headers=headers(T1),
            json={"topic": "函数的单调性", "lesson_type": "新授课"},
        )
        check("生成（无新字段）返回 200", r.status_code == 200,
              f"got {r.status_code} {r.text[:160]}")
        content = r.json().get("content", {})
        check("向后兼容：content 不含 class_hours", "class_hours" not in content,
              f"got keys {list(content.keys())}")
        check("向后兼容：content 不含 template", "template" not in content)
        full_text = r.json().get("full_text") or ""
        check("向后兼容：full_text 无生成参数段", "生成参数" not in full_text)
        # 新字段：即使不传扩展字段，生成结果也补齐文档视图字段
        check("新字段：content 含 teaching_methods", bool(content.get("teaching_methods")),
              f"got keys {list(content.keys())}")
        check("新字段：content 含 board_design", bool(content.get("board_design")))
        check("新字段：content 含 reflection", bool(content.get("reflection")))
        proc = content.get("process") or []
        check("新字段：process 每项含 teacher_activity",
              bool(proc) and all("teacher_activity" in p for p in proc),
              f"got {proc}")
        check("新字段：process 每项含 student_activity",
              bool(proc) and all("student_activity" in p for p in proc))
        check("新字段：process 每项含 design_intent",
              bool(proc) and all("design_intent" in p for p in proc))
        check("full_text 含教学方法段", "教学方法" in full_text)
        check("full_text 含教学过程表格头",
              "教师活动" in full_text and "设计意图" in full_text)
        check("full_text 含板书设计段", "板书设计" in full_text)
        check("full_text 含教学反思段", "教学反思" in full_text)
        # 内容质量：教学目标 3 条、具体可测、无空泛套话
        objs = content.get("objectives") or []
        check("内容质量：objectives 恰好 3 条", len(objs) == 3, f"got {objs}")
        check("内容质量：目标无空泛套话",
              not any(("理解并掌握" in o or "体会" in o) for o in objs),
              f"got {objs}")
        check("内容质量：目标具体可测（含行为动词）", any("能" in o for o in objs))
        # 内容质量：各环节教师活动/设计意图互不重复（禁用统一套话）
        ta = [p.get("teacher_activity", "") for p in proc]
        di = [p.get("design_intent", "") for p in proc]
        check("内容质量：各环节教师活动互不重复",
              len(proc) >= 2 and len(set(ta)) == len(ta), f"got {ta}")
        check("内容质量：各环节设计意图互不重复",
              len(set(di)) == len(di), f"got {di}")
        # 内容质量：板书结构化、反思结合重难点写实
        bd = content.get("board_design") or ""
        check("内容质量：板书含知识结构", "知识结构" in bd, f"got {bd}")
        check("内容质量：板书含易错提醒", "易错提醒" in bd)
        rf = content.get("reflection") or ""
        check("内容质量：反思提及课题", "函数的单调性" in rf, f"got {rf}")
        check("内容质量：反思含改进措施",
              ("改进" in rf or "强化" in rf or "辅导" in rf), f"got {rf}")

        # 12) 生成：带新字段 + template_id + class_id，monkeypatch 抓 prompt 校验注入
        # 先上传一个有章节的模板供 template_id 引用
        r = await client.post(
            "/api/v1/lesson-plans/template-library/upload",
            headers=headers(T1),
            files={"file": ("unit.md", "# 第一章 引入\n## 1.1 问题情境\n# 第二章 探究\n".encode("utf-8"), "text/markdown")},
        )
        tpl_id = r.json()["id"]

        captured: dict = {}

        async def fake_call_llm(prompt, *args, **kwargs):
            captured["prompt"] = prompt
            return json.dumps({
                "objectives": ["理解概念"],
                "key_points": ["重点A"],
                "difficult_points": ["难点B"],
                "process": [{"stage": "导入", "duration": "5", "content": "..."}],
                "examples": ["例1"],
                "exercises": ["练1"],
                "homework": "习题1",
            }, ensure_ascii=False)

        original = lesson_plan_service._call_llm
        lesson_plan_service._call_llm = fake_call_llm
        try:
            r = await client.post(
                "/api/v1/lesson-plans/generate",
                headers=headers(T1),
                json={
                    "topic": "函数的单调性",
                    "lesson_type": "新授课",
                    "class_hours": 2,
                    "knowledge_points": ["单调性定义", "单调区间求解"],
                    "class_level_description": "实验班，基础较好，可适当拔高",
                    "template_id": tpl_id,
                    "class_id": str(CLS),
                },
            )
            check("生成（带新字段）返回 200", r.status_code == 200,
                  f"got {r.status_code} {r.text[:200]}")
            gen_body = r.json()
            content = gen_body.get("content", {})
            check("content 保存 class_hours", content.get("class_hours") == 2,
                  f"got {content.get('class_hours')}")
            check("content 保存 knowledge_points",
                  content.get("knowledge_points") == ["单调性定义", "单调区间求解"],
                  f"got {content.get('knowledge_points')}")
            check("content 保存 class_level_description",
                  content.get("class_level_description") == "实验班，基础较好，可适当拔高")
            check("content 保存 template 引用",
                  content.get("template", {}).get("id") == tpl_id,
                  f"got {content.get('template')}")
            check("content 保存 class_context（班级学情）",
                  "class_context" in content, f"got keys {list(content.keys())}")
            full_text = gen_body.get("full_text") or ""
            check("full_text 含生成参数段", "生成参数" in full_text)
            check("full_text 含课时数", "课时数：2" in full_text)
            check("full_text 含知识点", "单调区间求解" in full_text)
            check("full_text 含参考模板", "参考模板" in full_text)
            # prompt 注入校验
            p = captured.get("prompt", "")
            check("prompt 注入课时数", "课时数：2 课时" in p)
            check("prompt 注入知识点", "单调性定义" in p and "单调区间求解" in p)
            check("prompt 注入班级层次描述", "实验班，基础较好" in p)
            check("prompt 注入模板章节", "第一章 引入" in p and "1.1 问题情境" in p)
            check("prompt 注入班级学情", "班级学情" in p)
            # prompt 内容质量约束已注入
            check("prompt 含内容质量要求", "内容质量硬性要求" in p)
            check("prompt 要求核心素养目标", "核心素养" in p)
            check("prompt 禁止空泛套话", "严禁" in p)
            # 兜底：fake LLM 返回的 process 不含新字段，应被 enrich 补齐
            check("兜底：LLM 旧结构 process 补齐 teacher_activity",
                  bool(content.get("process")) and "teacher_activity" in content["process"][0],
                  f"got {content.get('process')}")
            check("兜底：full_text 渲染设计意图列",
                  "设计意图" in (gen_body.get("full_text") or ""))
        finally:
            lesson_plan_service._call_llm = original

        # 13) 生成：template_id 不存在 -> 404
        r = await client.post(
            "/api/v1/lesson-plans/generate",
            headers=headers(T1),
            json={"topic": "x", "template_id": str(uuid.uuid4())},
        )
        check("生成无效 template_id 返回 404", r.status_code == 404,
              f"got {r.status_code}")

        # 14) 生成：引用内置 template_id（lesson-type:新授课）正常工作
        r = await client.post(
            "/api/v1/lesson-plans/generate",
            headers=headers(T1),
            json={"topic": "指数函数", "template_id": "lesson-type:新授课"},
        )
        check("生成引用内置模板返回 200", r.status_code == 200,
              f"got {r.status_code} {r.text[:120]}")
        check("content 记录内置模板引用",
              r.json().get("content", {}).get("template", {}).get("id") == "lesson-type:新授课")

        # 15) 旧教案（缺文档字段）读取时兜底补齐，不写库
        legacy_id = uuid.uuid4()
        with Session(sync_eng) as s:
            s.add(LessonPlan(
                id=legacy_id, title="旧教案·新授课教案", topic="旧课题",
                lesson_type="新授课",
                content={"objectives": ["旧目标"],
                         "process": [{"stage": "导入", "content": "旧环节内容"}]},
                full_text="# 旧课题（新授课）教案", point_codes=[], created_by=T1,
            ))
            s.commit()
        r = await client.get(f"/api/v1/lesson-plans/{legacy_id}", headers=headers(T1))
        check("旧教案读取返回 200", r.status_code == 200, f"got {r.status_code} {r.text[:120]}")
        lc = r.json().get("content", {})
        check("旧教案兜底补齐 teaching_methods", bool(lc.get("teaching_methods")),
              f"got keys {list(lc.keys())}")
        check("旧教案兜底补齐 board_design", bool(lc.get("board_design")))
        check("旧教案兜底补齐 reflection", bool(lc.get("reflection")))
        check("旧教案兜底 process 补齐 teacher_activity",
              bool(lc.get("process")) and "teacher_activity" in lc["process"][0],
              f"got {lc.get('process')}")

    # 清理测试库
    if os.path.exists(TEST_DB_PATH):
        try:
            os.remove(TEST_DB_PATH)
        except OSError:
            pass

    print(f"\n==== 结果: PASS={PASS}  FAIL={FAIL} ====")
    if FAIL:
        sys.exit(1)


if __name__ == "__main__":
    asyncio.run(main())
