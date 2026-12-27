from __future__ import annotations

from dataclasses import dataclass
from datetime import datetime, timedelta, timezone
from pathlib import Path
from typing import Literal
from uuid import UUID, uuid4

import asyncio
import re
    
import jwt
from pwdlib import PasswordHash
from pwdlib.exceptions import PwdlibError

from app.core.config import get_settings


_password_hash = PasswordHash.recommended()
_TOKEN_TYPES = frozenset({"access", "refresh"})


class TokenError(ValueError):
    pass


@dataclass(frozen=True)
class TokenClaims:
    subject: UUID
    token_type: str
    refresh_version: int | None = None


def hash_password(plain: str) -> str:
    return _password_hash.hash(plain)


def verify_password(plain: str, encoded: str) -> bool:
    try:
        return _password_hash.verify(plain, encoded)
    except PwdlibError:
        return False


def create_token(
    subject: UUID,
    token_type: Literal["access", "refresh"] | str,
    lifetime: timedelta,
    refresh_version: int | None = None,
) -> str:
    if token_type not in _TOKEN_TYPES:
        raise ValueError("invalid token type")
    if token_type == "refresh":
        if (
            not isinstance(refresh_version, int)
            or isinstance(refresh_version, bool)
            or refresh_version < 0
        ):
            raise ValueError("refresh token requires a valid version")
    elif refresh_version is not None:
        raise ValueError("access token cannot have a refresh version")

    now = datetime.now(timezone.utc)
    settings = get_settings()
    payload = {
        "sub": str(subject),
        "type": token_type,
        "iat": now,
        "exp": now + lifetime,
        "jti": str(uuid4()),
    }
    if token_type == "refresh":
        payload["rv"] = refresh_version
    return jwt.encode(
        payload,
        settings.jwt_secret,
        algorithm=settings.jwt_algorithm,
    )


def decode_token(token: str, expected_type: str) -> TokenClaims:
    settings = get_settings()
    try:
        payload = jwt.decode(
            token,
            settings.jwt_secret,
            algorithms=[settings.jwt_algorithm],
            options={"require": ["sub", "type", "iat", "exp"]},
        )
        token_type = payload["type"]
        if token_type not in _TOKEN_TYPES or token_type != expected_type:
            raise ValueError
        subject_claim = payload["sub"]
        if not isinstance(subject_claim, str):
            raise ValueError
        subject = UUID(subject_claim)
        refresh_version = payload.get("rv")
        if token_type == "refresh":
            if (
                not isinstance(refresh_version, int)
                or isinstance(refresh_version, bool)
                or refresh_version < 0
            ):
                raise ValueError
        elif refresh_version is not None:
            raise ValueError
    except (jwt.PyJWTError, KeyError, TypeError, ValueError) as exc:
        raise TokenError("invalid token") from exc

    return TokenClaims(
        subject=subject,
        token_type=token_type,
        refresh_version=refresh_version,
    )


_FORBIDDEN_PATH_PATTERNS = [
    r"\.\.",
    r"^/",
    r"^[A-Za-z]:",
    r"\\",
    r"^~",
    r"\.env",
    r"\.git/",
    r"\.ssh/",
    r"\.aws/",
]

_FORBIDDEN_HIDDEN_PREFIXES = [".", "_"]
_ALLOWED_PROJECT_HIDDEN_FILES = {
    ".gitignore",
    ".dockerignore",
    "__init__.py",
    "__main__.py",
}


def safe_join_workspace(workspace_root: Path, file_path: str) -> Path:
    if not file_path or not file_path.strip():
        raise ValueError("路径不能为空")

    original = file_path
    for pattern in _FORBIDDEN_PATH_PATTERNS:
        if re.search(pattern, original):
            raise ValueError(f"路径包含禁止模式: {pattern}")

    parts = Path(original).parts
    for part in parts:
        if part in _ALLOWED_PROJECT_HIDDEN_FILES:
            continue
        for prefix in _FORBIDDEN_HIDDEN_PREFIXES:
            if part.startswith(prefix) and part not in ("__pycache__",):
                raise ValueError(f"路径包含隐藏前缀: {part}")

    joined = (workspace_root / original).resolve()
    workspace_resolved = workspace_root.resolve()
    try:
        joined.relative_to(workspace_resolved)
    except ValueError as exc:
        raise ValueError(
            f"路径越界: {original} -> {joined}，不在工作区 {workspace_resolved} 内"
        ) from exc

    if len(str(joined)) > 512:
        raise ValueError("路径过长")

    return joined


