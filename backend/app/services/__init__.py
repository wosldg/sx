from __future__ import annotations

__all__ = ["AuthService"]


def __getattr__(name: str):
    if name == "AuthService":
        from app.services.auth import AuthService

        return AuthService
    raise AttributeError(name)
