"""通用 API 响应模型（移植自 tutor 智能辅导多智能体模块）。"""

from __future__ import annotations

from typing import Any, Optional

from pydantic import BaseModel


class ApiResponse(BaseModel):
    success: bool = True
    message: str = ""
    data: Any = None
    error_code: Optional[str] = None
