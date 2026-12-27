from __future__ import annotations

from pydantic import BaseModel, Field

from app.schemas.profile import ProfileData


class ProfileTurnResult(BaseModel):
    assistant_reply: str = Field(min_length=1)
    extracted_profile: ProfileData
    missing_fields: list[str] = Field(default_factory=list)
    next_question: str | None = None
    ready_to_confirm: bool = False
