from __future__ import annotations

from app.agents.quiz.graph import build_quiz_workflow
from app.agents.quiz.ports import QuizWorkflowAgents
from app.agents.quiz.schemas import (
    EvidenceClaim,
    EvidenceItem,
    QuizDraft,
    ReviewResult,
)


def initial_state() -> dict:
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
        "evidence": [],
        "evidence_sufficient": False,
        "draft_quiz": None,
        "claims": [],
        "rule_review": None,
        "semantic_review": None,
        "arbitration": None,
        "debate_positions": [],
        "revision_request": None,
        "debate_round": 0,
        "final_quiz": None,
        "final_decision": None,
        "trace": [],
        "errors": [],
        "fallback_quiz": QuizDraft(
            question="知识库没有足够证据时，系统应如何处理回答？",
            options=["明确拒答或可信降级", "直接编造答案", "随机引用文档"],
            correct_option=0,
            feedback="证据不足时不能强行生成确定性结论。",
            citations=["fallback-policy"],
        ),
    }


async def retrieve(state):
    return {
        "evidence": [
            EvidenceItem(
                id="e-1",
                source_name="课程知识库",
                text="无证据时应拒答或降级。",
            )
        ],
        "evidence_sufficient": True,
    }


async def generate(state):
    return {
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
                text="无证据时应采取可信处理",
                target_path="question",
                claim_type="stem",
                source_ids=["e-1"],
                evidence_spans=["无证据时应拒答或降级"],
            ),
            EvidenceClaim(
                claim_id="claim-feedback",
                text="无证据时应拒答或可信降级",
                target_path="feedback",
                claim_type="feedback",
                source_ids=["e-1"],
                evidence_spans=["无证据时应拒答或降级"],
            ),
        ],
    }


async def semantic_review(state):
    return {
        "semantic_review": ReviewResult(
            reviewer="semantic",
            passed=True,
            score=1.0,
            issues=[],
            claim_verdicts={
                "claim-question": "supported",
                "claim-feedback": "supported",
            },
        )
    }


async def debate_response(state):
    raise AssertionError("debate must not run on the direct publish path")


async def test_graph_publishes_when_both_reviews_pass():
    graph = build_quiz_workflow(
        QuizWorkflowAgents(
            retrieve=retrieve,
            generate=generate,
            semantic_review=semantic_review,
            generator_response=debate_response,
        )
    )

    result = await graph.ainvoke(initial_state())

    assert result["final_decision"] == "publish"
    assert result["final_quiz"].citations == ["e-1"]
    assert result["debate_round"] == 0
    assert [event.node_name for event in result["trace"]] == [
        "diagnose_and_retrieve",
        "generate_quiz",
        "rule_review",
        "semantic_review",
        "arbitrate_reviews",
        "safety_gate",
        "publish",
    ]


async def test_graph_uses_trusted_fallback_when_evidence_is_insufficient():
    generation_called = False

    async def should_not_generate(state):
        nonlocal generation_called
        generation_called = True
        raise AssertionError("generation must not run without evidence")

    graph = build_quiz_workflow(
        QuizWorkflowAgents(
            retrieve=lambda state: _empty_retrieval(state),
            generate=should_not_generate,
            semantic_review=semantic_review,
            generator_response=debate_response,
        )
    )

    result = await graph.ainvoke(initial_state())

    assert generation_called is False
    assert result["final_decision"] == "fallback"
    assert result["final_quiz"].citations == ["fallback-policy"]
    assert [event.node_name for event in result["trace"]] == [
        "diagnose_and_retrieve",
        "trusted_fallback",
    ]


async def test_graph_preserves_role_specific_fallback_quiz():
    role_fallback = QuizDraft(
        question="免修能力挑战：岗位专用可信降级题目",
        options=["选项一", "选项二", "选项三"],
        correct_option=0,
        feedback="岗位能力题应保留岗位上下文。",
        citations=["role-fallback"],
    )
    state = initial_state()
    state["fallback_quiz"] = role_fallback

    graph = build_quiz_workflow(
        QuizWorkflowAgents(
            retrieve=lambda state: _empty_retrieval(state),
            generate=lambda state: generate(state),
            semantic_review=semantic_review,
            generator_response=debate_response,
        )
    )

    result = await graph.ainvoke(state)

    assert result["final_decision"] == "fallback"
    assert result["final_quiz"].question == role_fallback.question
    assert result["final_quiz"].citations == ["role-fallback"]


async def _empty_retrieval(state):
    return {"evidence": [], "evidence_sufficient": False}


async def test_graph_repairs_once_and_publishes_after_second_review():
    generation_calls = 0
    semantic_calls = 0

    async def generate_with_one_bad_draft(state):
        nonlocal generation_calls
        generation_calls += 1
        draft = await generate(state)
        if generation_calls == 1:
            draft["draft_quiz"] = draft["draft_quiz"].model_copy(
                update={"citations": ["missing-evidence"]}
            )
        return draft

    async def semantic_review_after_generation(state):
        nonlocal semantic_calls
        semantic_calls += 1
        return await semantic_review(state)

    async def accept_challenge(state):
        positions = [
            position.model_copy(
                update={
                    "generator_position": "accept_and_revise",
                    "generator_rationale": "接受审核意见，移除无效引用。",
                    "arbitration_verdict": "challenge_upheld",
                    "arbitration_rationale": "无效引用必须修正。",
                }
            )
            for position in state["debate_positions"]
        ]
        return {"debate_positions": positions}

    graph = build_quiz_workflow(
        QuizWorkflowAgents(
            retrieve=retrieve,
            generate=generate_with_one_bad_draft,
            semantic_review=semantic_review_after_generation,
            generator_response=accept_challenge,
        )
    )

    result = await graph.ainvoke(initial_state())

    assert generation_calls == 2
    assert semantic_calls == 2
    assert result["debate_round"] == 1
    assert result["final_decision"] == "publish"
    assert "generator_response" in [event.node_name for event in result["trace"]]


async def test_graph_falls_back_after_one_unsuccessful_repair():
    generation_calls = 0

    async def always_invalid_generation(state):
        nonlocal generation_calls
        generation_calls += 1
        draft = await generate(state)
        draft["draft_quiz"] = draft["draft_quiz"].model_copy(
            update={"citations": ["missing-evidence"]}
        )
        return draft

    async def accept_but_fail_to_repair(state):
        return {"debate_positions": state["debate_positions"]}

    graph = build_quiz_workflow(
        QuizWorkflowAgents(
            retrieve=retrieve,
            generate=always_invalid_generation,
            semantic_review=semantic_review,
            generator_response=accept_but_fail_to_repair,
        )
    )

    result = await graph.ainvoke(initial_state())

    assert generation_calls == 2
    assert result["debate_round"] == 1
    assert result["final_decision"] == "fallback"
    assert [event.node_name for event in result["trace"]].count("generate_quiz") == 2


async def test_graph_falls_back_when_semantic_review_fails():
    async def semantic_review_failure(state):
        raise RuntimeError("semantic reviewer unavailable")

    async def should_not_repair(state):
        raise AssertionError("an unavailable reviewer must not trigger repair")

    graph = build_quiz_workflow(
        QuizWorkflowAgents(
            retrieve=retrieve,
            generate=generate,
            semantic_review=semantic_review_failure,
            generator_response=should_not_repair,
        )
    )

    result = await graph.ainvoke(initial_state())

    assert result["final_decision"] == "fallback"
    assert any(error.node_name == "semantic_review" for error in result["errors"])
    assert "generator_response" not in [event.node_name for event in result["trace"]]
