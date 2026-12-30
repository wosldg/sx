"""LLM 出题管线 — 为无题库的技能生成场景选择题 + 审核。

流程:
 批量技能信息 → 一次 LLM 调用生成所有题目 → 规则审核 → 返回
"""

from __future__ import annotations

import json
import logging
import re
from typing import Any

from app.ai.client import ProfileAIClient
from app.ai.prompts import BATCH_QUESTION_GEN_PROMPT, JSON_REPAIR_PROMPT, QUESTION_GEN_PROMPT

logger = logging.getLogger(__name__)


def review_questions(questions: list[dict]) -> tuple[bool, list[str]]:
    """规则审核 — 不调用 LLM，纯代码检查题目质量。

    返回: (passed, issues)
    """
    issues: list[str] = []

    if len(questions) < 1:
        issues.append("题目数量为 0")
        return False, issues

    for i, q in enumerate(questions):
        scene = q.get("scene", "")
        options = q.get("options", [])

        if len(scene) < 10:
            issues.append(f"第{i+1}题场景描述过短 ({len(scene)} 字)")
        if len(options) < 2:
            issues.append(f"第{i+1}题选项少于 2 个")
        if len(options) > 5:
            issues.append(f"第{i+1}题选项超过 5 个")

        # 检查选项等级是否在有效范围
        levels = [o.get("level", 0) for o in options]
        if any(l < 1 or l > 5 for l in levels):
            issues.append(f"第{i+1}题选项等级超出 1-5 范围")

        # 检查是否有重复选项
        texts = [o.get("text", "") for o in options]
        if len(texts) != len(set(texts)):
            issues.append(f"第{i+1}题存在重复选项")

        # 检查 id 格式
        if not q.get("id"):
            issues.append(f"第{i+1}题缺少 id")

    return len(issues) == 0, issues


def _extract_json_object(content: str) -> dict[str, Any] | None:
    text = re.sub(r"^```(?:json)?\s*|\s*```$", "", content.strip(), flags=re.IGNORECASE)
    try:
        value = json.loads(text)
        if isinstance(value, dict):
            return value
    except json.JSONDecodeError:
        pass

    start = text.find("{")
    if start >= 0:
        decoder = json.JSONDecoder()
        try:
            value, _ = decoder.raw_decode(text[start:])
        except json.JSONDecodeError:
            return None
        if isinstance(value, dict):
            return value
    return None


