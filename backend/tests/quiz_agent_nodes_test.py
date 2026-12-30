import pytest

from app.agents.quiz.nodes import arbitrate_reviews, review_quiz_rules, safety_gate
from app.agents.quiz.schemas import (
    ArbitrationResult,
    AgentTraceEvent,
    EvidenceClaim,
    EvidenceItem,
    QuizDraft,
    ReviewResult,
)


@pytest.fixture
def valid_state():
    return {
        "workflow_id": "workflow-1",
        "quiz_id": "quiz-1",
        "project_id": "P0",
        "user_id": "user-1",
        "job_id": "job-1",
        "mode": "practice",
        "learner_profile": {"level": "beginner"},
        "capability_ids": ["rag"],
        "target_difficulty": 1,
        "generation_objective": "证据不足时的可信降级",
        "evidence": [
            EvidenceItem(
                id="e-1",
                source_name="课程知识库",
                text="无证据时应拒答或降级。",
            )
        ],
        "evidence_sufficient": True,
        "draft_quiz": QuizDraft(
            question="知识库没有命中时，系统应如何处理回答？",
            options=["拒答或可信降级", "直接编造答案", "随机引用文档"],
            correct_option=0,
            feedback="无证据时应拒答或可信降级。",
            citations=["e-1"],
        ),
        "claims": [
            EvidenceClaim(
                claim_id="claim-question",
                text="知识库没有命中时应采取可信处理",
                target_path="question",
                claim_type="stem",
                source_ids=["e-1"],
                evidence_spans=["无证据时应拒答或降级"],
            ),
            EvidenceClaim(
                claim_id="claim-1",
                text="无证据时应拒答或可信降级",
                target_path="feedback",
                claim_type="feedback",
                source_ids=["e-1"],
                evidence_spans=["无证据时应拒答或降级"],
            )
        ],
        "rule_review": None,
        "semantic_review": ReviewResult(
            reviewer="semantic",
            passed=True,
            score=1.0,
            issues=[],
            claim_verdicts={
                "claim-question": "supported",
                "claim-1": "supported",
            },
        ),
        "arbitration": None,
        "debate_positions": [],
        "revision_request": None,
        "debate_round": 0,
        "final_quiz": None,
        "final_decision": None,
        "trace": [],
        "errors": [],
    }


def test_rule_review_rejects_unknown_citations(valid_state):
    state = dict(valid_state)
    state["draft_quiz"] = state["draft_quiz"].model_copy(
        update={"citations": ["missing-evidence"]}
    )

    result = review_quiz_rules(state)["rule_review"]

    assert result.passed is False
    assert {issue.issue_type for issue in result.issues} == {"invalid_citation"}


def test_rule_review_accepts_valid_grounded_quiz(valid_state):
    result = review_quiz_rules(valid_state)["rule_review"]
    assert result.passed is True
    assert result.issues == []


def test_arbitration_requests_one_repair_for_blocking_review_issue(valid_state):
    state = dict(valid_state)
    state["rule_review"] = ReviewResult(
        reviewer="rule",
        passed=False,
        score=0.0,
        issues=[
            {
                "reviewer": "rule",
                "severity": "high",
                "issue_type": "invalid_citation",
                "target_path": "citations",
                "message": "引用不存在",
                "evidence_ids": ["missing-evidence"],
            }
        ],
    )

    result = arbitrate_reviews(state)["arbitration"]

    assert result.decision == "revise"
    assert len(result.blocking_issues) == 1
    assert result.hallucination_rate == 0.0


def test_arbitration_falls_back_after_repair_round_is_used(valid_state):
    state = dict(valid_state)
    state["debate_round"] = 1
    state["rule_review"] = ReviewResult(
        reviewer="rule",
        passed=False,
        score=0.0,
        issues=[
            {
                "reviewer": "rule",
                "severity": "high",
                "issue_type": "invalid_citation",
                "target_path": "citations",
                "message": "引用不存在",
            }
        ],
    )

    result = arbitrate_reviews(state)["arbitration"]

    assert result.decision == "fallback"


def test_missing_critical_verdict_requires_revision(valid_state):
    state = dict(valid_state)
    state["semantic_review"] = ReviewResult(
        reviewer="semantic",
        passed=True,
        score=1.0,
        claim_verdicts={},
    )

    result = arbitrate_reviews(state)["arbitration"]

    assert result.decision == "revise"
    assert result.hallucination_rate == 1.0


def test_safety_gate_reads_verdicts_from_review_result(valid_state):
    state = dict(valid_state)
    state["rule_review"] = review_quiz_rules(state)["rule_review"]
    state["arbitration"] = ArbitrationResult(
        decision="pass",
        blocking_issues=[],
        hallucination_rate=0.0,
        evidence_coverage=1.0,
        rationale="审核建议通过",
    )
    state["semantic_review"] = ReviewResult(
        reviewer="semantic",
        passed=True,
        score=1.0,
        claim_verdicts={"claim-1": "unsupported"},
    )

    assert safety_gate(state)["final_decision"] == "fallback"
