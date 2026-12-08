from datetime import date, datetime
from typing import Literal

from pydantic import BaseModel, Field, field_validator

CabinClass = Literal["economy", "premium_economy", "business", "first"]


class TripQuery(BaseModel):
    """Structured flight search extracted from natural language."""

    origin: str | None = Field(None, description="IATA code or city name")
    destination: str | None = Field(None, description="IATA code or city name")
    departure_date: date | None = None
    return_date: date | None = None
    adults: int = Field(1, ge=1, le=9)
    cabin_class: CabinClass = "economy"
    max_stops: int | None = Field(None, ge=0, le=3)
    max_price: float | None = Field(None, gt=0)
    currency: str = "USD"

    def missing_fields(self) -> list[str]:
        return [f for f in ("origin", "destination", "departure_date") if getattr(self, f) is None]


class Segment(BaseModel):
    origin: str
    destination: str
    departing_at: datetime
    arriving_at: datetime
    carrier: str
    flight_number: str


class Slice(BaseModel):
    origin: str
    destination: str
    duration_minutes: int
    segments: list[Segment]

    @property
    def stops(self) -> int:
        return len(self.segments) - 1


class Offer(BaseModel):
    id: str
    provider: str
    total_amount: float
    currency: str
    owner: str
    slices: list[Slice]
    expires_at: datetime | None = None
    score: float | None = None
    tags: list[str] = []

    @property
    def max_stops(self) -> int:
        return max(s.stops for s in self.slices)

    @property
    def total_minutes(self) -> int:
        return sum(s.duration_minutes for s in self.slices)


class ChatRequest(BaseModel):
    message: str = Field(min_length=1, max_length=2000)
    thread_id: str | None = Field(None, max_length=64, pattern=r"^[A-Za-z0-9_-]+$")


class ChatResponse(BaseModel):
    thread_id: str
    status: Literal["needs_clarification", "offers", "no_offers", "error"]
    reply: str
    query: TripQuery | None = None
    offers: list[Offer] = []
    trace: list[str] = []


class TripCreate(BaseModel):
    name: str = Field(min_length=1, max_length=120)
    query: TripQuery
    offer: Offer | None = None


class TripOut(BaseModel):
    id: int
    name: str
    query: TripQuery
    offer: Offer | None
    created_at: datetime


class TrackerCreate(BaseModel):
    query: TripQuery
    target_price: float | None = Field(None, gt=0)
    interval_minutes: int = Field(360, ge=15, le=10080)
    trip_id: int | None = None


class TrackerOut(BaseModel):
    id: int
    query: TripQuery
    target_price: float | None
    interval_minutes: int
    active: bool
    last_checked_at: datetime | None
    last_price: float | None
    lowest_price: float | None
    currency: str
    trip_id: int | None
    created_at: datetime


class SnapshotOut(BaseModel):
    checked_at: datetime
    min_price: float | None
    currency: str
    offer_count: int
    alert: bool


class TrackerUpdate(BaseModel):
    """Fields to change on a tracker. Send target_price: null to clear the target."""
    active: bool | None = None
    target_price: float | None = Field(None, gt=0)
    interval_minutes: int | None = Field(None, ge=15, le=10080)


# ---------- accounts ----------

_EMAIL = r"^[^@\s]+@[^@\s]+\.[^@\s]+$"


class Credentials(BaseModel):
    email: str = Field(max_length=254, pattern=_EMAIL)
    password: str = Field(min_length=8, max_length=200)

    @field_validator("email", mode="before")
    @classmethod
    def _normalise(cls, v: object) -> object:
        return v.strip().lower() if isinstance(v, str) else v


class UserOut(BaseModel):
    id: int
    email: str
    is_admin: bool
    is_active: bool
    created_at: datetime


class TokenOut(BaseModel):
    access_token: str
    token_type: Literal["bearer"] = "bearer"
    user: UserOut


class AdminUserUpdate(BaseModel):
    is_admin: bool | None = None
    is_active: bool | None = None


class RunOut(BaseModel):
    id: int
    thread_id: str
    message: str
    status: str
    reply: str
    query: TripQuery | None
    offer_count: int
    trace: list[str]
    duration_ms: int
    created_at: datetime
    user_email: str | None = None


class StatsOut(BaseModel):
    users: int
    admins: int
    trips: int
    trackers: int
    active_trackers: int
    runs: int
    runs_last_24h: int
    runs_with_offers: int
