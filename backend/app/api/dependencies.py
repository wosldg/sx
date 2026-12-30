from __future__ import annotations

import logging
from typing import Annotated, Optional, TYPE_CHECKING

from fastapi import Depends
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.exc import SQLAlchemyError

from app.core.database import get_db
from app.core.errors import AuthenticationError, DatabaseError, ForbiddenError
from app.core.security import TokenError, decode_token
from app.models import User
from app.repositories import UserRepository


logger = logging.getLogger(__name__)
bearer_scheme = HTTPBearer(auto_error=False)
if TYPE_CHECKING:
    from app.models import User as UserModel
else:
    UserModel = User

SessionDependency = Annotated[AsyncSession, Depends(get_db)]


async def get_current_user(
    session: SessionDependency,
    credentials: HTTPAuthorizationCredentials | None = Depends(bearer_scheme),
) -> UserModel:
    if credentials is None or credentials.scheme.lower() != "bearer":
        logger.warning("get_current_user: no credentials or non-bearer scheme, credentials=%r", credentials)
        raise AuthenticationError()
    try:
        claims = decode_token(credentials.credentials, "access")
    except TokenError as exc:
        logger.warning("get_current_user: token decode failed: %s, token_preview=%s", exc, credentials.credentials[:50] if credentials else "None")
        raise AuthenticationError() from exc
    logger.info("get_current_user: user_id=%s", claims.subject)
    try:
        user = await UserRepository(session).get_by_id(claims.subject)
    except SQLAlchemyError as exc:
        logger.error(
            "Database operation failed while loading current user (%s)",
            type(exc).__name__,
        )
        try:
            await session.rollback()
        except SQLAlchemyError as rollback_exc:
            logger.error(
                "Database rollback failed while loading current user (%s)",
                type(rollback_exc).__name__,
            )
        raise DatabaseError() from exc
    if user is None:
        raise AuthenticationError()
    if user.disabled:
        raise AuthenticationError("account_disabled", "Account is disabled")
    return user


CurrentUser = Annotated[UserModel, Depends(get_current_user)]


async def require_teacher(current_user: CurrentUser) -> UserModel:
    """仅教师 / 管理员可访问（用于试卷管理等教师端接口）。"""
    if current_user.role not in ("teacher", "admin"):
        raise ForbiddenError("teacher_required", "仅教师可执行该操作")
    return current_user


TeacherUser = Annotated[UserModel, Depends(require_teacher)]


async def get_optional_current_user(
    session: SessionDependency,
    credentials: HTTPAuthorizationCredentials | None = Depends(bearer_scheme),
) -> Optional[UserModel]:
    if credentials is None:
        return None
    if credentials.scheme.lower() != "bearer":
        logger.warning("get_optional_current_user: non-bearer scheme")
        raise AuthenticationError()
    try:
        claims = decode_token(credentials.credentials, "access")
    except TokenError as exc:
        raise AuthenticationError() from exc
    try:
        user = await UserRepository(session).get_by_id(claims.subject)
    except SQLAlchemyError as exc:
        logger.error(
            "Database operation failed while loading optional current user (%s)",
            type(exc).__name__,
        )
        try:
            await session.rollback()
        except SQLAlchemyError as rollback_exc:
            logger.error(
                "Database rollback failed while loading optional current user (%s)",
                type(rollback_exc).__name__,
            )
        raise DatabaseError() from exc
    if user is None:
        raise AuthenticationError()
    if user.disabled:
        raise AuthenticationError("account_disabled", "Account is disabled")
    return user


OptionalCurrentUser = Annotated[Optional[UserModel], Depends(get_optional_current_user)]
