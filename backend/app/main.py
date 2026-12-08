import logging
import time
from contextlib import asynccontextmanager
from datetime import timedelta

from fastapi import Depends, FastAPI, HTTPException, Response
from fastapi.middleware.cors import CORSMiddleware
from sqlalchemy import func, select, text
from sqlalchemy.orm import Session

from .agent import run_agent
from .auth import admin_user, authenticate, current_user, hash_password, issue_token, optional_user
from .config import get_settings
from .db import AgentRun, Tracker, Trip, User, engine, get_session, init_db, utcnow
from .providers import ProviderError, get_provider
from .ranking import apply_constraints, rank
from .schemas import (AdminUserUpdate, ChatRequest, ChatResponse, Credentials, Offer, RunOut, SnapshotOut,
                      StatsOut, TokenOut, TrackerCreate, TrackerOut, TrackerUpdate, TripCreate, TripOut, TripQuery,
                      UserOut)
from .tools import call_tool, list_tools
from .tracking import check_tracker

log = logging.getLogger(__name__)


@asynccontextmanager
async def lifespan(_: FastAPI):
    init_db()
    yield


app = FastAPI(title="Flight Agent", version="0.1.0", lifespan=lifespan)
app.add_middleware(CORSMiddleware, allow_origins=get_settings().cors_origins.split(","),
                   allow_methods=["*"], allow_headers=["*"])


# ---------- health ----------

@app.get("/health/live")
def live():
    return {"status": "ok"}


@app.get("/health/ready")
def ready(response: Response):
    s = get_settings()
    checks: dict[str, str] = {}
    try:
        with engine.connect() as c:
            c.execute(text("select 1"))
        checks["database"] = "ok"
    except Exception as e:
        checks["database"] = f"down: {type(e).__name__}"
    try:
        import redis
        redis.Redis.from_url(s.redis_url, socket_connect_timeout=1, socket_timeout=1).ping()
        checks["redis"] = "ok"
    except Exception as e:
        checks["redis"] = f"down: {type(e).__name__}"
    try:
        from kombu import Connection
        with Connection(s.celery_broker_url, connect_timeout=1) as conn:
            conn.ensure_connection(max_retries=1)
        checks["broker"] = "ok"
    except Exception as e:
        checks["broker"] = f"down: {type(e).__name__}"
    checks["flight_provider"] = get_provider().name
    # DB is required to serve traffic; Redis/broker only affect background tracking.
    if checks["database"] != "ok":
        response.status_code = 503
        status = "unavailable"
    else:
        status = "ok" if checks["redis"] == checks["broker"] == "ok" else "degraded"
    return {"status": status, "checks": checks}


# ---------- agent + tools ----------

@app.post("/api/chat", response_model=ChatResponse)
def chat(req: ChatRequest, user: User | None = Depends(optional_user), s: Session = Depends(get_session)):
    # A conversation belongs to whoever started it; nobody else may continue it.
    if req.thread_id:
        first = s.scalar(select(AgentRun).where(AgentRun.thread_id == req.thread_id).order_by(AgentRun.id).limit(1))
        if first is not None and first.user_id != (user.id if user else None):
            raise HTTPException(403, "This conversation belongs to someone else. Start a new trip.")
    started = time.perf_counter()
    out = run_agent(req.message, req.thread_id)
    s.add(AgentRun(user_id=user.id if user else None, thread_id=out.thread_id, message=req.message,
                   status=out.status, reply=out.reply,
                   query=out.query.model_dump(mode="json") if out.query else None,
                   offer_count=len(out.offers), trace=out.trace,
                   duration_ms=int((time.perf_counter() - started) * 1000)))
    s.commit()
    return out


@app.post("/api/search", response_model=list[Offer])
def search(q: TripQuery):
    if q.missing_fields():
        raise HTTPException(422, f"missing: {', '.join(q.missing_fields())}")
    try:
        return rank(apply_constraints(get_provider().search(q), q))
    except ProviderError as e:
        raise HTTPException(502, str(e)) from e


@app.get("/api/tools")
def tools():
    return list_tools()


# Tools that only read public flight data. The others write or read saved data, which over HTTP has no
# owner to scope it to, so they are for admins (and for the local MCP server, which runs as the operator).
PUBLIC_TOOLS = {"resolve_airport", "search_flights"}


@app.post("/api/tools/{name}")
def tool_call(name: str, arguments: dict, user: User | None = Depends(optional_user)):
    if name not in PUBLIC_TOOLS and not (user and user.is_admin):
        raise HTTPException(403, f"The {name} tool is for admins. Use the trips and trackers endpoints instead.")
    return call_tool(name, arguments)


# ---------- accounts ----------

def _user_out(u: User) -> UserOut:
    return UserOut(id=u.id, email=u.email, is_admin=u.is_admin, is_active=u.is_active, created_at=u.created_at)


