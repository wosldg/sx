"""可灵 AI 文生视频服务

可灵开放平台为异步任务模式：提交任务 → 轮询状态 → 成功后取视频 URL。
鉴权：AccessKey/SecretKey 生成 JWT（HS256，payload 含 iss/exp/nbf）。
"""
import time
from typing import Any, Dict

import httpx
import jwt as pyjwt

from app.core.config import get_settings


class VideoGenerationService:
    def is_configured(self) -> bool:
        s = get_settings()
        return bool(s.kling_access_key and s.kling_secret_key)

    def _make_token(self) -> str:
        s = get_settings()
        now = int(time.time())
        payload = {"iss": s.kling_access_key, "exp": now + 1800, "nbf": now - 5}
        return pyjwt.encode(payload, s.kling_secret_key, algorithm="HS256")

    async def submit_text2video(self, prompt: str, negative_prompt: str = "") -> Dict[str, Any]:
        """提交文生视频任务，返回 {task_id, task_status, created_at, updated_at}"""
        s = get_settings()
        headers = {
            "Authorization": f"Bearer {self._make_token()}",
            "Content-Type": "application/json",
        }
        body: Dict[str, Any] = {
            "model_name": s.kling_model,
            "prompt": prompt[:2500],
            "mode": s.kling_mode,
            "aspect_ratio": s.kling_aspect_ratio,
            "duration": s.kling_duration,
            "cfg_scale": 0.5,
        }
        if negative_prompt:
            body["negative_prompt"] = negative_prompt[:2500]
        # trust_env=False：绕过系统代理（本机 127.0.0.1:7890 代理会导致 TLS 握手失败）
        async with httpx.AsyncClient(timeout=60, trust_env=False) as client:
            r = await client.post(f"{s.kling_base_url}/v1/videos/text2video", headers=headers, json=body)
        data = r.json()
        if data.get("code") != 0:
            raise RuntimeError(f"可灵提交失败: {data.get('message')} (code={data.get('code')})")
        return data.get("data") or {}

    async def get_task(self, task_id: str) -> Dict[str, Any]:
        """查询任务状态：submitted/processing/succeeded/failed；成功后 task_result.videos[0].url 为视频地址"""
        s = get_settings()
        headers = {"Authorization": f"Bearer {self._make_token()}"}
        async with httpx.AsyncClient(timeout=60, trust_env=False) as client:
            r = await client.get(f"{s.kling_base_url}/v1/videos/text2video/{task_id}", headers=headers)
        data = r.json()
        if data.get("code") != 0:
            raise RuntimeError(f"可灵查询失败: {data.get('message')} (code={data.get('code')})")
        return data.get("data") or {}


video_generation_service = VideoGenerationService()