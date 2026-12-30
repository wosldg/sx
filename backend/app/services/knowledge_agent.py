"""
知识点辅导 Agent - 5节点状态机 + 分学科 Agentic RAG 链

状态机：识别(idntify) → 讲解(explain) → 举例(example) → 练习(practice) → 总结(summary)
代码管控跳转，防止死循环
分学科 RAG：学科路由(ML/DM) → 多查询教材检索 → 题库优先命中
"""
import uuid
import json
from typing import Dict, Any, Optional, List
from dataclasses import dataclass, field
from datetime import datetime

from app.services.llm_service import llm_service
from app.services.rag_service import rag_service
from app.services.question_analyzer import question_analyzer
from app.services.socratic_guide_service import socratic_guide_service
from app.services.cache_service import cache_service


# ─── 状态机定义 ──────────────────────────────────────────

TUTOR_STATES = ["identify", "explain", "example", "practice", "summary"]

STATE_PROMPTS = {
    "identify": {
        "prompt": "你是一个专业的辅导助手。请分析以下问题，识别核心知识点和学生可能的困惑点，然后给出针对性的指导。\n\n问题：{question}\n\n请输出：\n1. 核心知识点（JSON数组）\n2. 学生可能的困惑\n3. 建议的讲解方向",
        "temperature": 0.3,
        "max_tokens": 600,
    },
    "explain": {
        "prompt": "请详细解释以下知识点，结合教材内容进行深入讲解。\n\n知识点：{knowledge_point}\n\n请包含：\n1. 清晰的定义和核心概念\n2. 关键原理和数学表达\n3. 与相关知识点的联系",
        "temperature": 0.3,
        "max_tokens": 1500,
    },
    "example": {
        "prompt": "请为以下知识点提供3个由浅入深的例子，并逐步分析。\n\n知识点：{knowledge_point}\n\n请包含：\n1. 一个入门级例子\n2. 一个中级应用例子\n3. 一个综合/挑战级例子\n\n每个例子都需要详细步骤分析。",
        "temperature": 0.4,
        "max_tokens": 2000,
    },
    "practice": {
        "prompt": "请为以下知识点设计3道练习题，从简单到困难，并提供参考答案和解析。\n\n知识点：{knowledge_point}\n\n题目类型涵盖：概念理解、计算应用、综合分析",
        "temperature": 0.5,
        "max_tokens": 2000,
    },
    "summary": {
        "prompt": "请总结以下知识点的学习要点，生成一个结构化的学习总结。\n\n知识点：{knowledge_point}\n\n请包含：\n1. 核心要点回顾\n2. 常见易错点\n3. 拓展学习建议",
        "temperature": 0.3,
        "max_tokens": 1000,
    },
}


@dataclass
class TutorState:
    """辅导状态"""
    session_id: str
    user_id: str
    question: str
    current_state: str = "identify"
    knowledge_points: List[str] = field(default_factory=list)
    conversation_history: List[Dict[str, str]] = field(default_factory=list)
    created_at: datetime = field(default_factory=datetime.now)
    wrong_answer_count: int = 0  # 连续答错计数
    state_visits: Dict[str, int] = field(default_factory=lambda: {s: 0 for s in TUTOR_STATES})