@app.post("/api/auth/register", response_model=TokenOut, status_code=201)
def register(body: Credentials, s: Session = Depends(get_session)):
    if s.scalar(select(User.id).where(User.email == body.email)) is not None:
        raise HTTPException(409, "An account with this email already exists. Sign in instead.")
    u = User(email=body.email, password_hash=hash_password(body.password),
             is_admin=body.email in get_settings().admin_email_set)
    s.add(u)
    s.commit()
    return TokenOut(access_token=issue_token(u.id), user=_user_out(u))


@app.post("/api/auth/login", response_model=TokenOut)
def login(body: Credentials, s: Session = Depends(get_session)):
    u = authenticate(s, body.email, body.password)
    if u is None:
        raise HTTPException(401, "That email and password don't match an account.")
    if not u.is_active:
        raise HTTPException(403, "This account has been deactivated by an admin.")
    return TokenOut(access_token=issue_token(u.id), user=_user_out(u))


@app.get("/api/auth/me", response_model=UserOut)
def me(user: User = Depends(current_user)):
    return _user_out(user)


# ---------- trips (each user sees only their own) ----------

def _404(what: str):
    raise HTTPException(404, f"{what} not found")


def _owned(s: Session, model, obj_id: int, user: User, what: str):
    """Fetch a row the user owns. Someone else's row is reported as missing, so ids reveal nothing."""
    obj = s.get(model, obj_id)
    if obj is None or obj.owner_id != user.id:
        _404(what)
    return obj


def _trip_out(t: Trip) -> TripOut:
    return TripOut(id=t.id, name=t.name, query=TripQuery.model_validate(t.query),
                   offer=Offer.model_validate(t.offer) if t.offer else None, created_at=t.created_at)


@app.post("/api/trips", response_model=TripOut, status_code=201)
def create_trip(body: TripCreate, user: User = Depends(current_user), s: Session = Depends(get_session)):
    t = Trip(owner_id=user.id, name=body.name, query=body.query.model_dump(mode="json"),
             offer=body.offer.model_dump(mode="json") if body.offer else None)
    s.add(t)
    s.commit()
    return _trip_out(t)


@app.get("/api/trips", response_model=list[TripOut])
def list_trips(user: User = Depends(current_user), s: Session = Depends(get_session)):
    rows = s.scalars(select(Trip).where(Trip.owner_id == user.id).order_by(Trip.created_at.desc()))
    return [_trip_out(t) for t in rows]


@app.delete("/api/trips/{trip_id}", status_code=204)
def delete_trip(trip_id: int, user: User = Depends(current_user), s: Session = Depends(get_session)):
    s.delete(_owned(s, Trip, trip_id, user, "trip"))
    s.commit()


# ---------- trackers (each user sees only their own) ----------

def _tracker_out(t: Tracker) -> TrackerOut:
    return TrackerOut(id=t.id, query=TripQuery.model_validate(t.query), target_price=t.target_price,
                      interval_minutes=t.interval_minutes, active=t.active, last_checked_at=t.last_checked_at,
                      last_price=t.last_price, lowest_price=t.lowest_price, currency=t.currency,
                      trip_id=t.trip_id, created_at=t.created_at)


def _enqueue_check(tracker_id: int, s: Session) -> None:
    """Hand the first check to Celery; if the broker is down, run it inline so the user still sees a price."""
    try:
        from .tasks import check_price
        check_price.apply_async((tracker_id,), retry=False)
    except Exception as e:
        log.warning("broker unavailable (%s); checking tracker %s inline", type(e).__name__, tracker_id)
        try:
            check_tracker(s, s.get(Tracker, tracker_id))
        except ProviderError as pe:
            log.warning("inline check failed: %s", pe)


@app.post("/api/trackers", response_model=TrackerOut, status_code=201)
def create_tracker(body: TrackerCreate, user: User = Depends(current_user), s: Session = Depends(get_session)):
    if body.query.missing_fields():
        raise HTTPException(422, f"missing: {', '.join(body.query.missing_fields())}")
    if body.trip_id is not None:
        _owned(s, Trip, body.trip_id, user, "trip")
    t = Tracker(owner_id=user.id, query=body.query.model_dump(mode="json"), target_price=body.target_price,
                interval_minutes=body.interval_minutes, currency=body.query.currency, trip_id=body.trip_id)
    s.add(t)
    s.commit()
    _enqueue_check(t.id, s)
    s.refresh(t)
    return _tracker_out(t)


@app.get("/api/trackers", response_model=list[TrackerOut])
def list_trackers(user: User = Depends(current_user), s: Session = Depends(get_session)):
    rows = s.scalars(select(Tracker).where(Tracker.owner_id == user.id).order_by(Tracker.created_at.desc()))
    return [_tracker_out(t) for t in rows]


