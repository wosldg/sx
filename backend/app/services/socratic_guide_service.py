import uuid
from enum import Enum
from typing import List, Dict, Any, Optional
from dataclasses import dataclass, field
from datetime import datetime


class SessionState(Enum):
    CREATED = "created"
    GUIDING = "guiding"
    COMPLETED = "completed"
    ABANDONED = "abandoned"


class StepType(Enum):
    INTRO = "introduction"
    CONCEPT = "concept"
    APPLICATION = "application"
    THINKING = "thinking"
    SUMMARY = "summary"


@dataclass
class GuideStep:
    step_id: int
    step_type: str
    prompt: str
    hint: Optional[str] = None
    user_answer: Optional[str] = None
    user_reasoning: Optional[str] = None
    feedback: Optional[str] = None
    is_correct: Optional[bool] = None
    next_step_required: bool = True
    created_at: datetime = field(default_factory=datetime.now)


@dataclass
class GuideSession:
    session_id: str
    user_id: str
    question: str
    question_type: str
    knowledge_points: List[str]
    hint_intensity: float = 0.5
    session_state: SessionState = SessionState.CREATED
    current_step: int = 0
    steps: List[GuideStep] = field(default_factory=list)
    created_at: datetime = field(default_factory=datetime.now)
    updated_at: datetime = field(default_factory=datetime.now)


