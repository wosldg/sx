from __future__ import annotations

from app.models.admin_knowledge import AdminKnowledge
from app.models.analytics import ClassAnalyticsReport
from app.models.analytics_workbench import (
    AnalyticsKnowledgeStat,
    AnalyticsRawRecord,
    AnalyticsWorkbenchReport,
    AnalyticsWorkbenchSetting,
)
from app.models.base import Base
from app.models.classroom import ClassMember, SchoolClass
from app.models.curriculum import CurriculumDocument, ExamProfile
from app.models.lesson_plan import LessonPlan, LessonPlanChunk, LessonPlanTemplate
from app.models.math_knowledge import MathKnowledgePoint
from app.models.math_method import MathMethod
from app.models.notebook import ErrorNotebook
from app.models.paper_submission import PaperSubmission, SubmissionQuestionGrade
from app.models.question import ExamPaper, PaperAssignment, PaperQuestion, Question
from app.models.submission import HandwrittenSubmission
from app.models.teacher_calibration import (
    TeacherCalibrationAdjustment,
    TeacherCalibrationMeeting,
    TeacherCalibrationScore,
    TeacherCalibrationSetting,
)
from app.models.textbook import TextbookMapping
from app.models.tutoring import TutoringMessage, TutoringSession
from app.models.user import User
from app.models.user_activity_log import UserActivityLog
from app.models.user_admin import UserOperationLog

__all__ = [
    "AdminKnowledge",
    "AnalyticsKnowledgeStat",
    "AnalyticsRawRecord",
    "AnalyticsWorkbenchReport",
    "AnalyticsWorkbenchSetting",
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
    "LessonPlanTemplate",
    "MathKnowledgePoint",
    "MathMethod",
    "PaperAssignment",
    "PaperQuestion",
    "PaperSubmission",
    "Question",
    "SubmissionQuestionGrade",
    "SchoolClass",
    "TeacherCalibrationAdjustment",
    "TeacherCalibrationMeeting",
    "TeacherCalibrationScore",
    "TeacherCalibrationSetting",
    "TextbookMapping",
    "TutoringMessage",
    "TutoringSession",
    "User",
    "UserActivityLog",
    "UserOperationLog",
]