_SAFE_COMMAND_PATTERNS = [
    r"^python\s+[\w/.\-]+\.py(\s+.*)?$",
    r"^python3?\s+[\w/.\-]+\.py(\s+.*)?$",
    r"^python\s+-m\s+[\w.]+(\s+.*)?$",
    r"^python3?\s+-m\s+[\w.]+(\s+.*)?$",
    r"^pytest(\s+.*)?$",
    r"^python\s+-m\s+pytest(\s+.*)?$",
    r"^pip\s+install\s+.*$",
    r"^pip3?\s+install\s+.*$",
    r"^python\s+-m\s+pip\s+install\s+.*$",
    r"^ls(\s+.*)?$",
    r"^cat\s+[\w/.\-]+$",
    r"^head\s+.*$",
    r"^tail\s+.*$",
    r"^wc\s+.*$",
    r"^find\s+\.\s+.*$",
    r"^tree(\s+.*)?$",
    r"^which\s+[\w]+$",
    r"^pwd$",
    r"^env$",
    r"^echo\s+.*$",
    r"^uname(\s+.*)?$",
    r"^curl\s+-[sSIL]+\s+https?://.*$",
    r"^wget\s+--spider\s+https?://.*$",
    r"^python\s+--version$",
    r"^python3?\s+--version$",
    r"^pip\s+--version$",
    r"^pip\s+list(\s+.*)?$",
    r"^node\s+--version$",
    r"^npm\s+--version$",
    r"^npm\s+--cache\s+/tmp/npm-cache\s+install(\s+.*)?$",
    r"^npm\s+--cache\s+/tmp/npm-cache\s+run\s+(dev|build|test)$",
    r"^\(\s*npm\s+--cache\s+/tmp/npm-cache\s+run\s+dev\s+>\s+/tmp/npm-dev\.log\s+2>&1\s*&\s*echo\s+.*\)$",
    r"^npm\s+install(\s+.*)?$",
    r"^npm\s+run\s+(dev|build|test)$",
    r"^git\s+--version$",
    r"^git\s+status(\s+.*)?$",
    r"^git\s+log(\s+.*)?$",
    r"^git\s+diff(\s+.*)?$",
    r"^git\s+branch(\s+.*)?$",
    r"^make\s+[\w]+$",
    r"^npm\s+test(\s+.*)?$",
    r"^npm\s+run\s+[\w:]+(\s+.*)?$",
    r"^npm\s+install(\s+.*)?$",
    r"^yarn\s+test(\s+.*)?$",
    r"^yarn\s+install(\s+.*)?$",
]

_DANGEROUS_COMMAND_PATTERNS = [
    r"rm\s+(-rf?|--recursive)",
    r">\s*/dev/",
    r"mkfs\.",
    r"dd\s+if=",
    r"chmod\s+777",
    r"chown\s+root",
    r"wget\s+(?!.*--spider)",
    r"curl\s+(?!.*-[sSIL])",
    r"nc\s",
    r"telnet\s",
    r"ssh\s",
    r"scp\s",
    r"sudo\s",
    r"su\s",
    r"passwd",
    r"reboot",
    r"shutdown",
    r"systemctl",
    r"kill\s+-9",
    r"docker\s",
    r"kubectl\s",
    r"eval\s",
    r"exec\s",
    r"source\s",
    r"\.\s+/",
    r"&\s*&",
    r"\|\s*sh",
    r"\|\s*bash",
    r"`[^`]+`",
    r"\$\([^)]+\)",
    r";\s*\w",
    r"&&\s*\w",
    r"\|\|\s*\w",
    r">\s*\S",
    r"<\s*\S",
    r"\\x[0-9a-fA-F]{2}",
]


def validate_command(command: str) -> tuple[bool, str]:
    if not command or not command.strip():
        return False, "命令不能为空"

    cmd = command.strip()
    # This exact wrapper is generated by the API for the approved Vite dev
    # server. It backgrounds only npm run dev and writes to a fixed temp log.
    if re.fullmatch(r"\(\s*npm\s+--cache\s+/tmp/npm-cache\s+run\s+dev\s+>\s+/tmp/npm-dev\.log\s+2>&1\s*&\s*echo\s+'dev server started; URL: http://localhost:5173; log: /tmp/npm-dev\.log'\s*\)", cmd):
        return True, ""
    if len(cmd) > 500:
        return False, "命令过长（最大 500 字符）"

    for pattern in _DANGEROUS_COMMAND_PATTERNS:
        if re.search(pattern, cmd, re.IGNORECASE):
            return False, f"命令包含危险操作: {pattern}"

    for pattern in _SAFE_COMMAND_PATTERNS:
        if re.match(pattern, cmd, re.IGNORECASE):
            return True, ""

    return False, f"命令不在安全白名单中: {cmd.split()[0] if cmd.split() else cmd[:30]}"


_TOKEN_PATTERNS = [
    (r"ghp_[a-zA-Z0-9]{36}", "ghp_***"),
    (r"github_pat_[a-zA-Z0-9_]{20,}", "github_pat_***"),
    (r"gho_[a-zA-Z0-9]{36}", "gho_***"),
    (r"Bearer\s+[a-zA-Z0-9\-._~+/]+=*", "Bearer ***"),
    (r"token[=:]\s*[a-zA-Z0-9\-._~+/]+=*", "token=***"),
    (r"password[=:]\s*\S+", "password=***"),
    (r"secret[=:]\s*\S+", "secret=***"),
    (r"api_key[=:]\s*\S+", "api_key=***"),
    (
        r"-----BEGIN\s+(RSA|OPENSSH|EC)\s+PRIVATE\s+KEY-----[\s\S]*?-----END\s+\1\s+PRIVATE\s+KEY-----",
        "***PRIVATE_KEY***",
    ),
    (r"ssh-rsa\s+[A-Za-z0-9+/=]+", "ssh-rsa ***"),
    (r"ssh-ed25519\s+[A-Za-z0-9+/=]+", "ssh-ed25519 ***"),
]


def sanitize_output(text: str) -> str:
    for pattern, replacement in _TOKEN_PATTERNS:
        text = re.sub(pattern, replacement, text, flags=re.IGNORECASE)
    return text


_MAX_CONCURRENT_CONTAINERS = 10
_active_containers: dict[str, int] = {}
_lock = asyncio.Lock()


async def acquire_container_slot(user_id: str) -> bool:
    async with _lock:
        total = sum(_active_containers.values())
        if total >= _MAX_CONCURRENT_CONTAINERS:
            return False
        _active_containers[user_id] = _active_containers.get(user_id, 0) + 1
        return True


async def release_container_slot(user_id: str) -> None:
    async with _lock:
        if user_id in _active_containers:
            _active_containers[user_id] -= 1
            if _active_containers[user_id] <= 0:
                del _active_containers[user_id]