class SocraticGuideService:
    def __init__(self):
        self.sessions: Dict[str, GuideSession] = {}
        self.step_prompts = {
            StepType.INTRO: {
                "knowledge": "让我们一起探索这个知识点。首先，请用你自己的话描述一下{knowledge_point}的核心概念是什么？",
                "calculation": "让我们一步步解决这道题。首先，请先分析题目：已知条件有哪些？题目要求我们求什么？",
                "proof": "让我们一起完成这个证明。首先，请说明这个命题涉及的关键概念和已知条件是什么？",
                "application": "让我们一起探索这个应用场景。首先，请描述你对{knowledge_point}在实际场景中应用的理解？",
                "programming": "让我们一起实现这个编程任务。首先，请分析这个任务的需求和实现思路？",
            },
            StepType.CONCEPT: {
                "knowledge": "很好！现在请解释{knowledge_point}的核心原理是什么？它的数学表达或形式化定义是什么？",
                "calculation": "很好！现在请详细说明{knowledge_point}的计算原理和关键公式是什么？",
                "proof": "很好！现在请回顾相关的定理和定义，这些对证明有什么帮助？",
                "application": "很好！现在请解释{knowledge_point}的核心原理，这对应用非常重要。",
                "programming": "很好！现在请说明实现这个功能需要用到哪些关键概念和技术？",
            },
            StepType.APPLICATION: {
                "knowledge": "很好！现在请举例说明{knowledge_point}在实际中的一个应用场景，并解释为什么它适用于这个场景？",
                "calculation": "很好！现在请尝试用{knowledge_point}的方法解决这个具体问题，写出你的计算过程。",
                "proof": "很好！现在请尝试写出证明的第一步，或者描述你的证明思路。",
                "application": "很好！现在请详细描述如何将{knowledge_point}应用到具体场景中，包括具体步骤。",
                "programming": "很好！现在请写出核心代码实现，并解释每个关键步骤的作用。",
            },
            StepType.THINKING: {
                "knowledge": "很好！现在请思考：{knowledge_point}有哪些局限性？在什么情况下可能不适用？",
                "calculation": "很好！现在请思考：如果问题条件变化，你的解法需要如何调整？有哪些边界情况需要考虑？",
                "proof": "很好！现在请思考：这个证明是否有其他方法？不同方法有什么优缺点？",
                "application": "很好！现在请思考：在实际应用中，{knowledge_point}可能遇到哪些挑战和问题？如何解决？",
                "programming": "很好！现在请思考：你的代码有什么优化空间？如何提高效率和健壮性？",
            },
            StepType.SUMMARY: {
                "knowledge": "很好！现在请总结一下今天的学习内容，包括{knowledge_point}的核心要点和你的收获。",
                "calculation": "很好！现在请总结一下解决这类问题的通用方法和关键步骤。",
                "proof": "很好！现在请总结一下这个证明的关键步骤和用到的核心思想。",
                "application": "很好！现在请总结一下{knowledge_point}的应用方法和实际价值。",
                "programming": "很好！现在请总结一下这个编程任务的实现要点和最佳实践。",
            },
        }

    def create_session(self, user_id: str, question: str, question_type: str,
                      knowledge_points: List[str], hint_intensity: float = 0.5) -> GuideSession:
        session_id = str(uuid.uuid4())
        session = GuideSession(
            session_id=session_id,
            user_id=user_id,
            question=question,
            question_type=question_type,
            knowledge_points=knowledge_points,
            hint_intensity=min(max(0.1, hint_intensity), 1.0),
        )
        self.sessions[session_id] = session
        return session

    def calculate_hint_intensity(self, portrait: Dict[str, Any], knowledge_points: List[str]) -> float:
        base_intensity = 0.5

        knowledge_level = portrait.get("knowledge_level", {})
        weakness = portrait.get("weakness", [])

        for kp in knowledge_points:
            if kp in weakness:
                base_intensity += 0.2

        cognitive_style = portrait.get("cognitive_style", "")
        if cognitive_style in ["visual", "verbal"]:
            base_intensity += 0.1

        return min(max(0.1, base_intensity), 0.9)

    async def start_guide(self, session_id: str) -> dict:
        session = self.sessions.get(session_id)
        if not session:
            return {"error": "会话不存在"}

        session.session_state = SessionState.GUIDING
        session.current_step = 1

        first_step = await self._generate_first_step(session)
        session.steps.append(first_step)

        return {
            "session_id": session.session_id,
            "current_step": session.current_step,
            "total_steps": 5,
            "step_type": first_step.step_type,
            "prompt": first_step.prompt,
            "hint": first_step.hint,
        }

    async def _generate_first_step(self, session: GuideSession) -> GuideStep:
        prompt_template = self.step_prompts[StepType.INTRO].get(session.question_type,
            self.step_prompts[StepType.INTRO]["knowledge"])

        knowledge_point = session.knowledge_points[0] if session.knowledge_points else "知识点"
        prompt = prompt_template.format(knowledge_point=knowledge_point)

        hint = self._generate_hint(session, StepType.INTRO)

        return GuideStep(
            step_id=1,
            step_type=StepType.INTRO.value,
            prompt=prompt,
            hint=hint,
        )

    def _generate_hint(self, session: GuideSession, step_type: StepType) -> Optional[str]:
        if session.hint_intensity < 0.3:
            return None

        hints = {
            StepType.INTRO: "提示：可以从定义、核心思想、应用场景等方面入手",
            StepType.CONCEPT: "提示：可以从数学原理、算法流程、关键特性等方面思考",
            StepType.APPLICATION: "提示：可以分步骤思考，先分析问题，再设计解决方案",
            StepType.THINKING: "提示：可以考虑边界情况、优化空间、替代方案等",
            StepType.SUMMARY: "提示：总结时要突出重点，简明扼要",
        }

        base_hint = hints.get(step_type, "")

        if session.hint_intensity > 0.7:
            base_hint += " 如果遇到困难，可以回顾前面的学习内容。"

        return base_hint

    async def submit_step(self, session_id: str, step_id: int, user_answer: str,
                         user_reasoning: str = "") -> dict:
        session = self.sessions.get(session_id)
        if not session:
            return {"error": "会话不存在"}

        if session.current_step != step_id:
            return {"error": "步骤不匹配"}

        step = session.steps[step_id - 1]
        step.user_answer = user_answer
        step.user_reasoning = user_reasoning

        feedback, is_correct = await self._evaluate_answer(session, step, user_answer)
        step.feedback = feedback
        step.is_correct = is_correct

        # 答错：停留在当前步骤等待学生重试，不推进 current_step，
        # 否则前端弹窗重试时会被按下一步的问题评估（前后端步骤状态错位）
        if not is_correct:
            return {
                "session_id": session.session_id,
                "current_step": step_id,
                "is_last_step": False,
                "feedback": feedback,
                "is_correct": False,
            }

        if step_id >= 5:
            session.session_state = SessionState.COMPLETED
            return {
                "session_id": session.session_id,
                "current_step": step_id,
                "is_last_step": True,
                "feedback": feedback,
                "is_correct": is_correct,
                "session_state": session.session_state.value,
            }

        next_step = await self._generate_next_step(session, step_id + 1)
        session.steps.append(next_step)
        session.current_step = step_id + 1

        return {
            "session_id": session.session_id,
            "current_step": step_id,
            "is_last_step": False,
            "feedback": feedback,
            "is_correct": is_correct,
            "next_step": {
                "step_id": step_id + 1,
                "step_type": next_step.step_type,
                "prompt": next_step.prompt,
                "hint": next_step.hint,
            },
        }

    async def _evaluate_answer(self, session: GuideSession, step: GuideStep,
                               user_answer: str) -> tuple:
        from app.services.llm_service import llm_service

        evaluation_prompt = f"""
你是一个专业的导师，请评估学生的回答。

问题类型：{session.question_type}
知识点：{', '.join(session.knowledge_points)}
步骤类型：{step.step_type}
导师提问：{step.prompt}
学生回答：{user_answer}

请给出：
1. 是否正确（True/False）
2. 详细的反馈意见，指出优点和改进空间（反馈中可给出正确思路的提示，但不要直接给出完整答案）

格式要求：feedback 中涉及数学公式时必须使用 LaTeX 格式（行内公式用 $...$ 包裹，每个公式保持在同一行），不要用 Unicode 特殊符号。

输出格式：
{{"is_correct": true/false, "feedback": "详细反馈内容"}}
"""

        try:
            result = await llm_service.generate(evaluation_prompt, temperature=0.3, max_tokens=1000)
            if result:
                import json
                text = result.strip()
                # 剥离可能的 ```json ... ``` 代码围栏
                if text.startswith("```"):
                    text = text.split("\n", 1)[1] if "\n" in text else text
                    if text.rstrip().endswith("```"):
                        text = text.rstrip()[:-3]
                try:
                    data = json.loads(text.strip())
                    return data.get("feedback", "回答已记录"), bool(data.get("is_correct", True))
                except Exception:
                    return result, True
        except Exception:
            pass

        if len(user_answer) >= 10:
            return "回答已记录，继续下一步！", True
        return "请提供更详细的回答", False

    async def _generate_next_step(self, session: GuideSession, step_id: int) -> GuideStep:
        step_types = [StepType.INTRO, StepType.CONCEPT, StepType.APPLICATION,
                     StepType.THINKING, StepType.SUMMARY]

        if step_id <= len(step_types):
            step_type = step_types[step_id - 1]
        else:
            step_type = StepType.SUMMARY

        prompt_template = self.step_prompts[step_type].get(session.question_type,
            self.step_prompts[step_type]["knowledge"])

        knowledge_point = session.knowledge_points[0] if session.knowledge_points else "知识点"
        prompt = prompt_template.format(knowledge_point=knowledge_point)

        hint = self._generate_hint(session, step_type)

        return GuideStep(
            step_id=step_id,
            step_type=step_type.value,
            prompt=prompt,
            hint=hint,
        )

    async def get_review(self, session_id: str) -> dict:
        session = self.sessions.get(session_id)
        if not session:
            return {"error": "会话不存在"}

        from app.services.llm_service import llm_service

        steps_summary = "\n".join([
            f"步骤{step.step_id} ({step.step_type}):\n  问题: {step.prompt}\n  回答: {step.user_answer}\n  反馈: {step.feedback}"
            for step in session.steps
        ])

        review_prompt = f"""
你是一个专业的学习导师，请根据以下对话记录为学生提供学习复盘。

原始问题：{session.question}
问题类型：{session.question_type}
知识点：{', '.join(session.knowledge_points)}

对话记录：
{steps_summary}

请提供：
1. 学习亮点（做得好的地方）
2. 需要改进的地方
3. 下一步学习建议
4. 相关资源推荐

输出格式：
{{
  "highlights": ["亮点1", "亮点2"],
  "improvements": ["改进1", "改进2"],
  "suggestions": ["建议1", "建议2"],
  "resources": ["资源1", "资源2"]
}}
"""

        try:
            result = await llm_service.generate(review_prompt, temperature=0.4, max_tokens=2000)
            if result:
                import json
                try:
                    data = json.loads(result)
                    return {
                        "session_id": session.session_id,
                        "review": data,
                        "completed_steps": len(session.steps),
                        "total_steps": 5,
                    }
                except:
                    return {
                        "session_id": session.session_id,
                        "review": {"summary": result},
                        "completed_steps": len(session.steps),
                        "total_steps": 5,
                    }
        except:
            pass

        return {
            "session_id": session.session_id,
            "review": {
                "highlights": ["完成了全部学习步骤"],
                "improvements": [],
                "suggestions": ["继续练习相关题目", "复习核心概念"],
                "resources": [],
            },
            "completed_steps": len(session.steps),
            "total_steps": 5,
        }

    def abandon_session(self, session_id: str) -> dict:
        session = self.sessions.get(session_id)
        if not session:
            return {"error": "会话不存在"}

        session.session_state = SessionState.ABANDONED
        session.updated_at = datetime.now()

        return {
            "session_id": session.session_id,
            "session_state": session.session_state.value,
            "completed_steps": len(session.steps),
        }


socratic_guide_service = SocraticGuideService()
