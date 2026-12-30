import re
from typing import List, Dict, Any, Optional
from enum import Enum


class QuestionType(Enum):
    KNOWLEDGE = "knowledge"
    CALCULATION = "calculation"
    PROOF = "proof"
    APPLICATION = "application"
    PROGRAMMING = "programming"


class QuestionAnalyzer:
    def __init__(self):
        self.type_keywords = {
            QuestionType.KNOWLEDGE: [
                "什么是", "定义", "概念", "原理", "特点", "性质", "区别",
                "含义", "意义", "作用", "功能", "用途", "优势", "劣势",
                "解释", "说明", "介绍", "理解", "是什么", "意思",
                "为什么", "原因", "理由", "分析",
                "解读", "比较", "对比", "差异",
                "联系", "关系", "影响", "效果", "结果",
            ],
            QuestionType.CALCULATION: [
                "计算", "求解", "求", "算", "求值",
                "化简", "求导", "积分",
                "概率", "期望", "方差", "矩阵", "行列式", "方程", "运算",
            ],
            QuestionType.PROOF: [
                "证明", "求证", "论证", "推导", "证明过程",
                "证明方法", "证明思路", "证明题",
            ],
            QuestionType.APPLICATION: [
                "应用", "如何应用", "应用场景", "实践", "案例",
                "实例", "例子", "举例", "使用", "用法",
                "怎么做", "如何做", "应用举例", "实际应用",
            ],
            QuestionType.PROGRAMMING: [
                "编程", "代码", "实现", "编写", "程序",
                "算法", "Python", "Java", "JavaScript", "C++",
                "函数", "方法", "类", "实现方式", "代码示例",
            ],
        }

        self.difficulty_keywords = {
            "easy": ["简单", "基础", "入门", "初步", "基本", "概述"],
            "medium": ["进阶", "中级", "深入", "详细", "具体", "应用"],
            "hard": ["挑战", "高级", "复杂", "综合", "深入", "难题"],
        }

    def identify_type(self, question: str) -> str:
        question_lower = question.lower().strip()

        type_scores = {}
        for q_type, keywords in self.type_keywords.items():
            score = sum(1 for kw in keywords if kw in question_lower)
            type_scores[q_type] = score

        max_score = max(type_scores.values())
        if max_score == 0:
            return QuestionType.KNOWLEDGE.value

        for q_type, score in type_scores.items():
            if score == max_score:
                return q_type.value

        return QuestionType.KNOWLEDGE.value

    def extract_knowledge_points(self, question: str) -> List[str]:
        knowledge_patterns = [
            r"(函数|导数|极限|单调性|极值|最值|切线)",
            r"(数列|等差数列|等比数列|通项公式|裂项相消|数学归纳法)",
            r"(三角函数|正弦|余弦|正切|诱导公式|和差角公式|平面向量)",
            r"(向量|数量积|共线|垂直|坐标运算)",
            r"(不等式|基本不等式|均值不等式|线性规划|含参讨论)",
            r"(立体几何|空间几何体|体积|表面积|线面平行|线面垂直|二面角)",
            r"(解析几何|直线方程|圆的方程|椭圆|双曲线|抛物线|圆锥曲线)",
            r"(概率|统计|排列|组合|二项式定理|分布列|数学期望|方差)",
            r"(复数|集合|常用逻辑用语|充要条件|命题|充分必要)",
            r"(指数函数|对数函数|幂函数|方程|零点|图像变换)",
        ]

        found_kps = []
        for pattern in knowledge_patterns:
            matches = re.findall(pattern, question)
            found_kps.extend(matches)

        if not found_kps:
            found_kps = ["高中数学基础"]

        return list(set(found_kps))[:5]

    def estimate_difficulty(self, question: str, question_type: str, knowledge_points: List[str]) -> str:
        question_lower = question.lower()

        for level, keywords in self.difficulty_keywords.items():
            if any(kw in question_lower for kw in keywords):
                return level

        if question_type in ["proof", "application"]:
            return "medium"
        if question_type == "programming":
            if "实现" in question_lower or "代码" in question_lower:
                return "medium"
            return "easy"

        if len(knowledge_points) >= 3:
            return "medium"

        return "easy"

    def parse_structure(self, question: str, question_type: str) -> Dict[str, Any]:
        structure = {
            "main_topic": "",
            "sub_topics": [],
            "requirements": [],
            "constraints": [],
        }

        question_lower = question.lower()

        if "如何" in question_lower or "怎么做" in question_lower:
            structure["requirements"].append("步骤说明")
        if "举例" in question_lower or "例子" in question_lower:
            structure["requirements"].append("举例说明")
        if "区别" in question_lower or "对比" in question_lower:
            structure["requirements"].append("对比分析")
        if "原理" in question_lower or "机制" in question_lower:
            structure["requirements"].append("原理解析")

        kps = self.extract_knowledge_points(question)
        if kps:
            structure["main_topic"] = kps[0]
            structure["sub_topics"] = kps[1:]

        return structure

    def analyze_question(self, question: str, context: Optional[dict] = None) -> dict:
        question_type = self.identify_type(question)
        knowledge_points = self.extract_knowledge_points(question)
        difficulty = self.estimate_difficulty(question, question_type, knowledge_points)

        return {
            "question_type": question_type,
            "knowledge_points": knowledge_points,
            "difficulty": difficulty,
            "parsed_structure": self.parse_structure(question, question_type),
            "length": len(question),
            "complexity": self._estimate_complexity(question),
        }

    def _estimate_complexity(self, question: str) -> int:
        complexity = 1

        if len(question) > 50:
            complexity += 1
        if len(question) > 100:
            complexity += 1

        if "并且" in question or "同时" in question or "以及" in question:
            complexity += 1

        if "如何" in question and "为什么" in question:
            complexity += 1

        return min(complexity, 5)


question_analyzer = QuestionAnalyzer()
