"""
多智能体路由服务 - 三步意图识别

主路由 Agent 接收用户消息后：
  Step1: 关键词预匹配（代码管控，强匹配直接路由，不调用大模型）
  Step2: LLM 语义分类兜底
  Step3: 规则覆盖（mode=code 强制代码模式、多模态请求走图/视频等）
"""
import re
from typing import Dict, Any, Optional
from dataclasses import dataclass

from app.services.llm_service import llm_service
from app.services.question_analyzer import question_analyzer


@dataclass
class RouteDecision:
    """路由决策结果"""
    agent: str           # knowledge | code | multimodal | analysis
    intent: str         # 子意图描述
    metadata: Dict[str, Any]  # 附加元数据
    confidence: float   # 置信度 0-1
    from_keyword: bool  # 是否来自关键词匹配


# ─── Step1: 关键词预匹配规则 ─────────────────────────────

# 强匹配规则：命中即路由，不调用大模型
STRONG_KEYWORD_RULES = [
    {
        "agent": "code",
        "keywords": [
            "写代码", "代码实现", "编程实现", "帮我写", "写一个函数",
            "写一段代码", "代码示例", "代码演示", "实现一个", "编写代码",
            "python代码", "java代码", "javascript代码", "c++代码",
        ],
        "intent": "code_generate",
        "confidence": 0.95,
    },
    {
        "agent": "multimodal",
        "keywords": [
            "画图", "示意图", "流程图", "架构图", "画个图", "生成图片",
            "视频讲解", "生成视频", "微视频", "动画演示", "分步动画",
        ],
        "intent": "generate_diagram",
        "confidence": 0.90,
    },
    {
        # 思维导图：自然语言免按钮触发（对齐技能标签「生成示意图」的 mindmap 链路）
        "agent": "multimodal",
        "keywords": ["思维导图", "脑图", "知识脑图"],
        "intent": "generate_mindmap",
        "confidence": 0.95,
    },
    {
        # 知识图谱：自然语言免按钮触发，走知识点链路并让前端渲染图谱卡片
        "agent": "knowledge",
        "keywords": ["知识图谱", "依赖图谱", "知识依赖"],
        "intent": "knowledge_graph",
        "confidence": 0.90,
    },
    {
        # 解题：自然语言免按钮触发，走白板分步解题链路
        "agent": "whiteboard",
        "keywords": ["分步解", "一步步解", "逐步解", "解题", "解题白板"],
        "intent": "step_solve",
        "confidence": 0.90,
    },
    {
        "agent": "analysis",
        "keywords": [
            "学情分析", "学习诊断", "掌握度", "薄弱点", "我的水平",
            "学习报告", "诊断报告", "学习情况", "进步分析", "能力评估",
        ],
        "intent": "diagnose",
        "confidence": 0.92,
    },
]

# 弱匹配规则：命中后仍需 LLM 兜底确认
WEAK_KEYWORD_RULES = [
    {
        "agent": "code",
        "keywords": [
            "代码", "编程", "函数", "算法实现", "debug", "调试", "报错",
        ],
        "intent": "code_debug",
        "confidence": 0.70,
    },
    {
        "agent": "multimodal",
        "keywords": [
            "图", "可视化", "图表", "展示", "对比图",
        ],
        "intent": "request_visual",
        "confidence": 0.60,
    },
]

# Step3: 规则覆盖
OVERRIDE_RULES = {
    "mode_code": {"agent": "code", "intent": "code_generate", "confidence": 1.0},
    "has_image": {"agent": "multimodal", "intent": "image_analysis", "confidence": 0.95},
}

# Step0: 技能标签强制路由（前端技能模式携带 skill_type，最高优先级，保证输出格式匹配前端渲染）
SKILL_TYPE_RULES = {
    "diagram": ("multimodal", "generate_diagram"),
    "mindmap": ("multimodal", "generate_mindmap"),
    "knowledge_graph": ("knowledge", "knowledge_graph"),
    "image": ("knowledge", "image_query"),
    "whiteboard": ("whiteboard", "step_solve"),
}


