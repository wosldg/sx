from __future__ import annotations

from datetime import datetime, timezone
from typing import Any
from uuid import uuid4

from .schemas import (
    AgentTraceEvent,
    ArbitrationResult,
    DebatePosition,
    EvidenceClaim,
    EvidenceItem,
    QuizAgentState,
    QuizDraft,
    ReviewIssue,
    ReviewResult,
    RevisionRequest,
)


def make_issue(
    issue_type: str,
    target_path: str,
    message: str,
    *,
    reviewer: str = "rule",
    severity: str = "high",
    evidence_ids: list[str] | None = None,
    suggested_fix: str | None = None,
) -> ReviewIssue:
    return ReviewIssue(
        reviewer=reviewer,
        severity=severity,
        issue_type=issue_type,
        target_path=target_path,
        message=message,
        evidence_ids=evidence_ids or [],
        suggested_fix=suggested_fix,
    )


def review_quiz_rules(state: QuizAgentState) -> dict[str, object]:
    draft = state.get("draft_quiz")
    evidence_ids = {item.id for item in state.get("evidence", [])}
    claims = state.get("claims", [])
    issues: list[ReviewIssue] = []

    if draft is None:
        issues.append(make_issue("invalid_schema", "draft_quiz", "题目草稿不存在"))
    else:
        invalid_citations = sorted(set(draft.citations) - evidence_ids)
        if invalid_citations:
            issues.append(
                make_issue(
                    "invalid_citation",
                    "citations",
                    f"引用不存在：{', '.join(invalid_citations)}",
                    evidence_ids=invalid_citations,
                )
            )

    if not claims:
        issues.append(
            make_issue(
                "missing_claim",
                "claims",
                "题目没有提供可供语义审核的关键断言",
            )
        )
    else:
        claim_sources = {
            source_id for claim in claims for source_id in claim.source_ids
        }
        invalid_claim_sources = sorted(claim_sources - evidence_ids)
        if invalid_claim_sources:
            issues.append(
                make_issue(
                    "invalid_citation",
                    "claims",
                    f"Claim 引用不存在：{', '.join(invalid_claim_sources)}",
                    evidence_ids=invalid_claim_sources,
                )
            )

        if draft is not None:
            claim_targets = {claim.target_path for claim in claims}
            required_targets = {"question", "feedback"}
            missing_targets = sorted(required_targets - claim_targets)
            if missing_targets:
                issues.append(
                    make_issue(
                        "missing_claim",
                        "claims",
                        f"关键字段缺少 Claim：{', '.join(missing_targets)}",
                        evidence_ids=[],
                    )
                )

    return {
        "rule_review": ReviewResult(
            reviewer="rule",
            passed=not any(issue.severity == "high" for issue in issues),
            score=1.0 if not issues else 0.0,
            issues=issues,
        )
    }


def _critical_claims(state: QuizAgentState) -> list[EvidenceClaim]:
    return [claim for claim in state.get("claims", []) if claim.critical]


def _semantic_blocking_issues(state: QuizAgentState) -> list[ReviewIssue]:
    review = state.get("semantic_review")
    if review is None:
        return [
            make_issue(
                "invalid_schema",
                "semantic_review",
                "语义审核没有返回结果",
                reviewer="semantic",
            )
        ]
    return [
        issue
        for issue in review.issues
        if issue.severity == "high"
        or issue.issue_type in {"unsupported_claim", "contradicted_claim"}
    ]


def arbitrate_reviews(state: QuizAgentState) -> dict[str, object]:
    rule_review = state.get("rule_review")
    semantic_review = state.get("semantic_review")
    reviews = [review for review in (rule_review, semantic_review) if review is not None]
    blocking_issues = [
        issue
        for review in reviews
        for issue in review.issues
        if issue.severity == "high"
    ]
    blocking_issues.extend(_semantic_blocking_issues(state))

    errors = list(state.get("errors", []))
    claims = _critical_claims(state)
    verdicts = semantic_review.claim_verdicts if semantic_review else {}
    unsupported = sum(
        verdicts.get(claim.claim_id, "unsupported") in {"unsupported", "contradicted"}
        for claim in claims
    )
    supported = sum(
        verdicts.get(claim.claim_id) in {"supported", "partial"}
        for claim in claims
    )
    total = len(claims)
    hallucination_rate = unsupported / total if total else 1.0
    evidence_coverage = supported / total if total else 0.0

    all_critical_claims_supported = (
        total > 0 and all(verdicts.get(claim.claim_id) == "supported" for claim in claims)
    )
    if errors:
        decision = "fallback"
        blocking_issues.append(
            make_issue(
                "invalid_schema",
                "workflow",
                "审核或生成节点执行失败，禁止继续发布。",
                reviewer="rule",
                suggested_fix="检查失败节点后重新运行工作流。",
            )
        )
    elif not blocking_issues and all_critical_claims_supported:
        decision = "pass"
    elif state.get("debate_round", 0) < 1:
        decision = "revise"
    else:
        decision = "fallback"

    return {
        "arbitration": ArbitrationResult(
            decision=decision,
            blocking_issues=blocking_issues,
            hallucination_rate=hallucination_rate,
            evidence_coverage=evidence_coverage,
            rationale=(
                "规则审核与语义审核均通过，关键 Claim 全部获得证据支持。"
                if decision == "pass"
                else "存在需要修正或无法安全发布的审核问题。"
            ),
        )
    }


