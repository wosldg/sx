"""
学情分析 Agent - 聚合辅导与练习数据，生成四维诊断
知识掌握 / 练习表现 / 学习习惯 / 进步趋势
"""
from typing import Dict, Any, Optional, List
from datetime import datetime

from app.services.llm_service import llm_service


class LearningAnalysisAgent:
    """学情分析 Agent"""

    def __init__(self):
        pass

    async def analyze(
        self,
        student_id: str,
        portrait_data: Optional[Dict[str, Any]] = None,
        behavior_data: Optional[List[Dict[str, Any]]] = None,
        practice_data: Optional[List[Dict[str, Any]]] = None,
    ) -> Dict[str, Any]:
        """
        生成四维学情诊断报告

        Args:
            student_id: 学生ID
            portrait_data: 学生画像数据
            behavior_data: 学习行为数据列表
            practice_data: 练习数据列表

        Returns:
            四维诊断报告
        """
        # ─── 数据聚合 ───
        # 如果没有传入数据，尝试从 DB 获取
        if not portrait_data or not behavior_data:
            db_data = self._load_from_db(student_id)
            if portrait_data is None:
                portrait_data = db_data.get("portrait", {})
            if behavior_data is None:
                behavior_data = db_data.get("behaviors", [])

        # ─── 维度1：知识掌握 ───
        knowledge_mastery = self._analyze_knowledge_mastery(portrait_data, practice_data)

        # ─── 维度2：练习表现 ───
        practice_performance = self._analyze_practice_performance(practice_data, behavior_data)

        # ─── 维度3：学习习惯 ───
        learning_habits = self._analyze_learning_habits(behavior_data, portrait_data)

        # ─── 维度4：进步趋势 ───
        progress_trend = self._analyze_progress_trend(behavior_data)

        # ─── LLM 综合诊断 ───
        diagnosis = await self._generate_diagnosis(
            student_id, knowledge_mastery, practice_performance,
            learning_habits, progress_trend
        )

        return {
            "student_id": student_id,
            "generated_at": datetime.now().isoformat(),
            "dimensions": {
                "knowledge_mastery": knowledge_mastery,
                "practice_performance": practice_performance,
                "learning_habits": learning_habits,
                "progress_trend": progress_trend,
            },
            "diagnosis": diagnosis,
        }

    def _analyze_knowledge_mastery(
        self,
        portrait: Dict[str, Any],
        practice: Optional[List[Dict[str, Any]]],
    ) -> Dict[str, Any]:
        """维度1：知识掌握分析"""
        knowledge_level = portrait.get("knowledge_level", {})
        weakness = portrait.get("weakness_profile", portrait.get("weakness", []))

        # 统计各知识点掌握度
        mastery_scores = {}
        total = 0
        for kp, level in knowledge_level.items():
            score_map = {"beginner": 0.3, "intermediate": 0.6, "advanced": 0.9, "mastered": 1.0}
            score = score_map.get(level, 0.5)
            mastery_scores[kp] = score
            total += score

        avg_mastery = total / len(mastery_scores) if mastery_scores else 0.0

        return {
            "overall_score": round(avg_mastery * 100, 1),
            "details": mastery_scores,
            "weakness": weakness if isinstance(weakness, list) else [],
            "strengths": [kp for kp, score in mastery_scores.items() if score >= 0.7],
        }

    def _analyze_practice_performance(
        self,
        practice: Optional[List[Dict[str, Any]]],
        behaviors: Optional[List[Dict[str, Any]]],
    ) -> Dict[str, Any]:
        """维度2：练习表现分析"""
        # 从练习数据中统计
        total_attempts = 0
        correct_count = 0
        wrong_topics = []

        if practice:
            for p in practice:
                total_attempts += 1
                if p.get("is_correct", p.get("correct", False)):
                    correct_count += 1
                else:
                    topic = p.get("knowledge_point", p.get("topic", "未知"))
                    wrong_topics.append(topic)

        # 从行为数据中统计
        if behaviors:
            for b in behaviors:
                if b.get("behavior_type") == "practice_submit":
                    total_attempts += 1
                    if b.get("result") == "correct":
                        correct_count += 1
                    elif b.get("result") == "wrong":
                        wrong_topics.append(b.get("knowledge_point_id", "未知"))

        accuracy = (correct_count / total_attempts * 100) if total_attempts > 0 else 0

        return {
            "total_attempts": total_attempts,
            "correct_count": correct_count,
            "accuracy": round(accuracy, 1),
            "wrong_topics": list(set(wrong_topics))[:10],
            "recent_trend": "improving" if accuracy >= 60 else "needs_attention",
        }

    def _analyze_learning_habits(
        self,
        behaviors: Optional[List[Dict[str, Any]]],
        portrait: Dict[str, Any],
    ) -> Dict[str, Any]:
        """维度3：学习习惯分析"""
        cognitive_style = portrait.get("cognitive_style", "visual")
        learning_style = portrait.get("learning_style", "")

        # 从行为数据推断习惯
        total_duration = 0
        session_count = 0
        if behaviors:
            for b in behaviors:
                if b.get("duration"):
                    total_duration += b["duration"]
                    session_count += 1

        avg_session = total_duration / session_count if session_count > 0 else 0

        return {
            "cognitive_style": cognitive_style,
            "learning_style": learning_style,
            "avg_session_minutes": round(avg_session, 1),
            "total_study_minutes": total_duration,
            "session_count": session_count,
            "consistency": "high" if avg_session >= 20 else "medium" if avg_session >= 10 else "low",
        }

    def _analyze_progress_trend(
        self,
        behaviors: Optional[List[Dict[str, Any]]],
    ) -> Dict[str, Any]:
        """维度4：进步趋势分析"""
        if not behaviors:
            return {"trend": "insufficient_data", "message": "数据不足，无法分析趋势"}

        # 按时间排序，取最近的行为
        sorted_behaviors = sorted(behaviors, key=lambda b: b.get("timestamp", ""))

        # 简单趋势：取前半段和后半段的正确率对比
        mid = len(sorted_behaviors) // 2
        first_half = sorted_behaviors[:mid]
        second_half = sorted_behaviors[mid:]

        def half_accuracy(data):
            if not data:
                return 0
            correct = sum(1 for d in data if d.get("result") == "correct")
            return correct / len(data) * 100

        first_acc = half_accuracy(first_half)
        second_acc = half_accuracy(second_half)

        diff = second_acc - first_acc
        if diff > 10:
            trend = "strong_improving"
        elif diff > 0:
            trend = "improving"
        elif diff > -5:
            trend = "stable"
        else:
            trend = "declining"

        return {
            "trend": trend,
            "first_half_accuracy": round(first_acc, 1),
            "second_half_accuracy": round(second_acc, 1),
            "change": round(diff, 1),
        }

    async def _generate_diagnosis(
        self,
        student_id: str,
        knowledge: Dict[str, Any],
        practice: Dict[str, Any],
        habits: Dict[str, Any],
        trend: Dict[str, Any],
    ) -> Dict[str, Any]:
        """LLM 综合诊断"""
        prompt = f"""请根据以下学情数据为学生生成学习诊断建议：

学生ID：{student_id}

【知识掌握】
- 整体得分：{knowledge.get('overall_score', 0)}%
- 薄弱知识点：{', '.join(knowledge.get('weakness', [])[:5]) or '无'}
- 优势知识点：{', '.join(knowledge.get('strengths', [])[:5]) or '无'}

【练习表现】
- 正确率：{practice.get('accuracy', 0)}%
- 总练习次数：{practice.get('total_attempts', 0)}
- 易错知识点：{', '.join(practice.get('wrong_topics', [])[:5]) or '无'}

【学习习惯】
- 认知风格：{habits.get('cognitive_style', '未知')}
- 平均学习时长：{habits.get('avg_session_minutes', 0)} 分钟
- 学习一致性：{habits.get('consistency', '未知')}

【进步趋势】
- 趋势：{trend.get('trend', '未知')}
- 前半段正确率：{trend.get('first_half_accuracy', 0)}%
- 后半段正确率：{trend.get('second_half_accuracy', 0)}%

请输出 JSON 格式的诊断建议：
{{
  "summary": "一句话总结",
  "highlights": ["做得好的地方1", "做得好的地方2"],
  "improvements": ["需要改进的地方1", "需要改进的地方2"],
  "action_plan": [
    "具体行动建议1",
    "具体行动建议2"
  ],
  "recommended_resources": ["推荐资源1", "推荐资源2"]
}}"""

        try:
            import json
            result = await llm_service.generate(
                messages=[
                    {"role": "system", "content": "你是一个专业的学习顾问。请根据学生数据给出个性化学习建议。"},
                    {"role": "user", "content": prompt},
                ],
                temperature=0.4,
                max_tokens=1500,
            )

            if not result:
                return self._default_diagnosis()

            result = result.strip()
            if result.startswith("```"):
                result = result.split("\n", 1)[1] if "\n" in result else result
                if result.endswith("```"):
                    result = result[:-3]

            return json.loads(result)
        except Exception:
            return self._default_diagnosis()

    def _default_diagnosis(self) -> Dict[str, Any]:
        """默认诊断"""
        return {
            "summary": "根据当前数据，建议继续保持学习节奏。",
            "highlights": ["完成了学习评估"],
            "improvements": ["建议增加练习量"],
            "action_plan": ["每天练习 30 分钟", "复习薄弱知识点"],
            "recommended_resources": ["核心课程文档", "练习题库"],
        }

    def _load_from_db(self, student_id: str) -> Dict[str, Any]:
        """从数据库加载数据（sx 项目暂无学生画像模型，返回空数据）"""
        try:
            return {"portrait": {}, "behaviors": []}
        except Exception:
            return {"portrait": {}, "behaviors": []}


# 全局单例
analysis_agent = LearningAnalysisAgent()
