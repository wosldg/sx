from __future__ import annotations

from datetime import datetime
from typing import Any
from uuid import UUID

from pydantic import BaseModel, Field


# ── Overview Stats ──────────────────────────────────────────────

class AdminOverviewResponse(BaseModel):
    total_users: int
    new_users_today: int
    new_users_7d: int
    new_users_30d: int
    dau: int
    wau: int
    mau: int
    completed_profiles: int
    profile_completion_rate: float
    career_paths_created_total: int
    learning_started_total: int
    learning_completed_total: int


# ── Trends ──────────────────────────────────────────────────────

class DailyTrendItem(BaseModel):
    date: str
    new_users: int
    active_users: int
    paths_created: int
    learning_started: int


class AdminTrendsResponse(BaseModel):
    trends: list[DailyTrendItem]


# ── User List ───────────────────────────────────────────────────

class AdminUserUsageItem(BaseModel):
    id: UUID
    username: str
    email: str
    created_at: datetime
    last_login_at: datetime | None
    last_active_at: datetime | None
    profile_completed: bool
    career_paths_count: int
    learning_started_count: int
    disabled: bool


class PageResult(BaseModel):
    total: int
    page: int
    page_size: int


class AdminUserUsageListResponse(PageResult):
    items: list[AdminUserUsageItem] = Field(alias="data")


# ── User Detail ─────────────────────────────────────────────────

class UserRecentActivityLog(BaseModel):
    event_name: str
    resource_type: str | None
    resource_id: str | None
    created_at: datetime


class UserUsageDetailResponse(BaseModel):
    user_id: UUID
    username: str
    email: str
    total_logins: int
    profile_completed: bool
    career_paths_created: int
    learning_started: int
    learning_completed: int
    project_started_count: int
    recent_activities: list[UserRecentActivityLog]


# ── Disable/Enable User ─────────────────────────────────────────

class UpdateUserStatusResponse(BaseModel):
    user_id: UUID
    disabled: bool


# ── Job Heat Trend ──────────────────────────────────────────────

class JobTrendItem(BaseModel):
    date: str
    by_job: dict[str, int]


class JobRankItem(BaseModel):
    job_id: str
    job_name: str
    count: int


class JobHeatResponse(BaseModel):
    trends: list[JobTrendItem]
    ranking: list[JobRankItem]


# ── Popular Learning Modules ────────────────────────────────────

class PopularModuleItem(BaseModel):
    unit_id: str
    title: str
    read_count: int


class PopularModulesResponse(BaseModel):
    top_modules: list[PopularModuleItem]


# ── Learning Funnel ────────────────────────────────────────────

class LearningFunnelResponse(BaseModel):
    registered: int
    profile_completed: int
    learning_started: int
    learning_completed: int
    project_started: int


# ── Capability Distribution ────────────────────────────────────

class CapabilityDistItem(BaseModel):
    unit_id: str
    title: str
    avg_level: float
    max_level: int
    user_count: int


class CapabilityDistResponse(BaseModel):
    capabilities: list[CapabilityDistItem]


# ── Quiz Stats ─────────────────────────────────────────────────

class QuizStatsResponse(BaseModel):
    total: int
    passed: int
    failed: int
    pass_rate: float


# ── Quiz Trend ─────────────────────────────────────────────────

class DailyQuizItem(BaseModel):
    date: str
    passed: int
    failed: int


class QuizTrendResponse(BaseModel):
    trends: list[DailyQuizItem]


# ── User Capabilities ──────────────────────────────────────

class UserCapabilityItem(BaseModel):
    unit_id: str
    title: str
    inferred_level: int
    inferred_confidence: float
    verified_level: int | None


class UserCapabilitiesResponse(BaseModel):
    capabilities: list[UserCapabilityItem]


# ── User Learning Event Timeline ───────────────────────────

class DailyEventItem(BaseModel):
    date: str
    events: int
    quiz_passed: int
    quiz_failed: int
    coding_passed: int
    coding_failed: int


class UserLearningEventsResponse(BaseModel):
    events: list[DailyEventItem]
    heatmap_data: list[tuple[str, str, int]]  # [week_of_month, day_of_week, count]


# ── User Learning Progress ─────────────────────────────────

class ProjectProgressItem(BaseModel):
    project_id: str
    job_id: str
    progress_percent: float
    status: str  # not_started / in_progress / completed
    last_event_at: str | None


class UserLearningProgressResponse(BaseModel):
    projects: list[ProjectProgressItem]
    total_events: int
    first_event_at: str | None
    last_event_at: str | None


# ── User Spaced Reviews ────────────────────────────────────

class SpacedReviewItem(BaseModel):
    unit_id: str
    title: str
    step_index: int
    next_review_at: str | None
    status: str


class UserSpacedReviewsResponse(BaseModel):
    reviews: list[SpacedReviewItem]
    total_units: int
    completed_units: int
