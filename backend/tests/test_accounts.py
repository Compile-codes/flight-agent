from datetime import date, timedelta

from conftest import signup

SOON = (date.today() + timedelta(days=30)).isoformat()
Q = {"origin": "SYD", "destination": "SIN", "departure_date": SOON}


def test_register_login_me(client):
    r = client.post("/api/auth/register", json={"email": "  Carol@Example.com ", "password": "long enough"})
    assert r.status_code == 201 and r.json()["user"]["email"] == "carol@example.com"
    assert not r.json()["user"]["is_admin"]
    assert client.post("/api/auth/register", json={"email": "carol@example.com", "password": "long enough"}).status_code == 409
    assert client.post("/api/auth/register", json={"email": "x@y.z", "password": "short"}).status_code == 422
    assert client.post("/api/auth/register", json={"email": "not-an-email", "password": "long enough"}).status_code == 422

    bad = client.post("/api/auth/login", json={"email": "carol@example.com", "password": "wrong password"})
    nobody = client.post("/api/auth/login", json={"email": "nobody@example.com", "password": "wrong password"})
    assert bad.status_code == nobody.status_code == 401 and bad.json() == nobody.json()

    token = client.post("/api/auth/login", json={"email": "carol@example.com", "password": "long enough"}).json()["access_token"]
    assert client.get("/api/auth/me", headers={"Authorization": f"Bearer {token}"}).json()["email"] == "carol@example.com"
    assert client.get("/api/auth/me").status_code == 401
    assert client.get("/api/auth/me", headers={"Authorization": f"Bearer {token}x"}).status_code == 401


def test_saved_data_needs_sign_in(client):
    assert client.get("/api/trips").status_code == 401
    assert client.post("/api/trips", json={"name": "x", "query": Q}).status_code == 401
    assert client.get("/api/trackers").status_code == 401
    assert client.get("/api/runs").status_code == 401


def test_ownership_is_scoped(client, alice, bob):
    trip = client.post("/api/trips", json={"name": "Alice's", "query": Q}, headers=alice).json()
    tr = client.post("/api/trackers", json={"query": Q}, headers=alice).json()

    assert client.get("/api/trips", headers=bob).json() == []
    assert client.get("/api/trackers", headers=bob).json() == []
    # Someone else's ids look missing, not forbidden.
    assert client.delete(f"/api/trips/{trip['id']}", headers=bob).status_code == 404
    assert client.patch(f"/api/trackers/{tr['id']}", json={"active": False}, headers=bob).status_code == 404
    assert client.get(f"/api/trackers/{tr['id']}/history", headers=bob).status_code == 404
    assert client.post(f"/api/trackers/{tr['id']}/check", headers=bob).status_code == 404
    assert client.post("/api/trackers", json={"query": Q, "trip_id": trip["id"]}, headers=bob).status_code == 404
    assert len(client.get("/api/trips", headers=alice).json()) == 1


def test_editable_budget(client, alice):
    tr = client.post("/api/trackers", json={"query": Q, "target_price": 300}, headers=alice).json()
    r = client.patch(f"/api/trackers/{tr['id']}", json={"target_price": 250.5, "interval_minutes": 60}, headers=alice).json()
    assert r["target_price"] == 250.5 and r["interval_minutes"] == 60 and r["active"] is True
    # Leaving a field out keeps it; sending null clears the target.
    assert client.patch(f"/api/trackers/{tr['id']}", json={"active": False}, headers=alice).json()["target_price"] == 250.5
    assert client.patch(f"/api/trackers/{tr['id']}", json={"target_price": None}, headers=alice).json()["target_price"] is None
    for bad in ({"target_price": -1}, {"interval_minutes": 5}, {"interval_minutes": 99999}):
        assert client.patch(f"/api/trackers/{tr['id']}", json=bad, headers=alice).status_code == 422


def test_run_history_and_thread_guard(client, alice, bob):
    first = client.post("/api/chat", json={"message": "to Tokyo"}, headers=alice).json()
    assert first["status"] == "needs_clarification"
    client.post("/api/chat", json={"message": "from Sydney", "thread_id": first["thread_id"]}, headers=alice)
    client.post("/api/chat", json={"message": f"from Sydney to Singapore on {SOON}"})  # anonymous

    runs = client.get("/api/runs", headers=alice).json()
    assert [r["message"] for r in runs] == ["from Sydney", "to Tokyo"]  # newest first, own only
    assert runs[1]["trace"] and runs[1]["duration_ms"] >= 0 and runs[0]["thread_id"] == first["thread_id"]
    assert client.get("/api/runs", headers=bob).json() == []

    hijack = client.post("/api/chat", json={"message": "to Paris", "thread_id": first["thread_id"]}, headers=bob)
    assert hijack.status_code == 403
    assert client.post("/api/chat", json={"message": "x", "thread_id": "bad id!"}).status_code == 422


def test_admin_routes(client, alice, admin):
    for path in ("/api/admin/stats", "/api/admin/users", "/api/admin/runs"):
        assert client.get(path).status_code == 401
        assert client.get(path, headers=alice).status_code == 403

    client.post("/api/chat", json={"message": f"from Sydney to Singapore on {SOON}"}, headers=alice)
    stats = client.get("/api/admin/stats", headers=admin).json()
    assert stats["users"] == 2 and stats["admins"] == 1 and stats["runs"] == 1 and stats["runs_with_offers"] == 1
    assert client.get("/api/admin/runs", headers=admin).json()[0]["user_email"] == "alice@example.com"

    users = {u["email"]: u for u in client.get("/api/admin/users", headers=admin).json()}
    me, her = users["admin@example.com"], users["alice@example.com"]
    assert client.patch(f"/api/admin/users/{me['id']}", json={"is_admin": False}, headers=admin).status_code == 400
    assert client.patch(f"/api/admin/users/{her['id']}", json={"is_active": False}, headers=admin).json()["is_active"] is False
    # Deactivation ends the existing session and blocks new sign-ins.
    assert client.get("/api/trips", headers=alice).status_code == 401
    assert client.post("/api/auth/login", json={"email": "alice@example.com", "password": "correct horse"}).status_code == 403
    assert client.patch(f"/api/admin/users/{her['id']}", json={"is_active": True, "is_admin": True}, headers=admin).json()["is_admin"]
    assert client.get("/api/admin/stats", headers=alice).status_code == 200


def test_tool_guard(client, alice, admin):
    assert client.post("/api/tools/resolve_airport", json={"text": "london"}).status_code == 200
    assert client.post("/api/tools/list_trips", json={}).status_code == 403
    assert client.post("/api/tools/list_trips", json={}, headers=alice).status_code == 403
    assert client.post("/api/tools/list_trips", json={}, headers=admin).status_code == 200
