from datetime import datetime

from pydantic import BaseModel, Field, field_validator


class UserCreate(BaseModel):
    username: str = Field(min_length=3, max_length=20, pattern=r"^[a-zA-Z0-9_]+$")
    password: str = Field(min_length=6, max_length=72)
    display_name: str = Field(min_length=1, max_length=30)

    @field_validator("display_name", mode="before")
    @classmethod
    def trim_display_name(cls, value):
        return value.strip() if isinstance(value, str) else value


class UserLogin(BaseModel):
    username: str = Field(max_length=100)
    password: str = Field(max_length=200)


class UserPublic(BaseModel):
    id: str
    username: str
    display_name: str
    created_at: datetime


class TokenResponse(BaseModel):
    token: str
    user: UserPublic


class ScoreSubmit(BaseModel):
    game: str
    score: int = Field(ge=0)


class LeaderboardEntry(BaseModel):
    display_name: str
    value: int
    plays: int
    win_rate: float | None = None
