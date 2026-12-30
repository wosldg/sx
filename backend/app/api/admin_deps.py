from __future__ import annotations

import logging
from typing import Annotated

from fastapi import Depends, HTTPException, status

from app.api.dependencies import CurrentUser
from app.models import User

logger = logging.getLogger(__name__)


async def get_current_admin_user(user: CurrentUser) -> User:
    if user.role != "admin":
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Admin access required",
        )
    return user


AdminUser = Annotated[User, Depends(get_current_admin_user)]


async def get_current_teacher_user(user: CurrentUser) -> User:
    if user.role not in ("teacher", "admin"):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Teacher or admin access required",
        )
    return user


TeacherUser = Annotated[User, Depends(get_current_teacher_user)]
