"""Milvus 向量数据库 — 连接管理与语义检索。

支持两种模式:
- Lite:  嵌入式，本地文件存储，零配置（开发默认）
- Standalone: 远程服务，Docker 部署（演示模式）

核心职责:
- 管理 3 个 Collection 的生命周期（建表、建索引、加载）
- 提供语义相似度搜索接口
- 数据 upsert / delete
"""

from __future__ import annotations

import asyncio
from pathlib import Path
from typing import Any

from app.core.config import get_settings


# ── Collection Schema 常量 ────────────────────────────────

EMBEDDING_DIM = 1024  # BGE-large 输出维度

CAPABILITY_UNITS_FIELDS = [
    {"name": "id", "dtype": "INT64", "is_primary": True, "auto_id": True},
    {"name": "unit_id", "dtype": "VARCHAR", "max_length": 60},
    {"name": "code", "dtype": "VARCHAR", "max_length": 20},
    {"name": "name", "dtype": "VARCHAR", "max_length": 200},
    {"name": "course_id", "dtype": "VARCHAR", "max_length": 40},
    {"name": "domain", "dtype": "VARCHAR", "max_length": 100},
    {"name": "difficulty", "dtype": "VARCHAR", "max_length": 20},
    {"name": "typical_hours", "dtype": "FLOAT"},
    {"name": "definition_vector", "dtype": "FLOAT_VECTOR", "dim": EMBEDDING_DIM},
    {"name": "l1_vector", "dtype": "FLOAT_VECTOR", "dim": EMBEDDING_DIM},
    {"name": "l2_vector", "dtype": "FLOAT_VECTOR", "dim": EMBEDDING_DIM},
    {"name": "l3_vector", "dtype": "FLOAT_VECTOR", "dim": EMBEDDING_DIM},
    {"name": "l4_vector", "dtype": "FLOAT_VECTOR", "dim": EMBEDDING_DIM},
    {"name": "search_text", "dtype": "VARCHAR", "max_length": 4096},
]

LEARNING_CONTENTS_FIELDS = [
    {"name": "id", "dtype": "INT64", "is_primary": True, "auto_id": True},
    {"name": "content_id", "dtype": "VARCHAR", "max_length": 100},
    {"name": "title", "dtype": "VARCHAR", "max_length": 300},
    {"name": "content_type", "dtype": "VARCHAR", "max_length": 40},
    {"name": "difficulty", "dtype": "VARCHAR", "max_length": 20},
    {"name": "unit_ids", "dtype": "ARRAY", "element_type": "VARCHAR", "max_capacity": 20, "max_length": 60},
    {"name": "embedding", "dtype": "FLOAT_VECTOR", "dim": EMBEDDING_DIM},
    {"name": "search_text", "dtype": "VARCHAR", "max_length": 4096},
    {"name": "page_idx_start", "dtype": "INT64"},
    {"name": "page_idx_end", "dtype": "INT64"},
    {"name": "image_paths", "dtype": "VARCHAR", "max_length": 4096},
    {"name": "heading_path", "dtype": "VARCHAR", "max_length": 2048},
    {"name": "sheet_name", "dtype": "VARCHAR", "max_length": 300},
    {"name": "source_format", "dtype": "VARCHAR", "max_length": 20},
    {"name": "chunk_strategy", "dtype": "VARCHAR", "max_length": 40},
]

JD_SNIPPETS_FIELDS = [
    {"name": "id", "dtype": "INT64", "is_primary": True, "auto_id": True},
    {"name": "evidence_id", "dtype": "VARCHAR", "max_length": 64},
    {"name": "snippet_text", "dtype": "VARCHAR", "max_length": 2048},
    {"name": "snippet_type", "dtype": "VARCHAR", "max_length": 30},
    {"name": "embedding", "dtype": "FLOAT_VECTOR", "dim": EMBEDDING_DIM},
]

# 数学切片向量索引（M5）：知识点 / 题库 / 解题方法 / 教案环节 统一入一个 collection，用 chunk_type 区分
MATH_CHUNKS_FIELDS = [
    {"name": "id", "dtype": "INT64", "is_primary": True, "auto_id": True},
    {"name": "chunk_id", "dtype": "VARCHAR", "max_length": 80},
    {"name": "chunk_type", "dtype": "VARCHAR", "max_length": 20},
    {"name": "point_code", "dtype": "VARCHAR", "max_length": 40},
    {"name": "title", "dtype": "VARCHAR", "max_length": 300},
    {"name": "quality_flag", "dtype": "VARCHAR", "max_length": 20},
    {"name": "text", "dtype": "VARCHAR", "max_length": 16384},
    {"name": "embedding", "dtype": "FLOAT_VECTOR", "dim": EMBEDDING_DIM},
]

