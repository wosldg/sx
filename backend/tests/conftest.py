import os

import pytest
from httpx import ASGITransport, AsyncClient
from sqlalchemy.ext.asyncio import async_sessionmaker, create_async_engine


os.environ["DATABASE_URL"] = "sqlite+aiosqlite:///./test.db"
os.environ["JWT_SECRET"] = "test-secret-that-is-at-least-32-characters"
os.environ["LLM_API_KEY"] = "test-llm-api-key"
os.environ["ENVIRONMENT"] = "test"


@pytest.fixture
async def db_session_factory():
    from app.models import Base

    engine = create_async_engine("sqlite+aiosqlite:///:memory:")
    async with engine.begin() as connection:
        await connection.run_sync(Base.metadata.create_all)
    factory = async_sessionmaker(engine, expire_on_commit=False)
    try:
        yield factory
    finally:
        await engine.dispose()


@pytest.fixture
async def client(db_session_factory):
    from app.core.database import get_db
    from app.main import app, limiter

    async def override_get_db():
        async with db_session_factory() as session:
            yield session

    app.dependency_overrides[get_db] = override_get_db
    limiter.reset()
    async with AsyncClient(
        transport=ASGITransport(app=app),
        base_url="http://testserver",
    ) as test_client:
        yield test_client
    limiter.reset()
    app.dependency_overrides.clear()


@pytest.fixture
def rate_limit_enabled():
    from app.main import limiter

    previous = limiter.enabled
    limiter.reset()
    limiter.enabled = True
    try:
        yield
    finally:
        limiter.reset()
        limiter.enabled = previous
