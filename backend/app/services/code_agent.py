"""
代码练习 Agent - 出题/调试/生成三子意图
题库命中优先，代码执行走现有 code_executor 路由
"""
import uuid
from typing import Dict, Any, Optional, List
from dataclasses import dataclass, field
from datetime import datetime

from app.services.llm_service import llm_service


CODE_EXERCISE_PROMPTS = {
    "generate": {
        "system": "你是一个编程教育助手。请根据用户的知识点要求生成一道编程练习题。",
        "prompt": "请为以下知识点生成一道编程练习题。\n\n知识点：{knowledge_point}\n难度：{difficulty}\n\n要求：\n1. 题目描述清晰，包含输入输出示例\n2. 给出参考答案（Python实现）\n3. 提供解题思路分析",
        "max_tokens": 2000,
    },
    "debug": {
        "system": "你是一个代码调试助手。请帮助用户分析和修复代码问题。",
        "prompt": "请分析以下代码问题：\n\n问题描述：{question}\n代码/错误信息：{code_snippet}\n\n请提供：\n1. 问题原因分析\n2. 修改建议\n3. 修复后的完整代码（如适用）",
        "max_tokens": 2000,
    },
    "explain": {
        "system": "你是一个算法解释助手。请清晰解释代码的运行原理。",
        "prompt": "请解释以下代码/算法：\n\n{code_or_question}\n\n请包含：\n1. 整体思路\n2. 关键步骤解析\n3. 时间/空间复杂度分析\n4. 可能的优化方向",
        "max_tokens": 2000,
    },
}

# 题库关键词映射（命中优先）
QUESTION_BANK_KEYWORDS = {
    "线性回归": ["线性回归", "最小二乘", "梯度下降回归"],
    "逻辑回归": ["逻辑回归", "sigmoid分类", "逻辑斯蒂"],
    "决策树": ["决策树", "id3", "c4.5", "cart", "信息增益"],
    "随机森林": ["随机森林", "bagging", "rf分类"],
    "支持向量机": ["svm", "支持向量机", "最大间隔", "核函数"],
    "K近邻": ["knn", "k近邻", "距离分类"],
    "朴素贝叶斯": ["朴素贝叶斯", "贝叶斯分类", "nb分类"],
    "神经网络": ["神经网络", "感知机", "反向传播", "激活函数"],
    "卷积神经网络": ["cnn", "卷积", "池化", "图像分类"],
    "循环神经网络": ["rnn", "lstm", "gru", "序列模型"],
    "聚类": ["k-means", "聚类", "dbscan", "层次聚类"],
    "梯度提升": ["xgboost", "lightgbm", "梯度提升", "gbdt"],
}

DIFFICULTY_MAP = {
    "easy": "简单",
    "medium": "中等",
    "hard": "困难",
}


class CodeExerciseAgent:
    """代码练习 Agent"""

    def __init__(self):
        pass

    async def process(
        self,
        question: str,
        sub_intent: str = "generate",
        knowledge_point: str = "",
        code_snippet: str = "",
        difficulty: str = "medium",
    ) -> Dict[str, Any]:
        """
        处理代码练习请求

        Args:
            question: 用户问题
            sub_intent: 子意图 generate/debug/explain
            knowledge_point: 关联知识点
            code_snippet: 代码片段（调试用）
            difficulty: 难度

        Returns:
            结构化的代码练习响应
        """
        # ─── 题库命中检查 ───
        bank_match = self._check_question_bank(question, knowledge_point)
        if bank_match and sub_intent == "generate":
            return {
                "source": "question_bank",
                "matched_topic": bank_match["topic"],
                "question": bank_match["question"],
                "answer": bank_match["answer"],
                "difficulty": bank_match["difficulty"],
            }

        # ─── LLM 生成 ───
        config = CODE_EXERCISE_PROMPTS.get(sub_intent, CODE_EXERCISE_PROMPTS["generate"])

        prompt = config["prompt"].format(
            knowledge_point=knowledge_point or question,
            difficulty=DIFFICULTY_MAP.get(difficulty, "中等"),
            question=question,
            code_snippet=code_snippet or "无",
            code_or_question=code_snippet or question,
        )

        try:
            sys_msg = config["system"]
            result = await llm_service.generate(sys_msg + '\n\n' + prompt, temperature=0.5, max_tokens=config["max_tokens"])
        except Exception as e:
            return {
                "source": "error",
                "error": f"AI服务异常：{str(e)}",
            }

        if not result:
            return {
                "source": "error",
                "error": "无法生成内容，请稍后重试",
            }

        return {
            "source": "llm_generated",
            "sub_intent": sub_intent,
            "content": result,
            "knowledge_point": knowledge_point,
            "difficulty": difficulty,
        }

    def _check_question_bank(self, question: str, knowledge_point: str) -> Optional[Dict[str, Any]]:
        """检查题库命中（关键词匹配，简化版）"""
        combined = (question + " " + knowledge_point).lower()

        for topic, keywords in QUESTION_BANK_KEYWORDS.items():
            for kw in keywords:
                if kw.lower() in combined:
                    return {
                        "topic": topic,
                        "question": f"请用Python实现{topic}算法，并解释核心原理。",
                        "answer": f"{topic}的标准实现，请参考教材中的代码示例。",
                        "difficulty": "medium",
                    }
        return None


# 全局单例
code_agent = CodeExerciseAgent()
