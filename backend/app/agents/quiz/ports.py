from __future__ import annotations

from collections.abc import Awaitable, Callable
from dataclasses import dataclass
from typing import Any

from .schemas import QuizAgentState


AgentNode = Callable[[QuizAgentState], Awaitable[dict[str, Any]]]


@dataclass(frozen=True)
class QuizWorkflowAgents:
    retrieve: AgentNode
    generate: AgentNode
    semantic_review: AgentNode
    generator_response: AgentNode
