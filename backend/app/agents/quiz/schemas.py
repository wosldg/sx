from __future__ import annotations

from datetime import datetime, timezone
from typing import Literal, Optional, TypedDict
from uuid import uuid4

from pydantic import BaseModel, Field, model_validator


class EvidenceItem(BaseModel):
    id: str
    source_name: str
    text: str
    trust_level: Literal["L1", "L2", "L3"] = "L2"


class QuizDraft(BaseModel):
    question: str = Field(min_length=10)
    options: list[str] = Field(min_length=3, max_length=4)
    correct_option: int = Field(ge=0)
    feedback: str = Field(min_length=1)
    citations: list[str] = Field(min_length=1)

    @model_validator(mode="after")
    def validate_quiz(self) -> QuizDraft:
        normalized = [option.strip() for option in self.options]
        if any(not option for option in normalized):
            raise ValueError("quiz options cannot be empty")
        if len(set(normalized)) != len(normalized):
            raise ValueError("quiz options must be unique")
        if self.correct_option >= len(self.options):
            raise ValueError("correct_option is out of range")
        return self


class EvidenceClaim(BaseModel):
    claim_id: str
    text: str = Field(min_length=1)
    target_path: str = Field(min_length=1)
    claim_type: Literal["stem", "option", "answer", "explanation", "feedback"]
    source_ids: list[str] = Field(min_length=1)
    evidence_spans: list[str] = Field(min_length=1)
    critical: bool = True


class ReviewIssue(BaseModel):
    issue_id: str = Field(default_factory=lambda: f"issue-{uuid4().hex[:8]}")
    reviewer: Literal["rule", "semantic", "debate"] = "rule"
    severity: Literal["low", "medium", "high"]
    issue_type: Literal[
        "invalid_schema",
        "duplicate_option",
        "invalid_citation",
        "missing_claim",
        "unsupported_claim",
        "contradicted_claim",
        "ambiguous_answer",
        "difficulty_mismatch",
        "capability_mismatch",
        "style_issue",
    ]
    target_path: str
    message: str
    evidence_ids: list[str] = Field(default_factory=list)
    suggested_fix: Optional[str] = None


class ReviewResult(BaseModel):
    reviewer: Literal["rule", "semantic"]
    passed: bool
    score: float = Field(ge=0.0, le=1.0)
    issues: list[ReviewIssue] = Field(default_factory=list)
    claim_verdicts: dict[
        str, Literal["supported", "partial", "unsupported", "contradicted"]
    ] = Field(default_factory=dict)


class DebatePosition(BaseModel):
    issue_id: str
    reviewer: Literal["rule_reviewer", "semantic_reviewer"]
    target_path: str
    claim: str
    evidence_ids: list[str] = Field(default_factory=list)
    reviewer_rationale: str
    generator_position: Literal[
        "accept_and_revise",
        "defend_with_evidence",
        "withdraw_claim",
    ]
    generator_rationale: str
    generator_evidence_ids: list[str] = Field(default_factory=list)
    arbitration_verdict: Literal[
        "challenge_upheld", "defense_upheld", "insufficient_evidence"
    ]
    arbitration_rationale: str
    required_action: Optional[str] = None


class RevisionRequest(BaseModel):
    round: int = Field(ge=1)
    positions: list[DebatePosition] = Field(default_factory=list)
    must_fix: list[str] = Field(default_factory=list)
    forbidden_changes: list[str] = Field(default_factory=list)


class ArbitrationResult(BaseModel):
    decision: Literal["pass", "revise", "fallback"]
    blocking_issues: list[ReviewIssue] = Field(default_factory=list)
    hallucination_rate: float = Field(ge=0.0, le=1.0)
    evidence_coverage: float = Field(ge=0.0, le=1.0)
    rationale: str


class AgentTraceEvent(BaseModel):
    event_id: str = Field(default_factory=lambda: f"trace-{uuid4().hex[:8]}")
    workflow_id: str
    sequence: int
    node_name: str
    agent_role: str
    status: Literal["queued", "running", "completed", "failed", "skipped"]
    input_summary: str
    output_summary: str
    decision: Optional[str] = None
    started_at: datetime = Field(default_factory=lambda: datetime.now(timezone.utc))
    ended_at: Optional[datetime] = None
    latency_ms: Optional[int] = None
    model_name: Optional[str] = None
    token_usage: dict[str, int] = Field(default_factory=dict)
    issue_ids: list[str] = Field(default_factory=list)


class AgentError(BaseModel):
    node_name: str
    error_type: str
    message: str


class QuizAgentState(TypedDict):
    workflow_id: str
    quiz_id: str
    project_id: str
    user_id: str
    job_id: Optional[str]
    mode: Literal["practice", "test-out"]
    learner_profile: Optional[dict]
    capability_ids: list[str]
    target_difficulty: int
    generation_objective: str
    evidence: list[EvidenceItem]
    evidence_sufficient: bool
    draft_quiz: Optional[QuizDraft]
    claims: list[EvidenceClaim]
    rule_review: Optional[ReviewResult]
    semantic_review: Optional[ReviewResult]
    arbitration: Optional[ArbitrationResult]
    debate_positions: list[DebatePosition]
    revision_request: Optional[RevisionRequest]
    debate_round: int
    final_quiz: Optional[QuizDraft]
    fallback_quiz: Optional[QuizDraft]
    final_decision: Optional[Literal["publish", "fallback"]]
    trace: list[AgentTraceEvent]
    errors: list[AgentError]
