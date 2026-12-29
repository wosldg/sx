from __future__ import annotations

import json
import logging
import re
from collections.abc import AsyncIterator
from typing import Any, Mapping, Sequence

import httpx
from openai import AsyncOpenAI
from pydantic import ValidationError

from app.ai.prompts import JSON_REPAIR_PROMPT, PROFILE_SYSTEM_PROMPT
from app.ai.schemas import ProfileTurnResult
from app.core.config import get_settings
from app.schemas.profile import ProfileData

logger = logging.getLogger(__name__)

_REPLY_KEY = '"assistant_reply"'
_REPLY_RE = re.compile(r'"assistant_reply"\s*:\s*"', re.DOTALL)


def _build_openai_client(base_url: str, api_key: str) -> AsyncOpenAI:
    """Build an AsyncOpenAI client that bypasses inherited system proxy settings.

    The local qwen endpoint is reachable directly, while inheriting the machine
    proxy can turn otherwise healthy requests into 502s. Keep the client
    deterministic by avoiding ambient proxy state here.
    """
    http_client = httpx.AsyncClient(trust_env=False)
    return AsyncOpenAI(
        base_url=base_url,
        api_key=api_key,
        http_client=http_client,
    )


class ModelResponseError(Exception):
    def __init__(self, code: str, message: str, error_type: str = "") -> None:
        self.code = code
        self.message = message
        self.error_type = error_type
        super().__init__(message)


def _classify_model_exception(exc: BaseException) -> tuple[str, str]:
    """Return safe diagnostics for an upstream model failure.

    The frontend should know whether this looks like a timeout, connection,
    auth, rate-limit, or provider-status issue, but must never receive raw
    exception text because provider errors may contain sensitive request data.
    """
    error_type = type(exc).__name__
    status_code = getattr(exc, "status_code", None)
    if status_code in (401, 403) or "Authentication" in error_type or "Permission" in error_type:
        return "auth_error", error_type
    if status_code == 404 or "NotFound" in error_type:
        return "model_or_endpoint_not_found", error_type
    if status_code == 429 or "RateLimit" in error_type:
        return "rate_limited", error_type
    if isinstance(exc, (TimeoutError, httpx.TimeoutException)) or "Timeout" in error_type:
        return "timeout", error_type
    if (
        isinstance(exc, (httpx.ConnectError, httpx.NetworkError))
        or "Connection" in error_type
        or "Connect" in error_type
    ):
        return "connection_error", error_type
    if isinstance(status_code, int) and status_code >= 500:
        return "provider_error", error_type
    return "model_service_unavailable", error_type


def parse_profile_turn(content: str) -> ProfileTurnResult:
    text = content.strip()
    fenced = re.fullmatch(
        r"```(?:json)?\s*(.*?)\s*```",
        text,
        flags=re.IGNORECASE | re.DOTALL,
    )
    if fenced:
        text = fenced.group(1).strip()
    start = text.find("{")
    end = text.rfind("}")
    if start >= 0 and end > start:
        text = text[start : end + 1]
    payload = json.loads(text)
    return ProfileTurnResult.model_validate(payload)


class _ReplyExtractor:
    """Incrementally extracts assistant_reply value from streamed JSON text."""

    def __init__(self) -> None:
        self._buffer = ""
        self._yielded = 0  # chars already yielded (in unescaped form)
        self._started = False

    def feed(self, chunk: str) -> str:
        """Feed a chunk, return the new portion of assistant_reply (unescaped)."""
        self._buffer += chunk
        if not self._started:
            m = _REPLY_RE.search(self._buffer)
            if not m:
                return ""
            self._started = True
            self._start = m.end()
        # Try to get the content between _start and the closing quote
        idx = self._start
        chars: list[str] = []
        while idx < len(self._buffer):
            ch = self._buffer[idx]
            if ch == "\\":
                nxt = self._buffer[idx + 1] if idx + 1 < len(self._buffer) else ""
                mapping = {"n": "\n", "t": "\t", '"': '"', "\\": "\\", "/": "/"}
                chars.append(mapping.get(nxt, nxt))
                if nxt:
                    idx += 2
                else:
                    idx += 1
            elif ch == '"':
                # End of string
                break
            else:
                chars.append(ch)
                idx += 1
        full_reply = "".join(chars)
        new_part = full_reply[self._yielded :]
        self._yielded = len(full_reply)
        return new_part