class QuestionGenerator:
    """为 graph_v1.json 中的技能生成场景选择题。"""

    MAX_RETRIES = 3

    def __init__(self, ai_client: ProfileAIClient | None = None) -> None:
        self._client = ai_client or ProfileAIClient()

    @staticmethod
    def _build_repair_prompt(prompt: str, invalid_content: str) -> str:
        return "\n\n".join(
            [
                prompt,
                "上一个响应不是合法 JSON，请修复后只返回 JSON 对象。",
                "上一个响应：",
                invalid_content.strip(),
                JSON_REPAIR_PROMPT,
            ]
        )

    async def generate_for_skill(
        self,
        skill: dict[str, Any],
        levels: dict[str, dict],
    ) -> list[dict[str, Any]]:
        """为一个技能生成 3 道场景选择题。"""
        skill_id = skill["id"]
        skill_name = skill["name"]
        target = skill["target_level"]

        # 已有哪些题
        existing = json.dumps(skill.get("bank", []), ensure_ascii=False, indent=2)

        # 构建 prompt（手动替换，避免 JSON {} 和 .format() 冲突）
        prompt = QUESTION_GEN_PROMPT
        prompt = prompt.replace("{skill_name}", skill_name)
        prompt = prompt.replace("{target_level}", str(target))
        prompt = prompt.replace("{priority}", str(skill["priority"]))
        prompt = prompt.replace("{prereqs}", ", ".join(skill.get("prereqs", [])) or "无")
        prompt = prompt.replace("{modules}", ", ".join(m["title"] for m in skill.get("modules", [])) or "无")
        prompt = prompt.replace("{l1_desc}", levels.get("1", {}).get("desc", ""))
        prompt = prompt.replace("{l2_desc}", levels.get("2", {}).get("desc", ""))
        prompt = prompt.replace("{l3_desc}", levels.get("3", {}).get("desc", ""))
        prompt = prompt.replace("{l4_desc}", levels.get("4", {}).get("desc", ""))
        prompt = prompt.replace("{l5_desc}", levels.get("5", {}).get("desc", ""))
        prompt = prompt.replace("{existing_questions}", existing)

        for attempt in range(1, self.MAX_RETRIES + 1):
            try:
                content = await self._call_llm(prompt, skill_id)
                try:
                    questions = self._parse_questions(content, skill_id)
                except (json.JSONDecodeError, ValueError, TypeError, AttributeError):
                    repair_prompt = self._build_repair_prompt(prompt, content)
                    repaired_content = await self._call_llm(repair_prompt, skill_id)
                    questions = self._parse_questions(repaired_content, skill_id)
                passed, issues = review_questions(questions)

                if passed:
                    logger.info(
                        "%s: generated %d questions (attempt %d)",
                        skill_id, len(questions), attempt,
                    )
                    return questions

                logger.warning(
                    "%s: review failed (attempt %d): %s",
                    skill_id, attempt, "; ".join(issues),
                )

                # 最后一次尝试不重试
                if attempt < self.MAX_RETRIES:
                    continue

            except Exception as exc:
                logger.error("%s: generation failed (attempt %d): %s", skill_id, attempt, exc)
                if attempt >= self.MAX_RETRIES:
                    raise

        # 所有重试耗尽 → 返回一道兜底题
        logger.error("%s: exhausted %d retries, returning fallback question", skill_id, self.MAX_RETRIES)
        return [{
            "id": f"{skill_id}_q1",
            "scene": f"请描述你在 {skill_name} 方面的实际经验",
            "options": [
                {"text": "没有接触过", "level": 1},
                {"text": "了解基础概念", "level": 2},
                {"text": "有实际项目经验", "level": 3},
                {"text": "能独立设计方案", "level": 4},
            ],
            "difficulty": 1,
        }]

    async def generate_all_empty(
        self,
        skills: list[dict[str, Any]],
        levels: dict[str, dict],
    ) -> dict[str, list[dict[str, Any]]]:
        """为所有 bank 为空的技能批量生成题目。一次 LLM 调用生成所有题目。"""
        empty_skills = [s for s in skills if not self._has_real_scene_questions(s)]
        if not empty_skills:
            return {}

        logger.info("Batch generating questions for %d skills", len(empty_skills))

        # 构建批量 prompt
        skills_info_parts = []
        for s in empty_skills:
            modules_str = ", ".join(m["title"] for m in s.get("modules", [])) or "无"
            prereqs_str = ", ".join(s.get("prereqs", [])) or "无"
            skills_info_parts.append(
                f"- 技能ID: {s['id']}\n"
                f"  名称: {s['name']}\n"
                f"  目标等级: L{s['target_level']}, 优先级: {s['priority']}\n"
                f"  前置技能: {prereqs_str}\n"
                f"  学习模块: {modules_str}"
            )
        skills_info = "\n".join(skills_info_parts)

        prompt = BATCH_QUESTION_GEN_PROMPT
        prompt = prompt.replace("{l1_desc}", levels.get("1", {}).get("desc", ""))
        prompt = prompt.replace("{l2_desc}", levels.get("2", {}).get("desc", ""))
        prompt = prompt.replace("{l3_desc}", levels.get("3", {}).get("desc", ""))
        prompt = prompt.replace("{l4_desc}", levels.get("4", {}).get("desc", ""))
        prompt = prompt.replace("{l5_desc}", levels.get("5", {}).get("desc", ""))
        prompt = prompt.replace("{skills_info}", skills_info)

        results: dict[str, list[dict]] = {}

        try:
            content = await self._call_llm(prompt, "batch")
            try:
                parsed = self._parse_batch_questions(content)
            except (json.JSONDecodeError, ValueError, TypeError, AttributeError):
                repair_prompt = self._build_repair_prompt(prompt, content)
                repaired_content = await self._call_llm(repair_prompt, "batch")
                parsed = self._parse_batch_questions(repaired_content)

            # 为每个技能填充结果
            for s in empty_skills:
                skill_id = s["id"]
                questions = parsed.get(skill_id, [])

                # 审核并兜底
                if questions:
                    passed, issues = review_questions(questions)
                    if not passed:
                        logger.warning("Batch review failed for %s: %s", skill_id, issues)
                        questions = self._fallback_questions(s)
                else:
                    questions = self._fallback_questions(s)

                results[skill_id] = questions
                s["bank"] = questions

            logger.info("Batch generation complete: %d skills", len(results))

        except Exception as exc:
            logger.error("Batch generation failed: %s", exc)
            # Demo/runtime safety: do not keep the page blocked by one LLM call
            # per skill after the batch prompt already failed.
            for s in empty_skills:
                questions = self._fallback_questions(s)
                results[s["id"]] = questions
                s["bank"] = questions

        return results

    @staticmethod
    def _has_real_scene_questions(skill: dict[str, Any]) -> bool:
        bank = skill.get("bank", [])
        if not isinstance(bank, list):
            return False
        for question in bank:
            try:
                difficulty = int(question.get("difficulty", 1))
            except (TypeError, ValueError):
                difficulty = 1
            if difficulty >= 1:
                return True
        return False

    def _parse_batch_questions(self, content: str) -> dict[str, list[dict[str, Any]]]:
        """解析批量生成的 JSON。"""
        data = _extract_json_object(content)
        if data is None:
            raise json.JSONDecodeError("Invalid JSON payload", content, 0)

        result = {}
        questions_by_skill = data.get("questions_by_skill", {})

        for skill_id, questions in questions_by_skill.items():
            if not isinstance(questions, list):
                continue
            # 确保每题有正确的 id
            for i, q in enumerate(questions):
                if not q.get("id") or not q["id"].startswith(skill_id):
                    q["id"] = f"{skill_id}_q{i+1}"
                if "difficulty" not in q:
                    q["difficulty"] = i + 1
            result[skill_id] = questions

        return result

    def _fallback_questions(self, skill: dict[str, Any]) -> list[dict[str, Any]]:
        """兜底题目。"""
        skill_id = skill["id"]
        skill_name = skill["name"]
        return [{
            "id": f"{skill_id}_q1",
            "scene": f"你在学习 {skill_name} 时遇到了一个实际问题，你会怎么处理？",
            "options": [
                {"text": "查阅文档或搜索解决方案", "level": 2},
                {"text": "按照教程或示例代码尝试", "level": 3},
                {"text": "分析问题根因并独立解决", "level": 4},
            ],
            "difficulty": 1,
        }]

    async def _call_llm(self, prompt: str, skill_id: str) -> str:
        """调用 LLM 生成题目，带 JSON repair。"""
        messages = [
            {"role": "system", "content": "你是一个教学出题专家。只返回 JSON，不要 Markdown 代码围栏。"},
            {"role": "user", "content": prompt},
        ]

        try:
            response = await self._client._client.chat.completions.create(
                model=self._client._model,
                messages=messages,
                temperature=0.7,
                max_tokens=2048,
                stream=False,
                timeout=60,
                extra_body={
                    "chat_template_kwargs": {
                        "enable_thinking": self._client._enable_thinking,
                    },
                },
            )
            content = response.choices[0].message.content
            if not content or not content.strip():
                raise ValueError("empty response from LLM")

            # 处理可能的 markdown 代码围栏
            text = content.strip()
            if text.startswith("```"):
                lines = text.split("\n")
                text = "\n".join(lines[1:]) if len(lines) > 1 else text
                if text.endswith("```"):
                    text = text[:-3]
            return text.strip()

        except Exception as exc:
            logger.error("LLM call failed for %s: %s: %s", skill_id, type(exc).__name__, exc)
            raise RuntimeError(f"LLM generation failed for {skill_id}") from exc

    def _parse_questions(
        self, content: str, skill_id: str
    ) -> list[dict[str, Any]]:
        """解析 LLM 返回的 JSON，提取 questions 数组。"""
        try:
            data = json.loads(content)
        except json.JSONDecodeError:
            # 尝试提取 JSON 对象
            import re
            m = re.search(r'\{.*\}', content, re.DOTALL)
            if m:
                data = json.loads(m.group())
            else:
                raise

        questions = data.get("questions", [])
        if not isinstance(questions, list):
            raise ValueError("questions is not a list")

        # 确保每题有正确的 id 前缀
        for i, q in enumerate(questions):
            if not q.get("id") or not q["id"].startswith(skill_id):
                q["id"] = f"{skill_id}_q{i+1}"
            if "difficulty" not in q:
                q["difficulty"] = i + 1

        return questions
