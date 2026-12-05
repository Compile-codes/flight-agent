"""Price-tracking core (sync, broker-agnostic). Celery tasks and the API both call into this."""

from datetime import datetime, timedelta

from sqlalchemy import or_, select
from sqlalchemy.orm import Session

from .db import PriceSnapshot, Tracker, utcnow
from .providers import ProviderError, get_provider
from .ranking import apply_constraints
from .schemas import TripQuery

DROP_ALERT_PCT = 0.10


def due_trackers(session: Session, now: datetime | None = None) -> list[Tracker]:
    now = now or utcnow()
    rows = session.scalars(select(Tracker).where(Tracker.active.is_(True))).all()
    return [t for t in rows if t.last_checked_at is None
            or t.last_checked_at + timedelta(minutes=t.interval_minutes) <= now]


def check_tracker(session: Session, tracker: Tracker) -> PriceSnapshot:
    q = TripQuery.model_validate(tracker.query)
    # Tracking watches the market price, so ignore the user's max_price filter here.
    offers = apply_constraints(get_provider().search(q), q.model_copy(update={"max_price": None}))
    best = min(offers, key=lambda o: o.total_amount, default=None)
    price = best.total_amount if best else None

    alert = False
    if price is not None:
        if tracker.target_price is not None and price <= tracker.target_price:
            alert = True
        elif tracker.lowest_price is not None and price <= tracker.lowest_price * (1 - DROP_ALERT_PCT):
            alert = True
        tracker.lowest_price = price if tracker.lowest_price is None else min(tracker.lowest_price, price)
        tracker.last_price = price
        tracker.currency = best.currency

    tracker.last_checked_at = utcnow()
    snap = PriceSnapshot(tracker_id=tracker.id, min_price=price, currency=tracker.currency,
                         offer_count=len(offers), alert=alert,
                         best_offer=best.model_dump(mode="json") if best else None)
    session.add(snap)
    session.commit()
    return snap


def check_tracker_by_id(session: Session, tracker_id: int) -> PriceSnapshot | None:
    t = session.get(Tracker, tracker_id)
    if not t or not t.active:
        return None
    try:
        return check_tracker(session, t)
    except ProviderError:
        session.rollback()
        raise
