import logging

from .celery_app import celery
from .db import SessionLocal, init_db
from .providers import ProviderError
from .tracking import check_tracker_by_id, due_trackers

log = logging.getLogger(__name__)


@celery.task(name="app.tasks.scan_due_trackers")
def scan_due_trackers() -> int:
    """Beat entry point: fan out one check task per tracker that is due."""
    init_db()
    with SessionLocal() as s:
        ids = [t.id for t in due_trackers(s)]
    for tid in ids:
        check_price.delay(tid)
    return len(ids)


# ignore_result: the outcome is written to the database as a snapshot and nothing reads the task result.
# It also means the API doesn't wait on the Redis result store when enqueueing (a down Redis stalled it for minutes).
@celery.task(name="app.tasks.check_price", bind=True, max_retries=3, autoretry_for=(ProviderError,),
             retry_backoff=True, retry_backoff_max=900, ignore_result=True)
def check_price(self, tracker_id: int) -> dict | None:
    with SessionLocal() as s:
        snap = check_tracker_by_id(s, tracker_id)
        if snap is None:
            return None
        if snap.alert:
            # Notification hook: swap for email/push/webhook delivery.
            log.warning("PRICE ALERT tracker=%s price=%s %s", tracker_id, snap.min_price, snap.currency)
        return {"tracker_id": tracker_id, "min_price": snap.min_price, "alert": snap.alert}