# HNSW 索引参数
INDEX_PARAMS = {
    "index_type": "HNSW",
    "metric_type": "COSINE",
    "params": {"M": 16, "efConstruction": 200},
}

SEARCH_PARAMS = {
    "metric_type": "COSINE",
    "params": {"ef": 64},
}


class MilvusSchemaMismatchError(RuntimeError):
    """Raised when an existing collection is older than the expected schema."""


class MilvusService:
    """Milvus 连接与向量检索服务。"""

    def __init__(self) -> None:
        settings = get_settings()
        self.mode: str = settings.milvus_mode
        self.host: str = settings.milvus_host
        self.port: int = settings.milvus_port
        self.lite_path: str = settings.milvus_lite_path
        self._client: Any | None = None
        self._data_type: Any | None = None

    @property
    def client(self) -> Any:
        if self._client is None:
            raise RuntimeError("Milvus 未连接，请先调用 connect()")
        return self._client

    # ── 生命周期 ────────────────────────────────────────

    async def connect(self) -> None:
        """建立 Milvus 连接（Lite 或 Standalone）。"""
        try:
            from pymilvus import DataType, MilvusClient
        except ModuleNotFoundError as exc:
            raise RuntimeError(
                "Milvus 功能需要安装 pymilvus；"
                "请使用 backend/.venv 安装后端完整依赖。"
            ) from exc

        self._data_type = DataType
        if self.mode == "lite":
            lite_path = self.lite_path or str(
                Path.home() / ".cache" / "skillforge" / "milvus_data.db"
            )
            Path(lite_path).parent.mkdir(parents=True, exist_ok=True)
            self._client = await asyncio.to_thread(MilvusClient, lite_path)
        else:
            self._client = await asyncio.to_thread(
                MilvusClient,
                uri=f"http://{self.host}:{self.port}",
            )

    async def disconnect(self) -> None:
        if self._client:
            self._client.close()
            self._client = None

    # ── Collection 管理 ──────────────────────────────────

    async def ensure_collections(self) -> None:
        """确保所有 Collection 存在、有索引、已加载。幂等操作。"""
        await self._ensure_collection(
            name="capability_units",
            fields=CAPABILITY_UNITS_FIELDS,
            description="能力单元向量索引",
            index_field="definition_vector",
        )
        await self._ensure_collection(
            name="learning_contents",
            fields=LEARNING_CONTENTS_FIELDS,
            description="学习内容向量索引",
            index_field="embedding",
        )
        await self._ensure_collection(
            name="jd_snippets",
            fields=JD_SNIPPETS_FIELDS,
            description="JD 解析中间产物",
            index_field="embedding",
        )
        await self._ensure_collection(
            name="math_chunks",
            fields=MATH_CHUNKS_FIELDS,
            description="数学切片向量索引（知识点/题库/方法/教案环节）",
            index_field="embedding",
        )

    async def _ensure_collection(
        self,
        name: str,
        fields: list[dict],
        description: str,
        index_field: str,
    ) -> None:
        if self.client.has_collection(name):
            self._assert_collection_schema_compatible(name, fields)
            self.client.load_collection(name)
            return

        # Build schema with all fields
        schema = self.client.create_schema(
            auto_id=True,
            enable_dynamic_field=False,
            description=description,
        )
        for f in fields:
            f = dict(f)  # copy to avoid mutating constants
            dtype_name = str(f.pop("dtype"))
            if self._data_type is None:
                raise RuntimeError("Milvus 未连接，无法解析 Collection schema")
            datatype = getattr(self._data_type, dtype_name)
            element_type_name = f.get("element_type")
            if element_type_name is not None:
                f["element_type"] = getattr(
                    self._data_type,
                    str(element_type_name),
                )
            schema.add_field(
                field_name=f.pop("name"),
                datatype=datatype,
                **f,
            )

        # Create collection with schema and index params
        index_params = self.client.prepare_index_params()
        index_params.add_index(
            field_name=index_field,
            index_type=INDEX_PARAMS["index_type"],
            metric_type=INDEX_PARAMS["metric_type"],
            params=INDEX_PARAMS["params"],
        )

        self.client.create_collection(
            collection_name=name,
            schema=schema,
            index_params=index_params,
        )

    async def recreate_learning_contents(self) -> None:
        """Drop and recreate only the learning_contents collection."""
        if self.client.has_collection("learning_contents"):
            self.client.drop_collection(collection_name="learning_contents")
        await self._ensure_collection(
            name="learning_contents",
            fields=LEARNING_CONTENTS_FIELDS,
            description="学习内容向量索引",
            index_field="embedding",
        )

    # ── 语义检索 ────────────────────────────────────────

    async def search_similar_units(
        self,
        query_vector: list[float],
        *,
        top_k: int = 5,
        filter_by_course: str | None = None,
        filter_by_domain: str | None = None,
        target_level: int | None = None,
    ) -> list[dict[str, Any]]:
        """
        给定查询向量，返回语义最相近的能力单元。

        Args:
            query_vector: BGE 查询向量（1024 维）
            top_k: 返回数量
            filter_by_course: 按课程范围过滤
            filter_by_domain: 按能力域过滤
            target_level: 指定检索等级向量字段（1-4），None 则用 definition_vector
        """
        if target_level is not None and 1 <= target_level <= 4:
            anns_field = f"l{target_level}_vector"
        else:
            anns_field = "definition_vector"

        filter_expr = self._build_filter(
            course_id=filter_by_course,
            domain=filter_by_domain,
        )

        results = self.client.search(
            collection_name="capability_units",
            data=[query_vector],
            anns_field=anns_field,
            search_params=SEARCH_PARAMS,
            limit=top_k,
            filter=filter_expr if filter_expr else None,
            output_fields=[
                "unit_id", "code", "name", "course_id",
                "domain", "difficulty", "typical_hours",
            ],
        )

        return self._flatten_results(results)

    async def search_similar_content(
        self,
        query_vector: list[float],
        *,
        top_k: int = 10,
        filter_by_type: str | None = None,
    ) -> list[dict[str, Any]]:
        """学习内容推荐检索。"""
        filter_parts = []
        if filter_by_type:
            filter_parts.append(f'content_type == "{filter_by_type}"')
        filter_expr = " && ".join(filter_parts) if filter_parts else None

        results = self.client.search(
            collection_name="learning_contents",
            data=[query_vector],
            anns_field="embedding",
            search_params=SEARCH_PARAMS,
            limit=top_k,
            filter=filter_expr,
            output_fields=[
                "content_id",
                "title",
                "content_type",
                "difficulty",
                "unit_ids",
                "page_idx_start",
                "page_idx_end",
                "image_paths",
                "heading_path",
                "sheet_name",
                "source_format",
                "chunk_strategy",
            ],
        )

        return self._flatten_results(results)

    async def search_similar_jd_snippets(
        self,
        query_vector: list[float],
        *,
        top_k: int = 5,
    ) -> list[dict[str, Any]]:
        """岗位 JD 证据片段语义检索。"""
        results = self.client.search(
            collection_name="jd_snippets",
            data=[query_vector],
            anns_field="embedding",
            search_params=SEARCH_PARAMS,
            limit=top_k,
            output_fields=["evidence_id", "snippet_text", "snippet_type"],
        )

        return self._flatten_results(results)

    # ── 数学切片向量索引（M5） ────────────────────────────

    async def ensure_math_chunks(self) -> None:
        await self._ensure_collection(
            name="math_chunks",
            fields=MATH_CHUNKS_FIELDS,
            description="数学切片向量索引（知识点/题库/方法/教案环节）",
            index_field="embedding",
        )

    async def recreate_math_chunks(self) -> None:
        if self.client.has_collection("math_chunks"):
            self.client.drop_collection(collection_name="math_chunks")
        await self.ensure_math_chunks()

    async def upsert_math_chunks(self, data: list[dict[str, Any]], batch_size: int = 200) -> int:
        """批量写入数学切片向量（按 chunk_id 先删后插，幂等）。"""
        if not data:
            return 0
        chunk_ids = [d["chunk_id"] for d in data if d.get("chunk_id")]
        for i in range(0, len(chunk_ids), batch_size):
            part = chunk_ids[i : i + batch_size]
            ids_str = ", ".join(f'"{cid}"' for cid in part)
            self.client.delete(collection_name="math_chunks", filter=f"chunk_id in [{ids_str}]")
        for i in range(0, len(data), batch_size):
            self.client.insert(collection_name="math_chunks", data=data[i : i + batch_size])
        return len(data)

    async def search_math_chunks(
        self,
        query_vector: list[float],
        *,
        top_k: int = 10,
        chunk_types: list[str] | None = None,
        include_needs_review: bool = False,
    ) -> list[dict[str, Any]]:
        """数学切片语义检索。默认只返回 quality_flag=ok 的切片。"""
        parts: list[str] = []
        if not include_needs_review:
            parts.append('quality_flag == "ok"')
        if chunk_types:
            types_str = ", ".join(f'"{t}"' for t in chunk_types)
            parts.append(f"chunk_type in [{types_str}]")
        filter_expr = " && ".join(parts) if parts else None

        results = self.client.search(
            collection_name="math_chunks",
            data=[query_vector],
            anns_field="embedding",
            search_params=SEARCH_PARAMS,
            limit=top_k,
            filter=filter_expr,
            output_fields=[
                "chunk_id", "chunk_type", "point_code", "title", "quality_flag", "text",
            ],
        )
        return self._flatten_results(results)

    # ── 数据写入 ────────────────────────────────────────

    async def upsert_capability_units(
        self, data: list[dict[str, Any]]
    ) -> None:
        """批量插入/更新能力单元向量（先删后插）。"""
        if not data:
            return

        unit_ids = [d.get("unit_id") for d in data if d.get("unit_id")]
        if unit_ids:
            ids_str = ", ".join(f'"{uid}"' for uid in unit_ids)
            self.client.delete(
                collection_name="capability_units",
                filter=f"unit_id in [{ids_str}]",
            )

        self.client.insert(
            collection_name="capability_units",
            data=data,
        )

    async def upsert_learning_contents(
        self, data: list[dict[str, Any]]
    ) -> None:
        """批量插入/更新学习内容向量。"""
        if not data:
            return

        data = [self._with_learning_content_defaults(item) for item in data]

        content_ids = [d.get("content_id") for d in data if d.get("content_id")]
        if content_ids:
            ids_str = ", ".join(f'"{cid}"' for cid in content_ids)
            self.client.delete(
                collection_name="learning_contents",
                filter=f"content_id in [{ids_str}]",
            )

        self.client.insert(
            collection_name="learning_contents",
            data=data,
        )

    # ── 辅助 ────────────────────────────────────────────

    def _build_filter(
        self,
        course_id: str | None,
        domain: str | None,
    ) -> str | None:
        parts: list[str] = []
        if course_id:
            parts.append(f'course_id == "{course_id}"')
        if domain:
            parts.append(f'domain == "{domain}"')
        return " && ".join(parts) if parts else None

    def _assert_collection_schema_compatible(
        self,
        name: str,
        expected_fields: list[dict[str, Any]],
    ) -> None:
        if name != "learning_contents":
            return

        actual_fields = self._collection_field_names(name)
        required_fields = {field["name"] for field in expected_fields}
        missing_fields = sorted(required_fields - actual_fields)
        if not missing_fields:
            return

        missing = ", ".join(missing_fields)
        raise MilvusSchemaMismatchError(
            "Milvus collection 'learning_contents' is missing required fields: "
            f"{missing}. Run scripts/rebuild_source_rag.ps1 to recreate this "
            "collection and rebuild knowledge/source RAG records."
        )

    def _collection_field_names(self, name: str) -> set[str]:
        description = self.client.describe_collection(collection_name=name)
        return self._extract_field_names_from_description(description)

    @staticmethod
    def _extract_field_names_from_description(description: Any) -> set[str]:
        if not isinstance(description, dict):
            return set()

        fields = description.get("fields")
        schema = description.get("schema")
        if fields is None and isinstance(schema, dict):
            fields = schema.get("fields")
        if fields is None:
            return set()

        field_names: set[str] = set()
        for field in fields:
            if isinstance(field, dict):
                name = field.get("name") or field.get("field_name")
            else:
                name = getattr(field, "name", None)
            if name:
                field_names.add(str(name))
        return field_names

    @staticmethod
    def _with_learning_content_defaults(item: dict[str, Any]) -> dict[str, Any]:
        row = dict(item)
        row.setdefault("page_idx_start", -1)
        row.setdefault("page_idx_end", -1)
        row.setdefault("image_paths", "[]")
        row.setdefault("heading_path", "[]")
        row.setdefault("sheet_name", "")
        row.setdefault("source_format", "")
        row.setdefault("chunk_strategy", "")
        return row

    @staticmethod
    def _flatten_results(results: list) -> list[dict[str, Any]]:
        """展平 Milvus 返回的多层嵌套结果。"""
        if not results or not results[0]:
            return []
        return [
            {
                **{k: v for k, v in hit.get("entity", {}).items()},
                "score": round(hit.get("distance", 0.0), 4),
            }
            for hit in results[0]
        ]
