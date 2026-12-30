from __future__ import annotations

from fastapi import Request
from fastapi.responses import JSONResponse
from slowapi.errors import RateLimitExceeded


class ApplicationError(Exception):
    def __init__(self, status_code: int, code: str, message: str) -> None:
        self.status_code = status_code
        self.code = code
        self.message = message
        super().__init__(message)


class BadRequestError(ApplicationError):
    def __init__(self, code: str, message: str) -> None:
        super().__init__(400, code, message)


class ConflictError(ApplicationError):
    def __init__(self, code: str, message: str) -> None:
        super().__init__(409, code, message)


class AuthenticationError(ApplicationError):
    def __init__(
        self,
        code: str = "authentication_required",
        message: str = "Could not authenticate",
    ) -> None:
        super().__init__(401, code, message)


class ForbiddenError(ApplicationError):
    def __init__(self, code: str, message: str) -> None:
        super().__init__(403, code, message)


class NotFoundError(ApplicationError):
    def __init__(self, code: str, message: str) -> None:
        super().__init__(404, code, message)


class ForbiddenError(ApplicationError):
    def __init__(self, code: str = "forbidden", message: str = "无权执行该操作") -> None:
        super().__init__(403, code, message)


class DatabaseError(ApplicationError):
    def __init__(self) -> None:
        super().__init__(500, "database_error", "Unable to complete request")


async def application_error_handler(
    request: Request, exc: ApplicationError
) -> JSONResponse:
    del request
    headers = {"WWW-Authenticate": "Bearer"} if exc.status_code == 401 else None
    return JSONResponse(
        status_code=exc.status_code,
        content={"detail": {"code": exc.code, "message": exc.message}},
        headers=headers,
    )


async def rate_limit_error_handler(
    request: Request, exc: RateLimitExceeded
) -> JSONResponse:
    del request, exc
    return JSONResponse(
        status_code=429,
        content={
            "detail": {
                "code": "rate_limit_exceeded",
                "message": "Too many requests",
            }
        },
    )
