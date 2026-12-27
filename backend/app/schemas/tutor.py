"""AI 导师（learn 模式）请求/响应 Schema."""

from __future__ import annotations

from pydantic import BaseModel


class TutorChatRequest(BaseModel):
    """前端 AITutor 发送的一条聊天消息."""

    message: str
    """用户消息内容."""
    context: str | None = None
    """可选的上下文：当前知识点/讲义标题."""


class TutorChatResponse(BaseModel):
    """AI 导师的回复."""

    answer: str
    """AI 回复文本."""
