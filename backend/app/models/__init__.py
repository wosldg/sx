from __future__ import annotations

from app.models.admin_knowledge import AdminKnowledge
from app.models.analytics import ClassAnalyticsReport
from app.models.base import Base
from app.models.behavior import ErrorBook, LearningBehavior
from app.models.classroom import ClassMember, SchoolClass
from app.models.lesson_plan import LessonPlan
from app.models.math_knowledge import MathKnowledgePoint
from app.models.notebook import ErrorNotebook
from app.models.question import ExamPaper, PaperQuestion, Question
from app.models.submission import HandwrittenSubmission
from app.models.tutoring import TutoringMessage, TutoringSession
from app.models.user import User
from app.models.user_activity_log import UserActivityLog

__all__ = [
    "AdminKnowledge",
    "Base",
    "ClassAnalyticsReport",
    "ClassMember",
    "ErrorBook",
    "ErrorNotebook",
    "ExamPaper",
    "HandwrittenSubmission",
    "LearningBehavior",
    "LessonPlan",
    "MathKnowledgePoint",
    "PaperQuestion",
    "Question",
    "SchoolClass",
    "TutoringMessage",
    "TutoringSession",
    "User",
    "UserActivityLog",
]
