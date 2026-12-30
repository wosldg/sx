from typing import Dict, List, Optional, Tuple
from base64 import b64decode
from io import BytesIO
from PIL import Image
import httpx

from app.core.config import get_settings


class VisionService:
    def __init__(self):
        pass

    def _providers(self) -> List[Tuple[str, str, str]]:
        """可用视觉模型列表：DeepSeek 优先，通用 LLM（如本地 Qwen 视觉模型）兜底"""
        settings = get_settings()
        providers: List[Tuple[str, str, str]] = []
        if settings.deepseek_api_key:
            # deepseek-flash 支持图片输入（deepseek-chat/v4-pro 为纯文本模型）
            providers.append((
                settings.deepseek_base_url,
                settings.deepseek_api_key,
                settings.deepseek_vision_model or "deepseek-flash",
            ))
        if settings.llm_base_url:
            providers.append((settings.llm_base_url, settings.llm_api_key, settings.llm_model))
        return providers

    def _validate_image(self, base64_image: str) -> bool:
        try:
            if base64_image.startswith("data:image/"):
                base64_image = base64_image.split(",")[1]
            decoded = b64decode(base64_image)
            img = Image.open(BytesIO(decoded))
            img.verify()
            return True
        except Exception:
            return False

    def _resize_image(self, base64_image: str, max_dimension: int = 1024) -> str:
        if base64_image.startswith("data:image/"):
            header, data = base64_image.split(",", 1)
            decoded = b64decode(data)
            img = Image.open(BytesIO(decoded))

            width, height = img.size
            if max(width, height) > max_dimension:
                ratio = max_dimension / max(width, height)
                new_size = (int(width * ratio), int(height * ratio))
                img = img.resize(new_size, Image.LANCZOS)

            buffer = BytesIO()
            img_format = img.format or "PNG"
            img.save(buffer, format=img_format)
            import base64 as b64
            return f"{header},{b64.b64encode(buffer.getvalue()).decode('utf-8')}"

        return base64_image

    async def analyze_image(self, base64_image: str, prompt: Optional[str] = None) -> Dict:
        if not self._validate_image(base64_image):
            return {
                "success": False,
                "error": "无效的图片数据"
            }

        resized_image = self._resize_image(base64_image)

        default_prompt = """请分析这张图片中的题目内容。
请返回纯 JSON 格式，包含以下字段：
- question_text: 识别出的题目完整文本（包括公式、符号）
- question_type: 题目类型（选择题/填空题/简答题/计算题/证明题/其他）
- options: 选项列表（选择题才有，格式如 ["A. xxx", "B. xxx"]）
- subject: 题目所属学科或领域（如：数学、数据结构、机器学习、Python编程）
- confidence: 识别置信度（0.0-1.0）

要求：
- 尽可能准确识别手写或印刷体文字
- 数学公式用 LaTeX 格式表示
- 如果图片中没有题目，返回 {"success": false, "error": "未检测到题目"}
"""

        user_prompt = prompt or default_prompt

        last_error = "视觉模型均不可用"
        for base_url, api_key, model in self._providers():
            try:
                url = f"{base_url.rstrip('/')}/chat/completions"
                headers = {"Content-Type": "application/json"}
                if api_key:
                    headers["Authorization"] = f"Bearer {api_key}"
                payload = {
                    "model": model,
                    "messages": [
                        {
                            "role": "user",
                            "content": [
                                {"type": "text", "text": user_prompt},
                                {"type": "image_url", "image_url": {"url": resized_image}}
                            ]
                        }
                    ],
                    "temperature": 0.3,
                    "max_tokens": 2000
                }

                async with httpx.AsyncClient(timeout=120.0, trust_env=False) as client:
                    response = await client.post(url, json=payload, headers=headers)
                    if response.status_code != 200:
                        last_error = f"API 请求失败: {response.status_code}"
                        continue

                    data = response.json()
                    message = data["choices"][0]["message"]
                    content = message.get("content") or message.get("reasoning_content", "")
                    content = content.strip()

                    if content.startswith("```"):
                        content = content.split("\n", 1)[-1]
                        if content.endswith("```"):
                            content = content[:-3]
                        content = content.strip()

                    import json
                    try:
                        result = json.loads(content)
                    except json.JSONDecodeError:
                        # 模型未按 JSON 输出时，将整段文本作为识别结果兜底
                        result = {"question_text": content}
                    result["success"] = True
                    return result

            except Exception as e:
                last_error = f"图片分析失败: {str(e)}"
                continue

        return {
            "success": False,
            "error": last_error
        }


vision_service = VisionService()
