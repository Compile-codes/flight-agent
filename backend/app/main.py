import logging
from contextlib import asynccontextmanager

from fastapi import Depends, FastAPI, HTTPException, Response
from fastapi.middleware.cors import CORSMiddleware
from sqlalchemy import select, text
from sqlalchemy.orm import Session

from .agent import run_agent
from .config import get_settings
from .db import Tracker, Trip, engine, get_session, init_db
from .providers import ProviderError, get_provider
from .ranking import apply_constraints, rank
from .schemas import (ChatRequest, ChatResponse, Offer, SnapshotOut, TrackerCreate, TrackerOut, TripCreate,
                      TripOut, TripQuery)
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
def chat(req: ChatRequest):
    return run_agent(req.message, req.thread_id)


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


@app.post("/api/tools/{name}")
def tool_call(name: str, arguments: dict):
    return call_tool(name, arguments)


# ---------- trips ----------

def _trip_out(t: Trip) -> TripOut:
    return TripOut(id=t.id, name=t.name, query=TripQuery.model_validate(t.query),
                   offer=Offer.model_validate(t.offer) if t.offer else None, created_at=t.created_at)


@app.post("/api/trips", response_model=TripOut, status_code=201)
def create_trip(body: TripCreate, s: Session = Depends(get_session)):
    t = Trip(name=body.name, query=body.query.model_dump(mode="json"),
             offer=body.offer.model_dump(mode="json") if body.offer else None)
    s.add(t)
    s.commit()
    return _trip_out(t)


@app.get("/api/trips", response_model=list[TripOut])
def list_trips(s: Session = Depends(get_session)):
    return [_trip_out(t) for t in s.scalars(select(Trip).order_by(Trip.created_at.desc()))]


@app.delete("/api/trips/{trip_id}", status_code=204)
def delete_trip(trip_id: int, s: Session = Depends(get_session)):
    t = s.get(Trip, trip_id) or _404("trip")
    s.delete(t)
    s.commit()


# ---------- trackers ----------

def _404(what: str):
    raise HTTPException(404, f"{what} not found")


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
def create_tracker(body: TrackerCreate, s: Session = Depends(get_session)):
    if body.query.missing_fields():
        raise HTTPException(422, f"missing: {', '.join(body.query.missing_fields())}")
    if body.trip_id is not None and not s.get(Trip, body.trip_id):
        _404("trip")
    t = Tracker(query=body.query.model_dump(mode="json"), target_price=body.target_price,
                interval_minutes=body.interval_minutes, currency=body.query.currency, trip_id=body.trip_id)
    s.add(t)
    s.commit()
    _enqueue_check(t.id, s)
    s.refresh(t)
    return _tracker_out(t)


@app.get("/api/trackers", response_model=list[TrackerOut])
def list_trackers(s: Session = Depends(get_session)):
    return [_tracker_out(t) for t in s.scalars(select(Tracker).order_by(Tracker.created_at.desc()))]


@app.patch("/api/trackers/{tracker_id}", response_model=TrackerOut)
def toggle_tracker(tracker_id: int, active: bool, s: Session = Depends(get_session)):
    t = s.get(Tracker, tracker_id) or _404("tracker")
    t.active = active
    s.commit()
    return _tracker_out(t)


@app.delete("/api/trackers/{tracker_id}", status_code=204)
def delete_tracker(tracker_id: int, s: Session = Depends(get_session)):
    t = s.get(Tracker, tracker_id) or _404("tracker")
    s.delete(t)
    s.commit()


@app.post("/api/trackers/{tracker_id}/check", response_model=SnapshotOut)
def check_now(tracker_id: int, s: Session = Depends(get_session)):
    t = s.get(Tracker, tracker_id) or _404("tracker")
    try:
        snap = check_tracker(s, t)
    except ProviderError as e:
        raise HTTPException(502, str(e)) from e
    return SnapshotOut.model_validate(snap, from_attributes=True)


@app.get("/api/trackers/{tracker_id}/history", response_model=list[SnapshotOut])
def history(tracker_id: int, s: Session = Depends(get_session)):
    t = s.get(Tracker, tracker_id) or _404("tracker")
    return [SnapshotOut.model_validate(p, from_attributes=True) for p in t.snapshots]
