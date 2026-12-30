from __future__ import annotations

from datetime import datetime, timezone
from datetime import timedelta
import logging

from sqlalchemy import text, update
from sqlalchemy.exc import IntegrityError, SQLAlchemyError
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import Settings, get_settings
from app.core.errors import AuthenticationError, ConflictError, DatabaseError
from app.core.security import (
    TokenError,
    create_token,
    decode_token,
    hash_password,
    verify_password,
)
from app.models import User, UserActivityLog
from app.repositories import UserRepository
from app.schemas import LoginRequest, RegisterRequest, TokenResponse


_DUMMY_PASSWORD_HASH = hash_password("dummy-password-for-timing-only")
logger = logging.getLogger(__name__)


def _repair_username(username: str | None, email: str) -> str:
    """用户名乱码（全为问号 / Unicode 替换符）或为空时，兜底用邮箱前缀，避免显示乱码。"""
    raw = (username or "").strip()
    cleaned = raw.replace("?", "").replace("\ufffd", "").strip()
    if not raw or not cleaned:
        prefix = email.split("@", 1)[0]
        return prefix or "教师"
    return raw


def _is_email_unique_violation(exc: IntegrityError) -> bool:
    pending: list[object] = [exc.orig]
    seen: set[int] = set()

    while pending and len(seen) < 8:
        current = pending.pop()
        if current is None or id(current) in seen:
            continue
        seen.add(id(current))

        diagnostic = getattr(current, "diag", None)
        constraint_names = (
            getattr(current, "constraint_name", None),
            getattr(diagnostic, "constraint_name", None),
        )
        if "ix_users_email" in constraint_names:
            return True

        pending.extend(
            nested
            for nested in (
                getattr(current, "orig", None),
                getattr(current, "__cause__", None),
                getattr(current, "__context__", None),
            )
            if nested is not None
        )

    return "unique constraint failed: users.email" in str(exc.orig).lower()


class AuthService:
    def __init__(self, session: AsyncSession, settings: Settings | None = None) -> None:
        self.session = session
        self.settings = settings or get_settings()
        self.users = UserRepository(session)

    @staticmethod
    def normalize_email(email: str) -> str:
        return email.strip().lower()

    def issue_tokens(self, user: User) -> TokenResponse:
        return TokenResponse(
            access_token=create_token(
                user.id,
                "access",
                timedelta(minutes=self.settings.access_token_minutes),
            ),
            refresh_token=create_token(
                user.id,
                "refresh",
                timedelta(days=self.settings.refresh_token_days),
                refresh_version=user.refresh_token_version,
            ),
            user=user,
        )

    async def register(self, data: RegisterRequest) -> TokenResponse:
        email = self.normalize_email(str(data.email))
        try:
            existing_user = await self.users.get_by_email(email)
        except SQLAlchemyError as exc:
            await self._rollback_database_error("register precheck", exc)
            raise DatabaseError() from exc
        if existing_user:
            raise ConflictError("email_conflict", "Email is already registered")

        user = User(
            email=email,
            username=_repair_username(data.username, email),
            password_hash=hash_password(data.password),
            role=data.role,
        )
        try:
            await self.users.add(user)
            await self.session.flush()
            # Record registration activity log
            reg_log = UserActivityLog(
                user_id=user.id,
                event_name="user_registered",
            )
            self.session.add(reg_log)
            await self.session.commit()
        except IntegrityError as exc:
            await self._rollback_database_error("register", exc)
            if _is_email_unique_violation(exc):
                raise ConflictError(
                    "email_conflict", "Email is already registered"
                ) from exc
            raise DatabaseError() from exc
        except SQLAlchemyError as exc:
            await self._rollback_database_error("register", exc)
            raise DatabaseError() from exc
        return self.issue_tokens(user)

    async def login(self, data: LoginRequest) -> TokenResponse:
        try:
            user = await self.users.get_by_email(
                self.normalize_email(str(data.email))
            )
        except SQLAlchemyError as exc:
            await self._rollback_database_error("login", exc)
            raise DatabaseError() from exc
        password_hash = user.password_hash if user else _DUMMY_PASSWORD_HASH
        valid = verify_password(data.password, password_hash)
        if user is None or not valid:
            raise AuthenticationError(
                "invalid_credentials", "Invalid email or password"
            )
        if user.disabled:
            raise AuthenticationError("account_disabled", "Account is disabled")
        # Update login and activity timestamps using raw SQL to avoid ORM issues with SQLite
        now = datetime.utcnow().isoformat()
        await self.session.execute(
            text("UPDATE users SET last_login_at = :now, last_active_at = :now WHERE LOWER(REPLACE(id, '-', '')) = :uid"),
            {"now": now, "uid": user.id.hex}
        )
        await self.session.flush()
        await self.session.commit()
        return self.issue_tokens(user)

    async def refresh(self, refresh_token: str) -> TokenResponse:
        try:
            claims = decode_token(refresh_token, "refresh")
        except TokenError as exc:
            raise AuthenticationError() from exc
        assert claims.refresh_version is not None
        # decode_token 已将 sub 解析为 uuid.UUID，直接使用，不能再次 UUID() 包装
        user_id = claims.subject

        try:
            logger.info("refresh: querying user %s", str(user_id))
            # 兼容两种 UUID 存储格式：CHAR(32) 无连字符 hex 及带连字符文本，
            # 去掉连字符后与 user_id.hex 比较，用户侧无需知道底层存储格式
            result = await self.session.execute(
                text(
                    "SELECT id, email, username, profile_completed, role, refresh_token_version, disabled "
                    "FROM users WHERE LOWER(REPLACE(id, '-', '')) = :uid"
                ),
                {"uid": user_id.hex},
            )
            row = result.fetchone()
            logger.info("refresh: row=%s", row)
            if row is None:
                raise AuthenticationError()
            # 已禁用账号一律拒绝刷新
            if bool(row[6]):
                raise AuthenticationError("account_disabled", "Account is disabled")
            # refresh token 版本必须与数据库一致（禁用/重置密码会递增版本吊销旧 token）
            if row[5] != claims.refresh_version:
                raise AuthenticationError("refresh_token_revoked", "Refresh token is no longer valid")

            from app.models import User
            user = User(
                id=row[0],
                email=row[1],
                username=row[2],
                profile_completed=bool(row[3]),
                role=row[4],
                refresh_token_version=row[5],
                disabled=bool(row[6]),
            )
            logger.info("refresh: user created, committing")
            await self.session.commit()
            logger.info("refresh: committed successfully")
        except AuthenticationError:
            raise
        except SQLAlchemyError as exc:
            await self._rollback_database_error("refresh", exc)
            raise DatabaseError() from exc
        return self.issue_tokens(user)

    async def _rollback_database_error(
        self, operation: str, exc: SQLAlchemyError
    ) -> None:
        logger.error(
            "Database operation failed during %s (%s)",
            operation,
            type(exc).__name__,
        )
        try:
            await self.session.rollback()
        except SQLAlchemyError as rollback_exc:
            logger.error(
                "Database rollback failed during %s (%s)",
                operation,
                type(rollback_exc).__name__,
            )
