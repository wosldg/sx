from __future__ import annotations

import logging

from fastapi import APIRouter, Request, status

from app.api.dependencies import CurrentUser, SessionDependency
from app.schemas import (
    LoginRequest,
    RefreshRequest,
    RegisterRequest,
    TokenResponse,
    UserResponse,
)
from app.services import AuthService

logger = logging.getLogger("auth_api")

router = APIRouter(prefix="/auth", tags=["auth"])


@router.post(
    "/register", response_model=TokenResponse, status_code=status.HTTP_201_CREATED
)
async def register(
    request: Request,
    data: RegisterRequest,
    session: SessionDependency,
) -> TokenResponse:
    del request
    try:
        return await AuthService(session).register(data)
    except Exception as exc:
        logger.error("Register error: %s", exc, exc_info=True)
        raise


@router.post("/login", response_model=TokenResponse)
async def login(
    request: Request,
    data: LoginRequest,
    session: SessionDependency,
) -> TokenResponse:
    del request
    try:
        return await AuthService(session).login(data)
    except Exception as exc:
        logger.error("Login error: %s", exc, exc_info=True)
        raise


@router.post("/refresh", response_model=TokenResponse)
async def refresh(
    request: Request,
    data: RefreshRequest,
    session: SessionDependency,
) -> TokenResponse:
    del request
    try:
        result = await AuthService(session).refresh(data.refresh_token)
        return result
    except Exception as exc:
        import traceback
        traceback.print_exc()
        raise


@router.get("/me", response_model=UserResponse)
async def me(current_user: CurrentUser) -> UserResponse:
    return UserResponse.model_validate(current_user)
