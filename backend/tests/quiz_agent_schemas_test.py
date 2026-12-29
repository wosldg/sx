import pytest
from pydantic import ValidationError

from app.agents.quiz.schemas import EvidenceClaim, QuizDraft


def test_quiz_draft_requires_three_to_four_unique_options():
    with pytest.raises(ValidationError):
        QuizDraft(
            question="如何处理无证据回答？",
            options=["直接回答", "直接回答"],
            correct_option=0,
            feedback="应当可信降级。",
            citations=["e-1"],
        )


def test_evidence_claim_requires_source_and_exact_span():
    with pytest.raises(ValidationError):
        EvidenceClaim(
            claim_id="claim-1",
            text="无证据时应可信降级",
            target_path="feedback",
            claim_type="feedback",
            source_ids=[],
            evidence_spans=[],
        )
