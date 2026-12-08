from datetime import date, timedelta

SOON = (date.today() + timedelta(days=30)).isoformat()
Q = {"origin": "SYD", "destination": "SIN", "departure_date": SOON}


def test_health(client):
    assert client.get("/health/live").json() == {"status": "ok"}
    r = client.get("/health/ready").json()
    assert r["checks"]["database"] == "ok" and r["status"] in ("ok", "degraded")


def test_chat_and_search(client):
    r = client.post("/api/chat", json={"message": f"from Sydney to Singapore on {SOON} direct"}).json()
    assert r["status"] == "offers" and r["query"]["max_stops"] == 0
    assert client.post("/api/search", json=Q).json()
    assert client.post("/api/search", json={"origin": "SYD"}).status_code == 422


def test_trip_and_tracker_lifecycle(client, alice):
    client.headers.update(alice)
    offer = client.post("/api/search", json=Q).json()[0]
    trip = client.post("/api/trips", json={"name": "Singapore", "query": Q, "offer": offer})
    assert trip.status_code == 201
    trip_id = trip.json()["id"]
    assert [t["id"] for t in client.get("/api/trips").json()] == [trip_id]

    tr = client.post("/api/trackers", json={"query": Q, "target_price": 50, "trip_id": trip_id}).json()
    hist = client.get(f"/api/trackers/{tr['id']}/history").json()
    assert len(hist) == 1 and hist[0]["min_price"] > 0  # first check ran (eager Celery)
    snap = client.post(f"/api/trackers/{tr['id']}/check").json()
    assert snap["offer_count"] > 0
    assert len(client.get(f"/api/trackers/{tr['id']}/history").json()) == 2

    assert client.patch(f"/api/trackers/{tr['id']}", json={"active": False}).json()["active"] is False
    assert client.delete(f"/api/trackers/{tr['id']}").status_code == 204
    assert client.delete(f"/api/trips/{trip_id}").status_code == 204
    assert client.post("/api/trackers", json={"query": Q, "trip_id": 999}).status_code == 404


def test_tools_endpoint(client):
    assert len(client.get("/api/tools").json()) == 5
    r = client.post("/api/tools/resolve_airport", json={"text": "london"}).json()
    assert not r["isError"] and {p["iata_code"] for p in r["content"]} == {"LHR", "LGW"}
