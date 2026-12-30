from __future__ import annotations

import asyncio
import logging
import sys
from contextlib import asynccontextmanager

from pathlib import Path

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from fastapi.staticfiles import StaticFiles
from slowapi.errors import RateLimitExceeded

from app.api.v1.admin_knowledge import router as admin_knowledge_router
from app.api.v1.agent_tutor import router as agent_tutor_router
from app.api.v1.analytics import router as analytics_router
from app.api.v1.analytics_workbench import router as analytics_workbench_router
from app.api.v1.auth import router as auth_router
from app.api.v1.classroom import router as classroom_router
from app.api.v1.correction import notebook_router, router as correction_router
from app.api.v1.grading import router as grading_router
from app.api.v1.knowledge import router as knowledge_router
from app.api.v1.lesson_plan import router as lesson_plan_router
from app.api.v1.ocr import router as ocr_router
from app.api.v1.question import papers_router, router as question_router
from app.api.v1.rag import router as rag_router
from app.api.v1.student import router as student_router
from app.api.v1.teacher_calibration import router as teacher_calibration_router
from app.api.v1.tutor import router as tutor_router
from app.api.v1.users import router as user_admin_router
from app.api.v1.weak_points import router as weak_points_router
from app.core.config import get_settings
from app.core.errors import (
    ApplicationError,
    application_error_handler,
    rate_limit_error_handler,
)
from app.core.rate_limit import limiter
from app.services.embedding import BGELargeEmbeddingService
from app.services.milvus_client import MilvusService

logger = logging.getLogger(__name__)

settings = get_settings()

if sys.platform == "win32":
    asyncio.set_event_loop_policy(asyncio.WindowsProactorEventLoopPolicy())


@asynccontextmanager
async def lifespan(app: FastAPI):
    # ── Startup ──
    logger.info("Starting 高中数学教学辅助智能体 backend...")

    # 1. Milvus 连接 + Collection 初始化（粗版：可选能力，超时/失败自动跳过，不阻塞启动）
    milvus = None
    try:
        milvus = MilvusService()
        await asyncio.wait_for(milvus.connect(), timeout=8)
        await asyncio.wait_for(milvus.ensure_collections(), timeout=15)
        app.state.milvus = milvus
        logger.info("Milvus 已连接 (%s 模式)", settings.milvus_mode)
    except Exception as exc:
        logger.warning("Milvus 不可用，后端继续启动（向量功能暂不可用）: %s", exc)
        milvus = None
        app.state.milvus = None

    # 2. BGE-large Embedding 模型（延迟加载，首次调用时下载）
    embedder = BGELargeEmbeddingService(model_name=settings.embedding_model)
    app.state.embedder = embedder
    # 后台预热模型（首次运行会下载 ~1.3GB；粗版默认关闭，可设 EMBEDDING_WARMUP=true 开启）
    if settings.embedding_warmup:
        asyncio.create_task(_warmup_embedder(embedder))

    logger.info("高中数学教学辅助智能体 后端就绪")

    yield
    # ── Shutdown ──
    if milvus is not None:
        await milvus.disconnect()
    logger.info("高中数学教学辅助智能体 后端已关闭")


async def _warmup_embedder(embedder: BGELargeEmbeddingService) -> None:
    """后台预热 embedding 模型。"""
    try:
        logger.info("正在加载 BGE-large 模型（首次运行需下载 ~1.3GB）...")
        await embedder.embed("warmup")
        logger.info("BGE-large 模型就绪")
    except Exception:
        logger.exception("Embedding 模型加载失败")


app = FastAPI(title="高中数学教学辅助智能体 API", version="0.1.0", lifespan=lifespan)
app.state.limiter = limiter
app.add_exception_handler(RateLimitExceeded, rate_limit_error_handler)
app.add_exception_handler(ApplicationError, application_error_handler)

# CORS middleware - allow frontend origins with credentials
app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=True,
    allow_methods=["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
    allow_headers=["*"],
    max_age=3600,
)

app.include_router(auth_router, prefix="/api/v1")
app.include_router(tutor_router, prefix="/api/v1")
app.include_router(knowledge_router, prefix="/api/v1")
app.include_router(admin_knowledge_router, prefix="/api/v1")
# 数学教学业务模块（粗版骨架）
app.include_router(question_router, prefix="/api/v1")
app.include_router(papers_router, prefix="/api/v1")
app.include_router(ocr_router, prefix="/api/v1")
app.include_router(correction_router, prefix="/api/v1")
app.include_router(notebook_router, prefix="/api/v1")
app.include_router(lesson_plan_router, prefix="/api/v1")
app.include_router(analytics_router, prefix="/api/v1")
app.include_router(analytics_workbench_router, prefix="/api/v1")
app.include_router(rag_router, prefix="/api/v1")
app.include_router(agent_tutor_router, prefix="/api/v1")
app.include_router(classroom_router, prefix="/api/v1")
app.include_router(student_router, prefix="/api/v1")
app.include_router(grading_router, prefix="/api/v1")
# 用户与权限管理 + 薄弱考点定位（新增模块）
app.include_router(user_admin_router, prefix="/api/v1")
app.include_router(weak_points_router, prefix="/api/v1")
app.include_router(teacher_calibration_router, prefix="/api/v1")

# 学生手写答案图片静态目录（/uploads/<rel_path>，与 student.py 上传目录一致：backend/storage/uploads）
_UPLOAD_ROOT = Path(__file__).resolve().parent.parent / "storage" / "uploads"
_UPLOAD_ROOT.mkdir(parents=True, exist_ok=True)
app.mount("/uploads", StaticFiles(directory=str(_UPLOAD_ROOT)), name="uploads")


@app.get("/api/v1/health")
async def health() -> dict[str, str]:
    return {"status": "ok", "service": settings.app_name}