@app.patch("/api/trackers/{tracker_id}", response_model=TrackerOut)
def update_tracker(tracker_id: int, body: TrackerUpdate, user: User = Depends(current_user),
                   s: Session = Depends(get_session)):
    t = _owned(s, Tracker, tracker_id, user, "tracker")
    changes = body.model_dump(exclude_unset=True)
    if changes.get("active") is None:
        changes.pop("active", None)
    if changes.get("interval_minutes") is None:
        changes.pop("interval_minutes", None)
    for field, value in changes.items():  # target_price may be set to None to clear it
        setattr(t, field, value)
    s.commit()
    return _tracker_out(t)


@app.delete("/api/trackers/{tracker_id}", status_code=204)
def delete_tracker(tracker_id: int, user: User = Depends(current_user), s: Session = Depends(get_session)):
    s.delete(_owned(s, Tracker, tracker_id, user, "tracker"))
    s.commit()


@app.post("/api/trackers/{tracker_id}/check", response_model=SnapshotOut)
def check_now(tracker_id: int, user: User = Depends(current_user), s: Session = Depends(get_session)):
    t = _owned(s, Tracker, tracker_id, user, "tracker")
    try:
        snap = check_tracker(s, t)
    except ProviderError as e:
        raise HTTPException(502, str(e)) from e
    return SnapshotOut.model_validate(snap, from_attributes=True)


@app.get("/api/trackers/{tracker_id}/history", response_model=list[SnapshotOut])
def history(tracker_id: int, user: User = Depends(current_user), s: Session = Depends(get_session)):
    t = _owned(s, Tracker, tracker_id, user, "tracker")
    return [SnapshotOut.model_validate(p, from_attributes=True) for p in t.snapshots]


# ---------- run history ----------

def _run_out(r: AgentRun, email: str | None = None) -> RunOut:
    return RunOut(id=r.id, thread_id=r.thread_id, message=r.message, status=r.status, reply=r.reply,
                  query=TripQuery.model_validate(r.query) if r.query else None, offer_count=r.offer_count,
                  trace=r.trace or [], duration_ms=r.duration_ms, created_at=r.created_at, user_email=email)


@app.get("/api/runs", response_model=list[RunOut])
def my_runs(limit: int = 50, user: User = Depends(current_user), s: Session = Depends(get_session)):
    rows = s.scalars(select(AgentRun).where(AgentRun.user_id == user.id)
                     .order_by(AgentRun.id.desc()).limit(min(max(limit, 1), 200)))
    return [_run_out(r) for r in rows]


# ---------- admin ----------

@app.get("/api/admin/stats", response_model=StatsOut)
def admin_stats(_: User = Depends(admin_user), s: Session = Depends(get_session)):
    count = lambda stmt: s.scalar(stmt) or 0  # noqa: E731
    return StatsOut(
        users=count(select(func.count(User.id))),
        admins=count(select(func.count(User.id)).where(User.is_admin)),
        trips=count(select(func.count(Trip.id))),
        trackers=count(select(func.count(Tracker.id))),
        active_trackers=count(select(func.count(Tracker.id)).where(Tracker.active)),
        runs=count(select(func.count(AgentRun.id))),
        runs_last_24h=count(select(func.count(AgentRun.id)).where(AgentRun.created_at >= utcnow() - timedelta(hours=24))),
        runs_with_offers=count(select(func.count(AgentRun.id)).where(AgentRun.status == "offers")),
    )


@app.get("/api/admin/users", response_model=list[UserOut])
def admin_users(_: User = Depends(admin_user), s: Session = Depends(get_session)):
    return [_user_out(u) for u in s.scalars(select(User).order_by(User.created_at))]


@app.patch("/api/admin/users/{user_id}", response_model=UserOut)
def admin_update_user(user_id: int, body: AdminUserUpdate, admin: User = Depends(admin_user),
                      s: Session = Depends(get_session)):
    u = s.get(User, user_id) or _404("user")
    if u.id == admin.id and (body.is_admin is False or body.is_active is False):
        raise HTTPException(400, "You can't remove your own admin access or deactivate yourself.")
    if body.is_admin is not None:
        u.is_admin = body.is_admin
    if body.is_active is not None:
        u.is_active = body.is_active
    s.commit()
    return _user_out(u)


@app.get("/api/admin/runs", response_model=list[RunOut])
def admin_runs(limit: int = 100, _: User = Depends(admin_user), s: Session = Depends(get_session)):
    rows = s.execute(select(AgentRun, User.email).outerjoin(User, AgentRun.user_id == User.id)
                     .order_by(AgentRun.id.desc()).limit(min(max(limit, 1), 500)))
    return [_run_out(r, email) for r, email in rows]
