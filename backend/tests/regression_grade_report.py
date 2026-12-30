"""教师端「学情分析」学生成绩分析 Excel 报表导出回归测试（自包含，不依赖 pytest）。

运行方式（在 backend 目录下）：
    python tests/regression_grade_report.py
"""

from __future__ import annotations

import io
import os
import sys
from types import SimpleNamespace

BACKEND_DIR = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, BACKEND_DIR)

from fastapi import FastAPI  # noqa: E402
from fastapi.testclient import TestClient  # noqa: E402
from openpyxl import load_workbook  # noqa: E402

from app.api.dependencies import get_current_user, get_db  # noqa: E402
from app.api.v1.analytics import router  # noqa: E402
from app.core.errors import ApplicationError, application_error_handler  # noqa: E402

app = FastAPI()
app.add_exception_handler(ApplicationError, application_error_handler)
app.include_router(router, prefix="/api/v1")
app.dependency_overrides[get_db] = lambda: None
app.dependency_overrides[get_current_user] = lambda: SimpleNamespace(
    id="00000000-0000-0000-0000-000000000001", role="teacher"
)
client = TestClient(app)


def test_export() -> None:
    resp = client.get("/api/v1/analytics/grade-report.xlsx?student_count=45&seed=20261229")
    assert resp.status_code == 200, resp.text
    assert resp.headers["content-type"].startswith("application/vnd.openxmlformats-officedocument.spreadsheetml.sheet")
    assert "grade_report.xlsx" in resp.headers["content-disposition"]
    assert "filename*=UTF-8''" in resp.headers["content-disposition"]

    wb = load_workbook(io.BytesIO(resp.content))
    assert wb.sheetnames == ["成绩录入", "排名表", "统计分析", "学生画像", "班级对比"]
    assert wb["成绩录入"].max_row == 48  # 表头 + 45 人 + 空行 + 注释
    assert wb["成绩录入"]["A46"].value == "20260145"
    assert str(wb["成绩录入"]["T2"].value).startswith("=SUM(")
    assert str(wb["学生画像"]["S2"].value).startswith("=R2&")
    assert all(ws.freeze_panes == "B2" for ws in wb)
    assert all(ws.auto_filter.ref for ws in wb)
    assert sum(len(ws._charts) for ws in wb) == 5
    assert sum(len(ws.conditional_formatting) for ws in wb) == 27
    formulas = sum(
        1 for ws in wb for row in ws.iter_rows()
        for c in row if isinstance(c.value, str) and c.value.startswith("=")
    )
    assert formulas == 45 * 50 + 312  # 2562
    print(f"OK: 5 sheets, {formulas} formulas, 5 charts, 27 conditional formats, {len(resp.content)} bytes")


def test_role_guard() -> None:
    app.dependency_overrides[get_current_user] = lambda: SimpleNamespace(
        id="00000000-0000-0000-0000-000000000002", role="student"
    )
    resp = client.get("/api/v1/analytics/grade-report.xlsx")
    assert resp.status_code == 409
    assert resp.json()["detail"]["code"] == "teacher_required"
    print("OK: student role rejected with 409 teacher_required")


if __name__ == "__main__":
    test_export()
    test_role_guard()
