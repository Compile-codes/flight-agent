from celery import Celery

from .config import get_settings

s = get_settings()

celery = Celery("flight_agent", broker=s.celery_broker_url, backend=s.redis_url, include=["app.tasks"])
celery.conf.update(
    task_always_eager=s.celery_eager,
    task_acks_late=True,                 # re-deliver if a worker dies mid-check
    worker_prefetch_multiplier=1,
    task_default_retry_delay=60,
    result_expires=3600,
    broker_connection_timeout=2,         # the API falls back to an inline check quickly when the broker is down
    timezone="UTC",
    beat_schedule={
        "scan-due-trackers": {"task": "app.tasks.scan_due_trackers", "schedule": float(s.tracker_scan_interval_s)},
    },
)
