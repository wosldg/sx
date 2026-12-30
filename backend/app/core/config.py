from __future__ import annotations

from functools import lru_cache
from pathlib import Path

from pydantic import Field, computed_field
from pydantic_settings import BaseSettings, SettingsConfigDict

_ENV_FILE = Path(__file__).resolve().parent.parent.parent / ".env"


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_file=str(_ENV_FILE), extra="ignore")

    app_name: str = "skillforge-api"
    environment: str = "development"
    database_url: str = "sqlite+aiosqlite:///./storage/app.db"
    jwt_secret: str = Field(min_length=32)
    jwt_algorithm: str = "HS256"
    access_token_minutes: int = 15
    refresh_token_days: int = 7
    frontend_origin: str = "http://localhost:3000"
    frontend_extra_origins: str = (
        "http://127.0.0.1:3000,http://192.168.2.173:3000"
    )
    llm_base_url: str = "http://110.53.52.47:8030/v1"
    llm_api_key: str = ""
    deepseek_api_key: str = ""
    deepseek_base_url: str = "https://api.deepseek.com/v1"
    deepseek_vision_model: str = "deepseek-flash"  # 支持图片输入的视觉模型
    llm_model: str = "deepseek-chat"
    llm_enable_thinking: bool = False
    llm_reasoning_effort: str = "high"

    # 可灵 AI 视频生成（可灵开放平台，AK/SK 生成 JWT 鉴权）
    kling_base_url: str = "https://api-beijing.klingai.com"
    kling_access_key: str = ""
    kling_secret_key: str = ""
    kling_model: str = "kling-v2-master"
    kling_mode: str = "std"
    kling_duration: str = "5"
    kling_aspect_ratio: str = "16:9"

    # OpenMAIC interactive classroom service
    # Local dev: http://localhost:3001
    # Docker: http://wqnm-openmaic-new:3000 (container name on learning-network)
    openmaic_base_url: str = "http://wqnm-openmaic-new:3000"
    openmaic_public_base_url: str = ""  # 空 = 沿用 base_url；用于把 127.0.0.1:3001 改写成公网地址
    openmaic_timeout_seconds: float = 20.0

    # MinerU
    mineru_base_url: str = "https://mineru.net"
    mineru_api_token: str = ""
    mineru_model_version: str = "vlm"
    mineru_poll_interval_seconds: float = 5.0
    mineru_poll_timeout_seconds: float = 600.0
    mineru_batch_size: int = 20

    # MinIO / S3-compatible object storage
    minio_endpoint: str = "localhost:9000"
    minio_access_key: str = "skillforge"
    minio_secret_key: str = "skillforge-secret"
    minio_secure: bool = False
    minio_bucket_raw: str = "skillforge-raw"
    minio_bucket_parsed: str = "skillforge-parsed"
    minio_bucket_cleaned: str = "skillforge-cleaned"

    # Milvus
    milvus_mode: str = "lite"  # "lite" | "standalone"
    milvus_host: str = "localhost"
    milvus_port: int = 19530
    milvus_lite_path: str = ""  # empty = auto-use ~/.cache/skillforge/milvus_data.db

    # Embedding
    embedding_model: str = "BAAI/bge-large-zh-v1.5"
    # 启动时是否后台预热 embedding 模型（首次会下载 ~1.3GB，粗版默认关闭）
    embedding_warmup: bool = False

    # Neo4j
    neo4j_uri: str = "bolt://localhost:7687"
    neo4j_user: str = "neo4j"
    neo4j_password: str = "your-password"

    @computed_field
    @property
    def frontend_origins(self) -> list[str]:
        origins = [self.frontend_origin, *self.frontend_extra_origins.split(",")]
        return list(dict.fromkeys(origin.strip() for origin in origins if origin.strip()))


@lru_cache
def get_settings() -> Settings:
    return Settings()