class AgentRouterService:
    """多智能体路由服务 - 意图识别与分发"""

    def __init__(self):
        self._analysis_prompt = """你是一个智能辅导系统的意图分类器。请分析用户的问题，判断应该由哪个专业智能体来处理。

可选智能体：
1. knowledge - 知识点辅导（概念解释、原理分析、例题讲解、练习指导）
2. code - 代码练习（代码编写、调试、算法实现、代码优化）
3. multimodal - 多模态生成（示意图、流程图、视频讲解、动画演示）
4. analysis - 学情分析（学习诊断、薄弱点分析、进步评估）

请输出JSON格式：
{"agent": "knowledge|code|multimodal|analysis", "intent": "子意图描述", "confidence": 0.0-1.0}

用户问题：{question}
"""

    async def route(
        self,
        question: str,
        mode: Optional[str] = None,
        has_image: bool = False,
        knowledge_point_id: Optional[str] = None,
        answer_mode: Optional[str] = None,
        skill_type: Optional[str] = None,
    ) -> RouteDecision:
        """
        三步意图识别主入口

        Args:
            question: 用户问题文本
            mode: 显式模式（mode=code 强制代码模式）
            has_image: 是否包含图片
            knowledge_point_id: 关联知识点
            answer_mode: 答案模式（guide/direct/video）
            skill_type: 前端技能标签类型（image/diagram/mindmap/knowledge_graph/whiteboard），命中即强制路由
        """
        # ─── Step0: 技能标签强制路由（最高优先级） ───
        if skill_type and skill_type in SKILL_TYPE_RULES:
            agent, intent = SKILL_TYPE_RULES[skill_type]
            return RouteDecision(
                agent=agent, intent=intent,
                metadata={"skill_type": skill_type, "forced": True},
                confidence=1.0, from_keyword=True
            )

        # ─── Step3: 规则覆盖（最高优先级） ───
        if mode == "code":
            return RouteDecision(
                agent="code", intent="code_generate",
                metadata={"forced": True}, confidence=1.0, from_keyword=True
            )
        if has_image:
            return RouteDecision(
                agent="multimodal", intent="image_analysis",
                metadata={"has_image": True}, confidence=0.95, from_keyword=True
            )

        # ─── Step1: 关键词预匹配 ───
        keyword_result = self._keyword_match(question)
        if keyword_result and keyword_result.confidence >= 0.85:
            return keyword_result

        # ─── Step2: LLM 语义分类兜底 ───
        llm_result = await self._llm_classify(question)
        if llm_result:
            return llm_result

        # ─── 默认：知识点辅导 ───
        return RouteDecision(
            agent="knowledge", intent="knowledge_explain",
            metadata={"default": True}, confidence=0.5, from_keyword=False
        )

    def _keyword_match(self, question: str) -> Optional[RouteDecision]:
        """Step1: 关键词预匹配"""
        q_lower = question.lower().strip()

        # 强匹配
        for rule in STRONG_KEYWORD_RULES:
            for kw in rule["keywords"]:
                if kw in q_lower:
                    return RouteDecision(
                        agent=rule["agent"], intent=rule["intent"],
                        metadata={"matched_keyword": kw, "strength": "strong"},
                        confidence=rule["confidence"], from_keyword=True
                    )

        # 弱匹配
        for rule in WEAK_KEYWORD_RULES:
            for kw in rule["keywords"]:
                if kw in q_lower:
                    return RouteDecision(
                        agent=rule["agent"], intent=rule["intent"],
                        metadata={"matched_keyword": kw, "strength": "weak"},
                        confidence=rule["confidence"], from_keyword=True
                    )

        return None

    async def _llm_classify(self, question: str) -> Optional[RouteDecision]:
        """Step2: LLM 语义分类兜底"""
        try:
            import json
            prompt = self._analysis_prompt.format(question=question[:500])
            result = await llm_service.generate(prompt, temperature=0.2, max_tokens=200)
            if not result:
                return None

            # 尝试解析 JSON
            # 兼容 LLM 可能输出的 markdown code block
            result = result.strip()
            if result.startswith("```"):
                result = re.sub(r'^```\w*\n?', '', result)
                result = re.sub(r'\n?```$', '', result)

            data = json.loads(result)
            agent = data.get("agent", "knowledge")
            if agent not in ("knowledge", "code", "multimodal", "analysis"):
                agent = "knowledge"
            confidence = float(data.get("confidence", 0.7))
            confidence = min(max(confidence, 0.0), 1.0)

            return RouteDecision(
                agent=agent, intent=data.get("intent", "general"),
                metadata={"llm_classified": True},
                confidence=confidence, from_keyword=False
            )
        except Exception:
            return None


# 全局单例
agent_router = AgentRouterService()