class ProfileAIClient:
    def __init__(
        self,
        *,
        base_url: str | None = None,
        api_key: str | None = None,
        model: str | None = None,
        client: Any | None = None,
        enable_thinking: bool | None = None,
    ) -> None:
        settings = get_settings()
        chosen_model = model or settings.llm_model
        is_deepseek = self._is_deepseek(settings.llm_base_url, chosen_model)
        resolved_base_url = base_url or (
            settings.deepseek_base_url if is_deepseek else settings.llm_base_url
        )
        resolved_api_key = (
            api_key
            or (settings.deepseek_api_key if is_deepseek else "")
            or settings.llm_api_key
        )
        self._base_url = resolved_base_url
        self._model = chosen_model
        self._is_deepseek_model = is_deepseek
        self._enable_thinking = (
            settings.llm_enable_thinking if enable_thinking is None else enable_thinking
        )
        self._reasoning_effort = settings.llm_reasoning_effort
        self._client = client or _build_openai_client(
            resolved_base_url, resolved_api_key
        )
        self._fallback_client = None
        self._fallback_model = "deepseek-v4-pro"
        if not is_deepseek and settings.deepseek_api_key:
            self._fallback_client = _build_openai_client(
                settings.deepseek_base_url, settings.deepseek_api_key
            )

    @staticmethod
    def _is_deepseek(base_url: str, model: str) -> bool:
        return "deepseek" in base_url.lower() or model.lower().startswith("deepseek-")

    def _provider_extra_kwargs(self) -> dict[str, Any]:
        if self._is_deepseek_model:
            return {}
        return {
            "extra_body": {
                "chat_template_kwargs": {"enable_thinking": self._enable_thinking}
            }
        }

    @property
    def model(self) -> str:
        return self._model

    @property
    def base_url(self) -> str:
        return self._base_url

    def _build_messages(
        self,
        existing_profile: ProfileData,
        recent_messages: Sequence[Mapping[str, str]],
    ) -> list[dict[str, str]]:
        from app.services.profile_completion import (
            evaluate_profile,
            format_missing_hint,
        )

        current_eval = evaluate_profile(existing_profile)
        missing_hint = format_missing_hint(current_eval.missing_fields)

        system_content = (
            f"{PROFILE_SYSTEM_PROMPT}\n\n"
            "当前已确认画像（必须保留）：\n"
            f"{existing_profile.model_dump_json()}\n\n"
            f"资料完成度：{current_eval.score}%\n"
            f"{missing_hint}"
        )
        return [
            {"role": "system", "content": system_content},
            *[
                {"role": item["role"], "content": item["content"]}
                for item in recent_messages[-12:]
            ],
            ]

    def _fallback_turn(self, existing_profile: ProfileData) -> ProfileTurnResult:
        from app.services.profile_completion import (
            ensure_confirmation_request_in_reply,
            evaluate_profile,
            suggest_question,
        )

        completion = evaluate_profile(existing_profile)
        if completion.ready_to_confirm:
            assistant_reply = ensure_confirmation_request_in_reply(
                "以上信息已经整理完成，请确认是否正确。"
            )
        else:
            assistant_reply = suggest_question(completion.next_field or "major")

        return ProfileTurnResult(
            assistant_reply=assistant_reply,
            extracted_profile=ProfileData(),
            missing_fields=completion.missing_fields,
            next_question=suggest_question(completion.next_field)
            if completion.next_field
            else None,
            ready_to_confirm=completion.ready_to_confirm,
        )

    async def generate_turn(
        self,
        existing_profile: ProfileData,
        recent_messages: Sequence[Mapping[str, str]],
    ) -> ProfileTurnResult:
        messages = self._build_messages(existing_profile, recent_messages)
        first_content = await self._complete(messages)
        try:
            return parse_profile_turn(first_content)
        except (json.JSONDecodeError, ValidationError, TypeError, AttributeError):
            repair_messages = [
                *messages,
                {"role": "assistant", "content": first_content},
                {"role": "user", "content": JSON_REPAIR_PROMPT},
            ]
            second_content = await self._complete(repair_messages)
            try:
                return parse_profile_turn(second_content)
            except (
                json.JSONDecodeError,
                ValidationError,
                TypeError,
                AttributeError,
            ) as exc:
                logger.warning(
                    "Structured profile response invalid after repair; falling back"
                )
                return self._fallback_turn(existing_profile)

    async def generate_turn_stream(
        self,
        existing_profile: ProfileData,
        recent_messages: Sequence[Mapping[str, str]],
    ) -> AsyncIterator[tuple[str, str]]:
        """Yield ('delta', text) chunks, then ('result', ProfileTurnResult)."""
        messages = self._build_messages(existing_profile, recent_messages)
        extractor = _ReplyExtractor()
        full_text = ""

        provider_kwargs = self._provider_extra_kwargs()
        try:
            stream = await self._client.chat.completions.create(
                model=self._model,
                messages=messages,
                temperature=0.2,
                max_tokens=1200,
                stream=True,
                timeout=60,
                **provider_kwargs,
            )
        except Exception as exc:
            logger.error("LLM stream failed: %s: %s", type(exc).__name__, exc)
            code, error_type = _classify_model_exception(exc)
            raise ModelResponseError(
                code,
                "Model service is temporarily unavailable",
                error_type,
            ) from None

        try:
            async for chunk in stream:
                if chunk.choices and chunk.choices[0].delta.content:
                    text = chunk.choices[0].delta.content
                    full_text += text
                    new_reply = extractor.feed(text)
                    if new_reply:
                        yield "delta", new_reply
        except Exception as exc:
            logger.error("LLM stream read failed: %s: %s", type(exc).__name__, exc)
            code, error_type = _classify_model_exception(exc)
            raise ModelResponseError(
                code,
                "Model service is temporarily unavailable",
                error_type,
            ) from None

        try:
            result = parse_profile_turn(full_text)
        except (json.JSONDecodeError, ValidationError, TypeError, AttributeError):
            logger.warning("Streamed JSON invalid, attempting repair")
            repair_messages = [
                *messages,
                {"role": "assistant", "content": full_text},
                {"role": "user", "content": JSON_REPAIR_PROMPT},
            ]
            second_content = await self._complete(repair_messages)
            try:
                result = parse_profile_turn(second_content)
            except (
                json.JSONDecodeError,
                ValidationError,
                TypeError,
                AttributeError,
            ) as exc:
                logger.warning(
                    "Structured streamed profile response invalid after repair; "
                    "falling back"
                )
                result = self._fallback_turn(existing_profile)

        yield "result", result

    async def _complete(
        self, messages: list[dict[str, Any]], max_tokens: int = 1200
    ) -> str:
        provider_kwargs = self._provider_extra_kwargs()
        try:
            response = await self._client.chat.completions.create(
                model=self._model,
                messages=messages,
                temperature=0.2,
                max_tokens=max_tokens,
                stream=False,
                timeout=60,
                **provider_kwargs,
            )
        except Exception as exc:
            if self._fallback_client is not None:
                logger.warning("Primary LLM unavailable; retrying with DeepSeek")
                try:
                    response = await self._fallback_client.chat.completions.create(
                        model=self._fallback_model, messages=messages,
                        temperature=0.2, max_tokens=max(max_tokens, 2000), stream=False, timeout=60,
                        extra_body={"thinking": {"type": "disabled"}},
                    )
                except Exception as fallback_exc:
                    logger.error("DeepSeek fallback failed: %s", type(fallback_exc).__name__)
                    code, error_type = _classify_model_exception(fallback_exc)
                    raise ModelResponseError(code, "Model service is temporarily unavailable", error_type) from None
            else:
                logger.error("LLM call failed: %s: %s", type(exc).__name__, exc)
                code, error_type = _classify_model_exception(exc)
                raise ModelResponseError(code, "Model service is temporarily unavailable", error_type) from None

        try:
            message = response.choices[0].message
            content = message.content or getattr(message, "reasoning_content", None)
            if isinstance(content, str) and content.strip():
                return content
        except (AttributeError, IndexError, TypeError):
            pass

        # An HTTP-successful but empty completion is still a provider failure.
        # Treat it like a transport failure so configured DeepSeek fallback is
        # attempted instead of returning an empty string to callers.
        if self._fallback_client is not None:
            logger.warning("Primary LLM returned empty content; retrying with DeepSeek")
            try:
                fallback_response = await self._fallback_client.chat.completions.create(
                    model=self._fallback_model,
                    messages=messages,
                    temperature=0.2,
                    max_tokens=max(max_tokens, 2000),
                    stream=False,
                    timeout=60,
                    extra_body={"thinking": {"type": "disabled"}},
                )
                fallback_message = fallback_response.choices[0].message
                fallback_content = (
                    fallback_message.content
                    or getattr(fallback_message, "reasoning_content", None)
                )
                if isinstance(fallback_content, str) and fallback_content.strip():
                    return fallback_content
            except Exception as fallback_exc:
                logger.error("DeepSeek fallback failed after empty response: %s", type(fallback_exc).__name__)
                code, error_type = _classify_model_exception(fallback_exc)
                raise ModelResponseError(code, "Model service is temporarily unavailable", error_type) from None
        raise ModelResponseError("empty_model_response", "Model returned empty content", "EmptyResponse")
