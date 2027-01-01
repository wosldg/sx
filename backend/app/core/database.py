from __future__ import annotations

import logging
from collections.abc import AsyncIterator
from threading import Thread

from sqlalchemy import create_engine
from sqlalchemy.ext.asyncio import (
    AsyncEngine,
    AsyncSession,
    async_sessionmaker,
    create_async_engine,
)

from app.core.config import get_settings
from app.models.base import Base

logger = logging.getLogger("db_init")

_settings = None
_async_engine = None
_async_session = None
_sync_engine = None
_initialized = False


def _init_once():
    """Initialize DB engine - works for both SQLite and PostgreSQL."""
    global _settings, _async_engine, _async_session, _sync_engine, _initialized
    if _initialized:
        return
    try:
        _settings = get_settings()
        db_url = _settings.database_url

        if db_url.startswith("postgresql"):
            # PostgreSQL path
            _sync_engine = create_engine(db_url.replace("+asyncpg", ""), pool_pre_ping=True)
            _async_engine = create_async_engine(db_url, pool_pre_ping=True)
            _async_session = async_sessionmaker(_async_engine, expire_on_commit=False)

            # Create all tables
            from sqlalchemy import inspect
            insp = inspect(_sync_engine)
            tables = insp.get_table_names()
            if "users" not in tables:
                Base.metadata.create_all(_sync_engine)
                logger.info("PostgreSQL tables created (%d tables)", len(insp.get_table_names()))
            else:
                logger.info("PostgreSQL tables exist (%d tables)", len(tables))
        else:
            # SQLite path - simplified
            from app.core.paths import storage_dir

            storage_dir().mkdir(parents=True, exist_ok=True)

            # 确保使用正确的异步驱动
            if "+aiosqlite" not in db_url:
                db_url = db_url.replace("sqlite:///", "sqlite+aiosqlite:///", 1)

            _sync_engine = create_engine(
                db_url.replace("+aiosqlite", ""),
                pool_pre_ping=True,
                connect_args={"check_same_thread": False},
            )
            _async_engine = create_async_engine(db_url, pool_pre_ping=True)
            _async_session = async_sessionmaker(_async_engine, expire_on_commit=False)

            # SQLite: just create tables
            Base.metadata.create_all(_sync_engine)
            logger.info("SQLite tables created/verified")

        logger.info("Database engine initialized")
        _initialized = True
    except Exception as e:
        logger.error("Database initialization failed: %s", e, exc_info=True)


def create_database_engine(database_url: str | None = None) -> AsyncEngine:
    _init_once()
    return _async_engine


# 不在后台线程初始化，改为懒加载
# _thread = Thread(target=_init_once, daemon=True)
# _thread.start()


async def get_db() -> AsyncIterator[AsyncSession]:
    _init_once()
    async with _async_session() as session:
        yield session


def get_session_factory():
    """返回全局 async_sessionmaker，供后台异步任务自行创建会话。"""
    _init_once()
    return _async_session