def build_challenges(state: QuizAgentState) -> dict[str, object]:
    arbitration = state.get("arbitration")
    issues = list(arbitration.blocking_issues) if arbitration else []
    positions = [
        DebatePosition(
            issue_id=issue.issue_id,
            reviewer="rule_reviewer" if issue.reviewer == "rule" else "semantic_reviewer",
            target_path=issue.target_path,
            claim=issue.message,
            evidence_ids=list(issue.evidence_ids),
            reviewer_rationale=issue.message,
            generator_position="accept_and_revise",
            generator_rationale="等待生成 Agent 基于证据回应。",
            generator_evidence_ids=[],
            arbitration_verdict="insufficient_evidence",
            arbitration_rationale="等待生成方回应后裁决。",
            required_action=issue.suggested_fix or "修正该字段并重新提交双审核。",
        )
        for issue in issues
    ]
    revision_request = RevisionRequest(
        round=state.get("debate_round", 0) + 1,
        positions=positions,
        must_fix=[issue.message for issue in issues],
        forbidden_changes=[
            "不得更换目标能力点",
            "不得引入证据集合之外的新事实",
        ],
    )
    return {
        "revision_request": revision_request,
        "debate_positions": positions,
    }


def arbitrate_debate(state: QuizAgentState) -> dict[str, object]:
    revision_request = state.get("revision_request")
    positions = list(state.get("debate_positions", []))
    if revision_request is not None and positions:
        revision_request = revision_request.model_copy(update={"positions": positions})
    if revision_request is None:
        revision_request = RevisionRequest(
            round=state.get("debate_round", 0) + 1,
            positions=positions,
            must_fix=[],
            forbidden_changes=[],
        )

    evidence_ids = {item.id for item in state.get("evidence", [])}
    resolved_positions: list[DebatePosition] = []
    for position in positions:
        if position.generator_position in {"accept_and_revise", "withdraw_claim"}:
            verdict = "challenge_upheld"
            rationale = "生成方接受质疑或撤回断言，必须执行修正。"
            required_action = position.required_action or "修正该断言并重新提交双审核。"
        elif (
            position.generator_position == "defend_with_evidence"
            and position.generator_evidence_ids
            and set(position.generator_evidence_ids).issubset(evidence_ids)
        ):
            verdict = "defense_upheld"
            rationale = "生成方提供了当前证据集合中的有效证据，保留原断言并交由二次审核复核。"
            required_action = None
        else:
            verdict = "insufficient_evidence"
            rationale = "生成方没有提供足够的有效证据，不能推翻审核质疑。"
            required_action = position.required_action or "补充有效证据或改写该断言。"

        resolved_positions.append(
            position.model_copy(
                update={
                    "arbitration_verdict": verdict,
                    "arbitration_rationale": rationale,
                    "required_action": required_action,
                }
            )
        )

    positions = resolved_positions
    upheld = [
        position
        for position in positions
        if position.arbitration_verdict in {"challenge_upheld", "insufficient_evidence"}
    ]
    revision_request = revision_request.model_copy(
        update={
            "must_fix": [
                *revision_request.must_fix,
                *[
                    position.required_action
                    for position in upheld
                    if position.required_action
                ],
            ]
        }
    )
    return {
        "revision_request": revision_request,
        "debate_round": max(state.get("debate_round", 0), revision_request.round),
    }


def safety_gate(state: QuizAgentState) -> dict[str, object]:
    arbitration = state.get("arbitration")
    rule_review = state.get("rule_review")
    semantic_review = state.get("semantic_review")
    safe = (
        arbitration is not None
        and arbitration.decision == "pass"
        and rule_review is not None
        and rule_review.passed
        and semantic_review is not None
        and semantic_review.passed
        and not arbitration.blocking_issues
        and arbitration.hallucination_rate == 0.0
        and arbitration.evidence_coverage == 1.0
    )
    critical_claims = _critical_claims(state)
    verdicts = semantic_review.claim_verdicts if semantic_review else {}
    safe = safe and bool(critical_claims) and all(
        verdicts.get(claim.claim_id) == "supported" for claim in critical_claims
    )
    return {"final_decision": "publish" if safe else "fallback"}


def publish_quiz(state: QuizAgentState) -> dict[str, object]:
    draft = state.get("draft_quiz")
    return {
        "final_quiz": draft,
        "final_decision": "publish",
    }


def _default_fallback() -> QuizDraft:
    return QuizDraft(
        question="知识库没有足够证据时，系统应如何处理回答？",
        options=["明确拒答或可信降级", "直接编造答案", "随机引用文档"],
        correct_option=0,
        feedback="证据不足时不能强行生成确定性结论，应明确拒答或可信降级。",
        citations=["fallback-policy"],
    )


def trusted_fallback(state: QuizAgentState) -> dict[str, object]:
    fallback = state.get("fallback_quiz")
    if not isinstance(fallback, QuizDraft):
        fallback = _default_fallback()
    return {
        "final_quiz": fallback,
        "final_decision": "fallback",
    }


def append_trace(
    state: QuizAgentState,
    *,
    node_name: str,
    agent_role: str,
    status: str,
    input_summary: str,
    output_summary: str,
    decision: str | None = None,
    issue_ids: list[str] | None = None,
    latency_ms: int | None = None,
) -> list[AgentTraceEvent]:
    trace = list(state.get("trace", []))
    trace.append(
        AgentTraceEvent(
            workflow_id=state["workflow_id"],
            sequence=len(trace) + 1,
            node_name=node_name,
            agent_role=agent_role,
            status=status,
            input_summary=input_summary,
            output_summary=output_summary,
            decision=decision,
            ended_at=datetime.now(timezone.utc),
            latency_ms=latency_ms,
            issue_ids=issue_ids or [],
        )
    )
    return trace