class KnowledgeTutorAgent:
    """知识点辅导 Agent - 5节点状态机 + 分学科 RAG"""

    def __init__(self):
        self._sessions: Dict[str, TutorState] = {}

    def create_session(self, user_id: str, question: str) -> TutorState:
        """创建辅导会话"""
        session_id = str(uuid.uuid4())
        state = TutorState(
            session_id=session_id,
            user_id=user_id,
            question=question,
        )
        self._sessions[session_id] = state
        return state

    def get_session(self, session_id: str) -> Optional[TutorState]:
        return self._sessions.get(session_id)

    async def process(self, session_id: str, user_input: str = "") -> Dict[str, Any]:
        """
        处理辅导请求，按状态机推进

        Args:
            session_id: 会话ID
            user_input: 用户输入（可选，用于练习/总结阶段）

        Returns:
            状态机输出，包含当前状态、内容、下一步建议
        """
        state = self._sessions.get(session_id)
        if not state:
            return {"error": "会话不存在"}

        current = state.current_state

        # 意图检测：根据用户问题内容自动选择合适的状态
        if user_input:
            example_keywords = ['举例', '例子', '举个', '具体', '生活中的', '实际应用']
            practice_keywords = ['出一题', '练习题', '做一道', '考一考', '题目', '刷题']
            summary_keywords = ['总结', '复习', '回顾', '要点']
            explain_keywords = ['解释', '讲解', '什么是', '定义', '原理', '怎么', '为什么']

            if any(kw in user_input for kw in example_keywords):
                current = "example"
            elif any(kw in user_input for kw in practice_keywords):
                current = "practice"
            elif any(kw in user_input for kw in summary_keywords):
                current = "summary"
            elif any(kw in user_input for kw in explain_keywords):
                current = "explain"

        # 代码管控：防止状态机死循环
        state.state_visits[current] = state.state_visits.get(current, 0) + 1
        if state.state_visits[current] > 3:
            # 同一状态访问超过3次，跳过到下一状态
            next_idx = TUTOR_STATES.index(current) + 1
            if next_idx < len(TUTOR_STATES):
                current = TUTOR_STATES[next_idx]
                state.current_state = current

        # ─── 分学科 Agentic RAG 检索 ───
        rag_context = ""
        kp_name = ""
        if state.knowledge_points:
            kp_name = state.knowledge_points[0]
            try:
                grounding = rag_service.build_grounding_context(kp_name)
                if grounding.get("flat_knowledge_text"):
                    rag_context = grounding["flat_knowledge_text"]
            except Exception:
                pass

        # ─── 检查缓存 ───
        cache_key = f"{current}:{kp_name}"
        cached = cache_service.get(cache_key)
        if cached and not user_input:
            # 命中缓存，直接返回
            return {
                "session_id": session_id,
                "state": current,
                "content": cached,
                "next_state": self._get_next_state(current),
                "from_cache": True,
                "knowledge_point": kp_name,
            }

        # ─── 状态机执行 ───
        step_config = STATE_PROMPTS.get(current, STATE_PROMPTS["identify"])
        prompt = step_config["prompt"].format(
            question=state.question,
            knowledge_point=kp_name or "通用知识点",
        )

        # 如果有 RAG 上下文，注入到 prompt
        if rag_context:
            prompt = f"【知识库内容】\n{rag_context[:2000]}\n\n{prompt}"

        # 如果有对话历史
        if state.conversation_history:
            history_text = "\n".join([
                f"{'用户' if h['role'] == 'user' else 'AI'}：{h['content']}"
                for h in state.conversation_history[-6:]  # 最近6轮
            ])
            prompt = f"【对话历史】\n{history_text}\n\n{prompt}"

        # 统一格式要求：数学公式必须用 LaTeX（避免 Unicode 特殊符号在前端显示为乱码）
        if current in ("explain", "example", "practice", "summary"):
            prompt = prompt + (
                "\n\n【格式要求】"
                "所有数学公式必须使用 LaTeX 格式书写：行内公式用 $...$ 包裹，独立公式用 $$...$$ 包裹（每个公式保持在同一行）。"
                "不要用 Unicode 特殊符号（如 ′ ² ³ √ ≤ ≥ ± → 等）代替公式，变量、函数与运算符号一律用标准 LaTeX 记法（如 $f'(x)$、$x^2$、$\\sqrt{2}$、$\\frac{1}{2}$）。"
            )

        # 调用 LLM
        try:
            result = await llm_service.generate(
                prompt,
                temperature=step_config["temperature"],
                max_tokens=step_config["max_tokens"],
            )
        except Exception as e:
            return {
                "session_id": session_id,
                "state": current,
                "content": f"AI服务暂时不可用：{str(e)}。请稍后重试。",
                "next_state": self._get_next_state(current),
                "error": True,
            }

        if not result:
            result = "无法获取回答，请稍后重试。"

        # 存入对话历史
        if user_input:
            state.conversation_history.append({"role": "user", "content": user_input})
        state.conversation_history.append({"role": "assistant", "content": result[:500]})

        # 缓存结果
        if current in ("explain", "identify") and kp_name:
            cache_service.set(cache_key, result, ttl=3600)

        # 检查是否连续答错（练习阶段）
        if current == "practice" and user_input:
            # 简单评估：输入太短视为回答不完整
            if len(user_input.strip()) < 5:
                state.wrong_answer_count += 1
            else:
                state.wrong_answer_count = 0

            # 连续答错 3 次 → 自动放弃引导，切换直接讲解
            if state.wrong_answer_count >= 3:
                return {
                    "session_id": session_id,
                    "state": "practice",
                    "content": result,
                    "auto_switch": True,
                    "message": "看起来这个问题有些难度，让我直接给出详细解答吧！",
                    "next_state": "summary",
                    "knowledge_point": kp_name,
                }

        next_state = self._get_next_state(current)

        return {
            "session_id": session_id,
            "state": current,
            "content": result,
            "next_state": next_state,
            "from_rag": bool(rag_context),
            "knowledge_point": kp_name,
        }

    def _get_next_state(self, current: str) -> Optional[str]:
        """获取下一状态"""
        try:
            idx = TUTOR_STATES.index(current)
            if idx + 1 < len(TUTOR_STATES):
                return TUTOR_STATES[idx + 1]
        except ValueError:
            pass
        return None

    def advance_state(self, session_id: str) -> Dict[str, Any]:
        """手动推进状态机"""
        state = self._sessions.get(session_id)
        if not state:
            return {"error": "会话不存在"}
        next_state = self._get_next_state(state.current_state)
        if next_state:
            state.current_state = next_state
            state.state_visits[next_state] = 0
        return {
            "session_id": session_id,
            "current_state": state.current_state,
        }


# 全局单例
knowledge_agent = KnowledgeTutorAgent()
