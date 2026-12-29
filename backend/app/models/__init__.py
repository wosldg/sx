from __future__ import annotations

from app.models.admin_knowledge import AdminKnowledge
from app.models.analytics import ClassAnalyticsReport
from app.models.base import Base
from app.models.classroom import ClassMember, SchoolClass
from app.models.curriculum import CurriculumDocument, ExamProfile
from app.models.lesson_plan import LessonPlan, LessonPlanChunk
from app.models.math_knowledge import MathKnowledgePoint
from app.models.math_method import MathMethod
from app.models.notebook import ErrorNotebook
from app.models.paper_submission import PaperSubmission, SubmissionQuestionGrade
from app.models.question import ExamPaper, PaperAssignment, PaperQuestion, Question
from app.models.submission import HandwrittenSubmission
from app.models.textbook import TextbookMapping
from app.models.tutoring import TutoringMessage, TutoringSession
from app.models.user import User
from app.models.user_activity_log import UserActivityLog

__all__ = [
    "AdminKnowledge",
    "Base",
    "ClassAnalyticsReport",
    "ClassMember",
    "CurriculumDocument",
    "ErrorNotebook",
    "ExamProfile",
    "ExamPaper",
    "HandwrittenSubmission",
    "LessonPlan",
    "LessonPlanChunk",
    "MathKnowledgePoint",
    "MathMethod",
    "PaperAssignment",
    "PaperQuestion",
    "PaperSubmission",
    "Question",
    "SubmissionQuestionGrade",
    "SchoolClass",
    "TextbookMapping",
    "TutoringMessage",
    "TutoringSession",
    "User",
    "UserActivityLog",
]
