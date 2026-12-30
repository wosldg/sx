"""
LLM 调用服务 - OpenAI 兼容 /chat/completions

优先使用 DeepSeek 配置（deepseek_api_key 非空时），
失败（如额度不足/网络异常）自动回退到通用 llm_base_url / llm_api_key / llm_model 配置。
"""
from __future__ import annotations

import asyncio
import logging
from typing import Any, Dict, List, Optional, Tuple, Union

import httpx

from app.core.config import get_settings

logger = logging.getLogger(__name__)


class LLMService:
    """轻量 LLM 调用封装（httpx 直连，无额外 SDK 依赖）"""

    def _providers(self) -> List[Tuple[str, str, str]]:
        """可用模型配置列表：DeepSeek 优先，通用 LLM 兜底"""
        settings = get_settings()
        providers: List[Tuple[str, str, str]] = []
        if settings.deepseek_api_key:
            providers.append((settings.deepseek_base_url, settings.deepseek_api_key, "deepseek-chat"))
        if settings.llm_base_url:
            providers.append((settings.llm_base_url, settings.llm_api_key, settings.llm_model))
        return providers

    async def generate(
        self,
        prompt: Union[str, List[Dict[str, Any]], None] = None,
        temperature: float = 0.7,
        max_tokens: int = 4096,
        messages: Optional[List[Dict[str, Any]]] = None,
    ) -> Optional[str]:
        """
        调用大模型生成文本（主模型失败自动切换备用模型）

        Args:
            prompt: 字符串提示词，或 OpenAI 格式 messages 列表
            temperature: 采样温度
            max_tokens: 最大输出 token 数
            messages: 兼容关键字调用（analysis_agent 等以 messages= 传参）

        Returns:
            生成文本；失败返回 None
        """
        if messages is not None and prompt is None:
            prompt = messages
        if prompt is None:
            logger.error("LLM generate: prompt/messages 均为空")
            return None

        if isinstance(prompt, str):
            msg_list: List[Dict[str, Any]] = [{"role": "user", "content": prompt}]
        else:
            msg_list = list(prompt)

        for base_url, api_key, model in self._providers():
            content = await self._generate_with_provider(
                base_url, api_key, model, msg_list, temperature, max_tokens,
            )
            if content:
                return content
        return None

    async def _generate_with_provider(
        self,
        base_url: str,
        api_key: str,
        model: str,
        msg_list: List[Dict[str, Any]],
        temperature: float,
        max_tokens: int,
    ) -> Optional[str]:
        url = base_url.rstrip("/") + "/chat/completions"
        headers = {"Content-Type": "application/json"}
        if api_key:
            headers["Authorization"] = f"Bearer {api_key}"
        payload = {
            "model": model,
            "messages": msg_list,
            "temperature": temperature,
            "max_tokens": max_tokens,
        }

        # 5xx / 网络错误：最多重试 2 次（间隔 1.5s / 3s）；4xx（如 402 额度不足）直接放弃该模型
        max_attempts = 3
        for attempt in range(1, max_attempts + 1):
            try:
                async with httpx.AsyncClient(trust_env=False, timeout=120) as client:
                    response = await client.post(url, json=payload, headers=headers)
                    if response.status_code >= 500 and attempt < max_attempts:
                        logger.warning(
                            "LLM 5xx (model=%s, status=%s)，%s 后重试 %s/%s",
                            model, response.status_code, 1.5 * attempt, attempt, max_attempts - 1,
                        )
                        await asyncio.sleep(1.5 * attempt)
                        continue
                    if 400 <= response.status_code < 500:
                        logger.warning(
                            "LLM 4xx (model=%s, status=%s, body=%s)，跳过该模型",
                            model, response.status_code, response.text[:200],
                        )
                        return None
                    response.raise_for_status()
                    data = response.json()
                    message = data["choices"][0]["message"]
                    content = message.get("content") or message.get("reasoning_content") or ""
                    return content.strip() or None
            except Exception as exc:
                logger.error("LLM generate failed (model=%s, attempt=%s/%s): %s", model, attempt, max_attempts, exc)
                if attempt < max_attempts:
                    await asyncio.sleep(1.5 * attempt)
                    continue
                return None
        return None


# 全局单例
llm_service = LLMService()
