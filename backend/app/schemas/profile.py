from __future__ import annotations

from typing import Literal

from pydantic import BaseModel, Field

CareerGoal = Literal["internship", "campus_recruitment", "skill_growth"]


class ProfileData(BaseModel):
    major: str | None = None
    grade: str | None = None
    graduation_year: int | None = Field(default=None, ge=2020, le=2100)
    programming_languages: list[str] = Field(default_factory=list)
    technology_stack: list[str] = Field(default_factory=list)
    project_experience: str | None = None
    target_role: str | None = None
    career_goal: CareerGoal | None = None
    weekly_available_hours: int | None = Field(default=None, ge=1, le=80)


class CompletionResult(BaseModel):
    score: int
    missing_fields: list[str]
    next_field: str | None
    ready_to_confirm: bool
