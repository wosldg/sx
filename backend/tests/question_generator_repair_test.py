import json

import pytest

from app.services.question_generator import QuestionGenerator


class RepairingQuestionGenerator(QuestionGenerator):
    def __init__(self, responses: list[str]) -> None:
        super().__init__(ai_client=None)  # type: ignore[arg-type]
        self.responses = responses
        self.prompts: list[str] = []

    async def _call_llm(self, prompt: str, skill_id: str) -> str:
        self.prompts.append(prompt)
        index = len(self.prompts) - 1
        return self.responses[index]


def _empty_skill(skill_id: str, name: str) -> dict:
    return {
        "id": skill_id,
        "name": name,
        "target_level": 3,
        "priority": 90,
        "prereqs": [],
        "modules": [],
        "bank": [],
    }


@pytest.mark.asyncio
async def test_generate_all_empty_repairs_invalid_batch_json_before_fallbacks():
    generator = RepairingQuestionGenerator(
        [
            '{"questions_by_skill":{"eval":[{"id":"eval_q1","scene":"批量坏 JSON 场景","options":[{"text":"A","level":1}],',
            json.dumps(
                {
                    "questions_by_skill": {
                        "eval": [
                            {
                                "id": "eval_q1",
                                "scene": "批量修复后的真实工作场景题目，要求结合证据判断处理方案",
                                "options": [
                                    {"text": "继续沿用现有方案", "level": 1},
                                    {"text": "修复 JSON 并补充验证", "level": 4},
                                ],
                                "difficulty": 1,
                            }
                        ],
                        "rag": [
                            {
                                "id": "rag_q1",
                                "scene": "RAG 修复后的真实工作场景题目，要求结合证据判断处理方案",
                                "options": [
                                    {"text": "继续沿用现有方案", "level": 1},
                                    {"text": "修复 JSON 并补充验证", "level": 4},
                                ],
                                "difficulty": 1,
                            }
                        ],
                    }
                },
                ensure_ascii=False,
            ),
        ]
    )
    skills = [_empty_skill("eval", "效果评估"), _empty_skill("rag", "RAG")]

    result = await generator.generate_all_empty(skills, {})

    assert len(generator.prompts) == 2
    assert result["eval"][0]["scene"] == "批量修复后的真实工作场景题目，要求结合证据判断处理方案"
    assert result["rag"][0]["scene"] == "RAG 修复后的真实工作场景题目，要求结合证据判断处理方案"


@pytest.mark.asyncio
async def test_generate_all_empty_uses_local_fallbacks_when_batch_repair_fails():
    generator = RepairingQuestionGenerator(
        [
            '{"questions_by_skill":{"eval":[{"id":"eval_q1","scene":"批量坏 JSON 场景","options":[{"text":"A","level":1}],',
            "仍然不是 JSON",
        ]
    )
    skills = [_empty_skill("eval", "效果评估"), _empty_skill("rag", "RAG")]

    result = await generator.generate_all_empty(skills, {})

    assert len(generator.prompts) == 2
    assert result["eval"][0]["id"] == "eval_q1"
    assert result["rag"][0]["id"] == "rag_q1"
    assert skills[0]["bank"] == result["eval"]
    assert skills[1]["bank"] == result["rag"]
