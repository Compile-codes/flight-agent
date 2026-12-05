from datetime import date, timedelta

import httpx
import pytest

from app.agent import run_agent
from app.db import SessionLocal, Tracker
from app.llm import rule_extract
from app.providers import DuffelProvider, MockProvider, ProviderError
from app.providers.duffel import iso_minutes
from app.ranking import apply_constraints, rank
from app.schemas import TripQuery
from app.tools import call_tool, list_tools
from app.tracking import check_tracker, due_trackers

TODAY = date(2026, 12, 5)
SOON = (date.today() + timedelta(days=30)).isoformat()


@pytest.mark.parametrize("text,expected", [
    ("Fly from Sydney to Tokyo on 15 March, back 29 March, 2 adults business class under $4000",
     dict(origin="Sydney", destination="Tokyo", departure_date=date(2027, 3, 15), return_date=date(2027, 3, 29),
          adults=2, cabin_class="business", max_price=4000)),
    ("SYD to LHR next friday for 2 weeks direct",
     dict(origin="SYD", destination="LHR", departure_date=date(2026, 12, 11), return_date=date(2026, 12, 25), max_stops=0)),
    ("I want to fly to Bali from Perth tomorrow", dict(origin="Perth", destination="Bali", departure_date=date(2026, 12, 6))),
    ("one way Melbourne... from Melbourne to Auckland on 2027-02-01 in AUD",
     dict(origin="Melbourne", destination="Auckland", departure_date=date(2027, 2, 1), currency="AUD")),
])
def test_rule_extract(text, expected):
    q = rule_extract(text, None, TODAY)
    for k, v in expected.items():
        assert getattr(q, k) == v, k


def test_rule_extract_refines_prior():
    prior = rule_extract("from Sydney to Tokyo on 15 March", None, TODAY)
    q = rule_extract("make it business class, direct", prior, TODAY)
    assert (q.origin, q.destination, q.cabin_class, q.max_stops) == ("Sydney", "Tokyo", "business", 0)


def test_mock_search_and_rank():
    q = TripQuery(origin="SYD", destination="NRT", departure_date=date(2027, 3, 1), return_date=date(2027, 3, 10))
    offers = MockProvider().search(q)
    assert len(offers) == 6 and all(len(o.slices) == 2 for o in offers)
    ranked = rank(offers)
    assert ranked[0].score >= ranked[-1].score
    assert {"best", "cheapest", "fastest"} <= {t for o in ranked for t in o.tags}
    direct = apply_constraints(offers, q.model_copy(update={"max_stops": 0}))
    assert all(o.max_stops == 0 for o in direct)


def test_agent_multi_turn_clarification():
    r1 = run_agent(f"I want to go to Tokyo on {SOON}")
    assert r1.status == "needs_clarification" and "from" in r1.reply.lower()
    r2 = run_agent("from Sydney", r1.thread_id)
    assert r2.status == "offers", r2.reply
    assert r2.query.origin == "SYD" and r2.query.destination in ("NRT", "HND")
    assert r2.offers and r2.offers[0].tags


def test_agent_unknown_place_and_past_date():
    r = run_agent(f"from Sydney to Atlantis on {SOON}")
    assert r.status == "needs_clarification" and "Atlantis" in r.reply
    r = run_agent("from SYD to LHR on 2020-01-01")
    assert r.status == "needs_clarification" and "past" in r.reply


def test_tool_registry():
    names = {t["name"] for t in list_tools()}
    assert {"resolve_airport", "search_flights", "track_price"} <= names
    assert call_tool("nope", {})["isError"]
    assert call_tool("search_flights", {"query": {"origin": 5}})["isError"]


def test_tracker_alerts_on_target():
    q = TripQuery(origin="SYD", destination="MEL", departure_date=date(2027, 3, 1))
    with SessionLocal() as s:
        t = Tracker(query=q.model_dump(mode="json"), target_price=99999, interval_minutes=60, currency="USD")
        s.add(t)
        s.commit()
        assert [x.id for x in due_trackers(s)] == [t.id]
        snap = check_tracker(s, t)
        assert snap.alert and snap.min_price == t.lowest_price == t.last_price
        assert due_trackers(s) == []


