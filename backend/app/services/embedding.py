"""BGE-large-zh-v1.5 Embedding 服务。

通过 ModelScope 下载模型，sentence-transformers 加载推理。
文档端 embedding 不带前缀，查询端带 BGE 指令前缀。
所有推理通过 asyncio.to_thread 避免阻塞事件循环。
"""

from __future__ import annotations

import asyncio
from pathlib import Path
from typing import Any

from app.core.paths import model_cache_dir


class BGELargeEmbeddingService:
    """
    BGE-large-zh-v1.5 本地 Embedding 服务。

    模型信息:
    - HuggingFace/ModelScope ID: BAAI/bge-large-zh-v1.5
    - 维度: 1024
    - 大小: ~1.3GB（首次下载后缓存本地）
    - 特点: 中文优化，支持中英双语检索

    BGE 模型检索约定:
    - 文档端 (embed / batch_embed): 不加 prefix
    - 查询端 (embed_query): 必须加 prefix
      "为这个句子生成表示以用于检索相关文章："

    如果查询不加 prefix，检索精度下降 3-5 个百分点。
    """

    MODEL_ID: str = "BAAI/bge-large-zh-v1.5"
    CACHE_DIR: Path = model_cache_dir()
    QUERY_PREFIX: str = "为这个句子生成表示以用于检索相关文章："

    def __init__(self, model_name: str | None = None) -> None:
        self.model_name: str = model_name or self.MODEL_ID
        self._model: Any | None = None
        self._model_path: str | None = None

    @property
    def dimension(self) -> int:
        return 1024

    # ── 模型加载 ──────────────────────────────────────

    async def _ensure_model(self) -> Any:
        """延迟加载模型。首次调用时下载并加载，后续从内存复用。"""
        if self._model is not None:
            return self._model

        try:
            from sentence_transformers import SentenceTransformer
        except ModuleNotFoundError as exc:
            raise RuntimeError(
                "Embedding 功能需要安装 sentence-transformers；"
                "请使用 backend/.venv 安装后端完整依赖。"
            ) from exc

        model_path = await self._download_model()
        self._model = await asyncio.to_thread(
            SentenceTransformer, model_path
        )
        return self._model

    def _find_local_model(self) -> str | None:
        """优先使用本地缓存/内置的模型快照，避免离线环境下访问 ModelScope。"""
        snapshots = (
            self.CACHE_DIR
            / "models"
            / self.MODEL_ID.replace("/", "--")
            / "snapshots"
        )
        if snapshots.is_dir():
            for candidate in sorted(snapshots.iterdir(), reverse=True):
                if (candidate / "config.json").is_file() and (
                    (candidate / "pytorch_model.bin").is_file()
                    or (candidate / "model.safetensors").is_file()
                ):
                    return str(candidate)
        return None

    async def _download_model(self) -> str:
        """通过 ModelScope 下载模型到本地缓存目录。"""
        if self._model_path and Path(self._model_path).exists():
            return self._model_path

        local = self._find_local_model()
        if local is not None:
            self._model_path = local
            return self._model_path

        from modelscope import snapshot_download

        self.CACHE_DIR.mkdir(parents=True, exist_ok=True)

        self._model_path = await asyncio.to_thread(
            snapshot_download,
            model_id=self.MODEL_ID,
            cache_dir=str(self.CACHE_DIR),
            revision="master",
        )

        print(f"[Embedding] 模型已下载到: {self._model_path}")
        return self._model_path

    # ── 单条向量化 ────────────────────────────────────

    async def embed(self, text: str) -> list[float]:
        """文档向量化 — 不带 query prefix，normalize 输出。"""
        model = await self._ensure_model()
        return await asyncio.to_thread(
            lambda: model.encode(
                text,
                normalize_embeddings=True,
                show_progress_bar=False,
            ).tolist()
        )

    async def embed_query(self, text: str) -> list[float]:
        """查询向量化 — 带 BGE 指令前缀。"""
        model = await self._ensure_model()
        return await asyncio.to_thread(
            lambda: model.encode(
                self.QUERY_PREFIX + text,
                normalize_embeddings=True,
                show_progress_bar=False,
            ).tolist()
        )

    # ── 批量向量化 ────────────────────────────────────

    async def batch_embed(
        self, texts: list[str], batch_size: int = 32
    ) -> list[list[float]]:
        """批量文档向量化。"""
        if not texts:
            return []
        model = await self._ensure_model()
        return await asyncio.to_thread(
            lambda: model.encode(
                texts,
                batch_size=batch_size,
                normalize_embeddings=True,
                show_progress_bar=False,
            ).tolist()
        )

    async def batch_embed_queries(
        self, texts: list[str], batch_size: int = 32
    ) -> list[list[float]]:
        """批量查询向量化 — 带 prefix。"""
        if not texts:
            return []
        model = await self._ensure_model()
        prefixed = [self.QUERY_PREFIX + t for t in texts]
        return await asyncio.to_thread(
            lambda: model.encode(
                prefixed,
                batch_size=batch_size,
                normalize_embeddings=True,
                show_progress_bar=False,
            ).tolist()
        )
