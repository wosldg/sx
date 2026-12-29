from __future__ import annotations

import inspect
from time import monotonic
from typing import Any, Callable

from langgraph.graph import END, START, StateGraph

from .nodes import (
    append_trace,
    arbitrate_debate,
    arbitrate_reviews,
    build_challenges,
    publish_quiz,
    review_quiz_rules,
    safety_gate,
    trusted_fallback,
)
from .ports import QuizWorkflowAgents
from .schemas import AgentError, QuizAgentState


NodeCallable = Callable[[QuizAgentState], Any]


def _summary(result: dict[str, Any]) -> str:
    if result.get("errors"):
        return "节点执行失败，已记录错误并进入安全处理。"
    keys = [key for key, value in result.items() if value is not None]
    return f"更新状态字段：{', '.join(keys) or '无'}"


def _traced(node_name: str, agent_role: str, node: NodeCallable) -> NodeCallable:
    async def run(state: QuizAgentState) -> dict[str, Any]:
        started = monotonic()
        try:
            result = node(state)
            if inspect.isawaitable(result):
                result = await result
            result = dict(result or {})
            status = "completed"
            errors: list[AgentError] = []
        except Exception as exc:
            result = {}
            status = "failed"
            errors = [
                AgentError(
                    node_name=node_name,
                    error_type=type(exc).__name__,
                    message=str(exc) or "节点执行失败",
                )
            ]

        if errors:
            result["errors"] = [*state.get("errors", []), *errors]
        result["trace"] = append_trace(
            state,
            node_name=node_name,
            agent_role=agent_role,
            status=status,
            input_summary=f"workflow={state['workflow_id']}",
            output_summary=_summary(result),
            decision=result.get("final_decision")
            or getattr(result.get("arbitration"), "decision", None),
            issue_ids=[
                issue.issue_id
                for key in ("rule_review", "semantic_review", "arbitration")
                for issue in getattr(result.get(key), "issues", [])
            ]
            + [
                issue.issue_id
                for issue in getattr(result.get("arbitration"), "blocking_issues", [])
            ],
            latency_ms=round((monotonic() - started) * 1000),
        )
        return result

    return run


def _route_after_retrieval(state: QuizAgentState) -> str:
    if state.get("evidence_sufficient") and state.get("evidence"):
        return "generate_quiz"
    return "trusted_fallback"


def _route_after_generation(state: QuizAgentState) -> str:
    if state.get("errors"):
        return "trusted_fallback"
    if not state.get("draft_quiz"):
        return "trusted_fallback"
    return "rule_review"


def _route_after_reviews(state: QuizAgentState) -> str:
    if state.get("errors"):
        return "trusted_fallback"
    arbitration = state.get("arbitration")
    if arbitration is None:
        return "trusted_fallback"
    if arbitration.decision == "pass":
        return "safety_gate"
    if arbitration.decision == "revise" and state.get("debate_round", 0) < 1:
        return "build_challenges"
    return "trusted_fallback"


def _route_after_safety_gate(state: QuizAgentState) -> str:
    return "publish" if state.get("final_decision") == "publish" else "trusted_fallback"


def build_quiz_workflow(agents: QuizWorkflowAgents):
    builder = StateGraph(QuizAgentState)

    builder.add_node(
        "diagnose_and_retrieve",
        _traced("diagnose_and_retrieve", "diagnosis_retrieval_agent", agents.retrieve),
    )
    builder.add_node(
        "generate_quiz",
        _traced("generate_quiz", "quiz_generation_agent", agents.generate),
    )
    builder.add_node(
        "rule_review",
        _traced("rule_review", "deterministic_rule_reviewer", review_quiz_rules),
    )
    builder.add_node(
        "semantic_review",
        _traced("semantic_review", "semantic_review_agent", agents.semantic_review),
    )
    builder.add_node(
        "arbitrate_reviews",
        _traced("arbitrate_reviews", "review_arbitration_agent", arbitrate_reviews),
    )
    builder.add_node(
        "build_challenges",
        _traced("build_challenges", "debate_repair_agent", build_challenges),
    )
    builder.add_node(
        "generator_response",
        _traced("generator_response", "quiz_generation_agent", agents.generator_response),
    )
    builder.add_node(
        "arbitrate_debate",
        _traced("arbitrate_debate", "review_arbitration_agent", arbitrate_debate),
    )
    builder.add_node(
        "safety_gate",
        _traced("safety_gate", "deterministic_safety_gate", safety_gate),
    )
    builder.add_node(
        "publish",
        _traced("publish", "quiz_decision_agent", publish_quiz),
    )
    builder.add_node(
        "trusted_fallback",
        _traced("trusted_fallback", "trusted_fallback", trusted_fallback),
    )

    builder.add_edge(START, "diagnose_and_retrieve")
    builder.add_conditional_edges(
        "diagnose_and_retrieve",
        _route_after_retrieval,
        {
            "generate_quiz": "generate_quiz",
            "trusted_fallback": "trusted_fallback",
        },
    )
    builder.add_conditional_edges(
        "generate_quiz",
        _route_after_generation,
        {
            "rule_review": "rule_review",
            "trusted_fallback": "trusted_fallback",
        },
    )
    builder.add_edge("rule_review", "semantic_review")
    builder.add_edge("semantic_review", "arbitrate_reviews")
    builder.add_conditional_edges(
        "arbitrate_reviews",
        _route_after_reviews,
        {
            "safety_gate": "safety_gate",
            "build_challenges": "build_challenges",
            "trusted_fallback": "trusted_fallback",
        },
    )
    builder.add_edge("build_challenges", "generator_response")
    builder.add_edge("generator_response", "arbitrate_debate")
    builder.add_edge("arbitrate_debate", "generate_quiz")
    builder.add_conditional_edges(
        "safety_gate",
        _route_after_safety_gate,
        {
            "publish": "publish",
            "trusted_fallback": "trusted_fallback",
        },
    )
    builder.add_edge("publish", END)
    builder.add_edge("trusted_fallback", END)
    return builder.compile()