def test_duffel_parsing_and_errors():
    offer = {
        "id": "off_1", "total_amount": "512.30", "total_currency": "AUD", "owner": {"name": "Qantas"},
        "expires_at": "2027-01-01T00:00:00Z",
        "slices": [{"origin": {"iata_code": "SYD"}, "destination": {"iata_code": "MEL"}, "duration": "PT1H35M",
                    "segments": [{"origin": {"iata_code": "SYD"}, "destination": {"iata_code": "MEL"},
                                  "departing_at": "2027-03-01T08:00:00", "arriving_at": "2027-03-01T09:35:00",
                                  "marketing_carrier": {"iata_code": "QF"}, "marketing_carrier_flight_number": "401"}]}],
    }

    def handler(req: httpx.Request):
        assert req.headers["Duffel-Version"] == "v2"
        if req.url.path == "/air/offer_requests":
            return httpx.Response(201, json={"data": {"offers": [offer]}})
        return httpx.Response(422, json={"errors": [{"message": "bad query"}]})

    client = httpx.Client(base_url="https://api.duffel.com", transport=httpx.MockTransport(handler),
                          headers={"Duffel-Version": "v2"})
    p = DuffelProvider("x", client=client)
    [o] = p.search(TripQuery(origin="SYD", destination="MEL", departure_date=date(2027, 3, 1)))
    assert (o.total_amount, o.currency, o.slices[0].segments[0].flight_number) == (512.30, "AUD", "QF401")
    assert iso_minutes("P1DT2H5M") == 1565
    with pytest.raises(ProviderError, match="bad query"):
        p.resolve_place("x")


def test_litellm_fallback_routing(monkeypatch):
    """Primary Gemini errors → Router falls back to the next model, whose JSON becomes the query."""
    import json

    from litellm import Router

    from app import llm

    good = json.dumps({"origin": "SYD", "destination": "DPS", "departure_date": "2027-04-02", "adults": 2})
    router = Router(model_list=[
        {"model_name": "gemini/primary", "litellm_params": {"model": "gemini/gemini-2.5-flash", "api_key": "x",
                                                            "mock_response": Exception("quota exceeded")}},
        {"model_name": "gemini/fallback", "litellm_params": {"model": "gemini/gemini-2.5-flash-lite", "api_key": "x",
                                                             "mock_response": good}},
    ], fallbacks=[{"gemini/primary": ["gemini/fallback"]}], num_retries=0)
    monkeypatch.setattr(llm, "get_router", lambda: router)
    q, source = llm.extract_trip("Bali from Sydney for two, 2 April", today=TODAY)
    assert (q.origin, q.destination, q.adults, str(q.departure_date)) == ("SYD", "DPS", 2, "2027-04-02")
    assert source.startswith("llm:")

    monkeypatch.setattr(llm, "get_router", lambda: Router(model_list=[{"model_name": "m", "litellm_params": {
        "model": "gemini/x", "api_key": "x", "mock_response": "not json"}}], num_retries=0))
    q, source = llm.extract_trip("from SYD to MEL on 2027-01-10", today=TODAY)
    assert source == "rules" and q.destination == "MEL"  # unusable LLM output → rule parser


def test_bare_replies_and_indian_airports():
    r = run_agent("Trivandrum to Bali")
    assert r.query.origin == "Trivandrum" and "When" in r.reply
    r = run_agent(f"on {SOON}", r.thread_id)
    assert r.status == "offers" and (r.query.origin, r.query.destination) == ("TRV", "DPS"), r.reply
    r = run_agent(f"to Bali on {SOON}")
    r = run_agent("Sydney SYD", r.thread_id)
    assert r.status == "offers" and r.query.origin == "SYD", r.reply
