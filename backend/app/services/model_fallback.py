"""
双模型容灾服务 - 主模型 + 备用模型自动切换
指数退避重试，SSE 流式输出，全链路降级兜底

主模型：DeepSeek（deepseek_base_url / deepseek_api_key / deepseek-chat）
备用模型：通用 LLM 配置（llm_base_url / llm_api_key / llm_model）
"""
import asyncio
import json
import httpx
from typing import AsyncGenerator, Optional, Dict, Any, List

from app.core.config import get_settings


class ModelFallbackService:
    """双模型容灾服务"""

    def __init__(self):
        self._primary_client: Optional[httpx.AsyncClient] = None
        self._fallback_client: Optional[httpx.AsyncClient] = None
        self._retry_delays = [1, 2, 4]  # 指数退避：1s, 2s, 4s

    def _get_primary_client(self) -> Optional[httpx.AsyncClient]:
        """主模型（DeepSeek）客户端（未配置 key 则返回 None）"""
        settings = get_settings()
        if not settings.deepseek_api_key:
            return None
        if self._primary_client is None or self._primary_client.is_closed:
            self._primary_client = httpx.AsyncClient(
                base_url=settings.deepseek_base_url,
                headers={
                    "Authorization": f"Bearer {settings.deepseek_api_key}",
                    "Content-Type": "application/json",
                },
                timeout=httpx.Timeout(120.0, connect=30.0),
                trust_env=False,
            )
        return self._primary_client

    def _get_fallback_client(self) -> Optional[httpx.AsyncClient]:
        """备用模型客户端（通用 LLM，api_key 可为空，仅需配置 base_url）"""
        settings = get_settings()
        if not settings.llm_base_url:
            return None

        if self._fallback_client is None or self._fallback_client.is_closed:
            headers = {"Content-Type": "application/json"}
            if settings.llm_api_key:
                headers["Authorization"] = f"Bearer {settings.llm_api_key}"
            self._fallback_client = httpx.AsyncClient(
                base_url=settings.llm_base_url,
                headers=headers,
                timeout=httpx.Timeout(120.0, connect=30.0),
                trust_env=False,
            )
        return self._fallback_client

    async def generate(
        self,
        messages: List[Dict[str, str]],
        temperature: float = 0.7,
        max_tokens: int = 4096,
    ) -> Optional[str]:
        """
        非流式调用（带容灾）

        Returns:
            LLM 响应文本，失败返回 None
        """
        settings = get_settings()

        # 尝试主模型（DeepSeek，未配置则跳过）
        primary = self._get_primary_client()
        if primary is not None:
            result = await self._try_call(
                primary,
                "deepseek-chat",
                messages, temperature, max_tokens,
            )
            if result is not None:
                return result

        # 主模型失败，尝试备用模型
        fallback = self._get_fallback_client()
        if fallback:
            result = await self._try_call(
                fallback,
                settings.llm_model,
                messages, temperature, max_tokens,
            )
            if result is not None:
                return result

        return None

    async def generate_stream(
        self,
        messages: List[Dict[str, str]],
        temperature: float = 0.7,
        max_tokens: int = 4096,
    ) -> AsyncGenerator[str, None]:
        """
        SSE 流式调用（带容灾）

        Yields:
            增量 token 文本
        """
        settings = get_settings()

        # 尝试主模型流式（未配置则跳过）
        primary = self._get_primary_client()
        if primary is not None:
            try:
                async for token in self._stream_call(
                    primary,
                    "deepseek-chat",
                    messages, temperature, max_tokens,
                ):
                    yield token
                return
            except Exception:
                pass

        # 主模型流式失败，尝试备用模型
        fallback = self._get_fallback_client()
        if fallback:
            try:
                async for token in self._stream_call(
                    fallback,
                    settings.llm_model,
                    messages, temperature, max_tokens,
                ):
                    yield token
                return
            except Exception:
                pass

        # 全部失败，降级为一次性返回
        yield "AI服务暂时不可用，请稍后重试。"

    async def _try_call(
        self,
        client: httpx.AsyncClient,
        model: str,
        messages: List[Dict[str, str]],
        temperature: float,
        max_tokens: int,
    ) -> Optional[str]:
        """带重试的调用"""
        payload = {
            "model": model,
            "messages": messages,
            "temperature": temperature,
            "max_tokens": max_tokens,
        }

        for attempt, delay in enumerate(self._retry_delays):
            try:
                response = await client.post("/chat/completions", json=payload)
                if 400 <= response.status_code < 500:
                    return None
                response.raise_for_status()
                data = response.json()
                return data["choices"][0]["message"]["content"]
            except Exception as e:
                if attempt < len(self._retry_delays) - 1:
                    await asyncio.sleep(delay)
                else:
                    return None
        return None

    async def _stream_call(
        self,
        client: httpx.AsyncClient,
        model: str,
        messages: List[Dict[str, str]],
        temperature: float,
        max_tokens: int,
    ) -> AsyncGenerator[str, None]:
        """流式调用"""
        payload = {
            "model": model,
            "messages": messages,
            "temperature": temperature,
            "max_tokens": max_tokens,
            "stream": True,
        }

        async with client.stream("POST", "/chat/completions", json=payload) as response:
            response.raise_for_status()
            async for line in response.aiter_lines():
                if not line.strip() or not line.startswith("data: "):
                    continue
                data_str = line[6:].strip()
                if data_str == "[DONE]":
                    break
                try:
                    chunk = json.loads(data_str)
                    delta = chunk.get("choices", [{}])[0].get("delta", {})
                    content = delta.get("content", "")
                    if content:
                        yield content
                except json.JSONDecodeError:
                    continue


# 全链路降级兜底
def degrade_image_to_text(error: str) -> Dict[str, Any]:
    """生图失败 → 文字版架构图"""
    return {
        "success": False,
        "degraded": True,
        "original_error": error,
        "fallback": "text_description",
        "message": "示意图生成暂不可用，已切换为文字描述模式。",
    }


def degrade_video_to_checklist(error: str) -> Dict[str, Any]:
    """生视频失败 → 图文清单"""
    return {
        "success": False,
        "degraded": True,
        "original_error": error,
        "fallback": "text_checklist",
        "message": "视频生成暂不可用，已切换为图文学习清单模式。",
    }


def degrade_recognition_to_friendly(error: str) -> Dict[str, Any]:
    """识别失败 → 友好提示"""
    return {
        "success": False,
        "degraded": True,
        "original_error": error,
        "fallback": "friendly_prompt",
        "message": "图片识别暂时不可用，请直接输入您的问题，我会尽力解答！",
    }


# 全局单例
model_fallback = ModelFallbackService()
