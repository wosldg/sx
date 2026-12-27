from __future__ import annotations

from sqlalchemy import JSON
from sqlalchemy.dialects.postgresql import JSONB

# SQLite 走 JSON（TEXT 存储），PostgreSQL 走 JSONB
json_type = JSON().with_variant(JSONB(), "postgresql")
