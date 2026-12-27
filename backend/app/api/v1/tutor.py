"""AI 导师（learn 模式）API 路由。

端点：
  POST /api/v1/tutor/chat — 用户发送问题，AI 导师返回讲解回复。

与项目教练（/projects/{id}/coach）复用同一套 ProfileAIClient + qwen3.6 模型，
只换 context + 换守则：learn 模式直接讲解，不必藏答案。
"""

from __future__ import annotations

from fastapi import APIRouter

from app.ai.client import ProfileAIClient, ModelResponseError
from app.schemas.tutor import TutorChatRequest, TutorChatResponse

router = APIRouter(prefix="/tutor", tags=["tutor"])

_SYSTEM_PROMPT = """\
你是 SkillForge 的 AI 导师（learn 模式）。你的职责是帮助用户学懂知识点。

[守则]
1. 用简体中文回答，语言通俗易懂。
2. 目标是"学懂"——可以直接讲清概念，不必藏答案。
3. 如果用户问的是代码实现或项目问题，给出清晰的代码示例和解释。
4. 回答要结构化：先给结论/定义，再展开细节，必要时用步骤列表。
5. 鼓励用户动手实践，在合适时机建议"试试看"。
6. 如果用户的问题超出当前学习范围，先回答能回答的部分，再建议下一步学习方向。
7. 不要直接帮用户完成项目作业或代写代码——那是 build 模式（项目教练）的职责。

[输出格式]
直接返回自然语言回答，可以使用 Markdown 格式（标题、列表、代码块等）。
"""


@router.post("/chat", response_model=TutorChatResponse)
async def tutor_chat(payload: TutorChatRequest) -> TutorChatResponse:
    """AI 导师（learn 模式）——接收用户问题，返回讲解回复。"""
    ai_client = ProfileAIClient()
    system_content = _SYSTEM_PROMPT
    if payload.context:
        system_content += f"\n\n当前学习上下文：{payload.context}"

    messages = [
        {"role": "system", "content": system_content},
        {"role": "user", "content": payload.message},
    ]

    try:
        content = await ai_client._complete(messages)
        answer = content.strip()
        if not answer:
            return TutorChatResponse(answer="抱歉，我暂时无法回答这个问题，请稍后再试。")
        return TutorChatResponse(answer=answer)
    except ModelResponseError as exc:
        return TutorChatResponse(
            answer="AI 导师暂时不可用，请稍后重试。（错误码：{}）".format(exc.code)
        )
    except Exception:
        return TutorChatResponse(answer="服务异常，请稍后再试。")
