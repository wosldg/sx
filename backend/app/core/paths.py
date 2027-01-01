"""运行路径解析：同时兼容源码运行与 PyInstaller 冻结 exe。

冻结后的目录约定（_MEIPASS 为 PyInstaller 解包目录）：
- _MEIPASS/frontend_out/            前端静态导出（只读）
- _MEIPASS/ml/weights/...           模型权重（只读）
- _MEIPASS/newdata/chunks/...       知识切片（只读）
- _MEIPASS/lesson_plan_templates/   教案模板（只读）
- _MEIPASS/knowledge/               考点考情表（只读）
- _MEIPASS/data/1/评分要点.md        评分要点（只读）
- _MEIPASS/models_cache/            本地模型缓存（只读种子）
- _MEIPASS/storage/app.db           种子数据库（只读）
- <exe 所在目录>/data/              可写数据目录（app.db、uploads、milvus_data.db、可选 .env）
"""

from __future__ import annotations

import os
import sys
from pathlib import Path


def is_frozen() -> bool:
    return bool(getattr(sys, "frozen", False))


def _meipass() -> Path:
    return Path(getattr(sys, "_MEIPASS", Path(sys.executable).resolve().parent))


def bundle_root() -> Path:
    """源码运行时为 backend/ 目录；冻结时为 _MEIPASS。"""
    if is_frozen():
        return _meipass()
    return Path(__file__).resolve().parents[2]


def project_root() -> Path:
    """仓库根目录（ml/、newdata/、lesson_plan_templates/ 所在处）。"""
    if is_frozen():
        return _meipass()
    return bundle_root().parent


def workspace_root() -> Path:
    """原始工作区根（knowledge/、data/ 所在处）；冻结时为 _MEIPASS。"""
    if is_frozen():
        return _meipass()
    # backend/app/core/paths.py -> sx-project
    return Path(__file__).resolve().parents[5]


def data_dir() -> Path:
    """可写数据目录：冻结时默认 <exe 目录>/data，可用 SKILLFORGE_DATA_DIR 覆盖；源码运行时为 backend/。"""
    override = os.environ.get("SKILLFORGE_DATA_DIR")
    if override:
        return Path(override)
    if is_frozen():
        return Path(sys.executable).resolve().parent / "data"
    return bundle_root()


def storage_dir() -> Path:
    return data_dir() / "storage"


def uploads_dir() -> Path:
    return storage_dir() / "uploads"


def frontend_dist() -> Path:
    """前端静态导出目录；不存在时返回空路径。"""
    override = os.environ.get("FRONTEND_DIST")
    if override:
        return Path(override)
    candidate = bundle_root() / "frontend_out"
    if candidate.exists():
        return candidate
    # 源码运行：frontend/out
    return project_root() / "frontend" / "out"


def model_cache_dir() -> Path:
    """本地 Embedding 模型缓存目录。"""
    override = os.environ.get("SKILLFORGE_MODEL_DIR")
    if override:
        return Path(override)
    if is_frozen():
        bundled = _meipass() / "models_cache"
        if bundled.exists():
            return bundled
    return Path.home() / ".cache" / "skillforge" / "models"
