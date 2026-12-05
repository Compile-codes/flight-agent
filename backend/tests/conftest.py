import os
import tempfile

# Configure before any app import: temp DB, offline LLM, mock flights, eager Celery, unreachable broker.
_db = tempfile.NamedTemporaryFile(suffix=".db", delete=False).name
os.environ.update({
    "DATABASE_URL": f"sqlite:///{_db}",
    "GEMINI_API_KEY": "",
    "DUFFEL_ACCESS_TOKEN": "",
    "FLIGHT_PROVIDER": "mock",
    "CELERY_EAGER": "true",
    "REDIS_URL": "redis://127.0.0.1:1/0",
    "CELERY_BROKER_URL": "memory://",
})

import pytest  # noqa: E402
from fastapi.testclient import TestClient  # noqa: E402

from app.db import Base, engine, init_db  # noqa: E402
from app.main import app  # noqa: E402


@pytest.fixture(autouse=True)
def fresh_db():
    Base.metadata.drop_all(engine)
    init_db()
    yield


@pytest.fixture
def client():
    with TestClient(app) as c:
        yield c
