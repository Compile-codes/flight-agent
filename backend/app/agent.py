"""LangGraph trip agent: parse → validate → resolve places → search → respond.

Multi-turn: state is checkpointed per thread_id, so a follow-up such as "from Melbourne"
or "make it business class" refines the previous query instead of starting over.
"""

import re
import uuid
from datetime import date
from typing import Literal, TypedDict

from langgraph.checkpoint.memory import InMemorySaver
from langgraph.graph import END, START, StateGraph

from .llm import extract_trip
from .schemas import ChatResponse, Offer, TripQuery
from .tools import call_tool

IATA = re.compile(r"^[A-Z]{3}$")
FIELD_PROMPTS = {
    "origin": "Where are you flying from?",
    "destination": "Where would you like to go?",
    "departure_date": "When do you want to leave?",
}


class AgentState(TypedDict, total=False):
    message: str
    query: dict | None
    status: Literal["needs_clarification", "offers", "no_offers", "error"]
    reply: str
    offers: list[dict]
    trace: list[str]


def parse(state: AgentState) -> AgentState:
    prior = TripQuery.model_validate(state["query"]) if state.get("query") else None
    q, source = extract_trip(state["message"], prior)
    return {"query": q.model_dump(mode="json"), "offers": [], "trace": [f"parse via {source}"]}


def validate(state: AgentState) -> AgentState:
    q = TripQuery.model_validate(state["query"])
    trace = state["trace"] + ["validate"]
    if missing := q.missing_fields():
        return {"status": "needs_clarification", "trace": trace,
                "reply": " ".join(FIELD_PROMPTS[f] for f in missing)}
    if q.departure_date < date.today():
        return {"status": "needs_clarification", "trace": trace,
                "reply": f"{q.departure_date:%d %b %Y} is in the past. Which date did you mean?"}
    if q.return_date and q.return_date < q.departure_date:
        return {"status": "needs_clarification", "trace": trace,
                "reply": "The return date is before the departure date. When are you coming back?"}
    return {"status": None, "trace": trace}


def resolve_places(state: AgentState) -> AgentState:
    q = dict(state["query"])
    trace = list(state["trace"])
    for field in ("origin", "destination"):
        val = str(q[field]).strip()
        if IATA.match(val):
            continue
        res = call_tool("resolve_airport", {"text": val})
        trace.append(f"tool resolve_airport({val!r})")
        if res["isError"]:
            return {"status": "error", "reply": f"Couldn't look up '{val}': {res['content']}", "trace": trace}
        if not res["content"]:
            q[field] = None
            return {"query": q, "status": "needs_clarification", "trace": trace,
                    "reply": f"I couldn't find an airport for '{val}'. Can you give a city or airport code?"}
        q[field] = res["content"][0]["iata_code"]
    if q["origin"] == q["destination"]:
        return {"query": q, "status": "needs_clarification", "trace": trace,
                "reply": "Origin and destination are the same. Where are you flying to?"}
    return {"query": q, "trace": trace}


def search(state: AgentState) -> AgentState:
    res = call_tool("search_flights", {"query": state["query"], "limit": 10})
    trace = state["trace"] + ["tool search_flights"]
    if res["isError"]:
        return {"status": "error", "reply": f"Flight search failed: {res['content']}", "trace": trace}
    return {"offers": res["content"], "trace": trace}


def respond(state: AgentState) -> AgentState:
    q = TripQuery.model_validate(state["query"])
    offers = [Offer.model_validate(o) for o in state["offers"]]
    route = f"{q.origin} → {q.destination}{' return' if q.return_date else ''} on {q.departure_date:%d %b}"
    if not offers:
        hint = " Try relaxing the price or stop limits." if (q.max_price or q.max_stops is not None) else ""
        return {"status": "no_offers", "reply": f"No flights found for {route}.{hint}", "trace": state["trace"]}
    best, cheapest = offers[0], min(offers, key=lambda o: o.total_amount)
    reply = (f"Found {len(offers)} offers for {route}. Best pick: {best.owner} at "
             f"{best.currency} {best.total_amount:,.0f}")
    if cheapest.id != best.id:
        reply += f"; cheapest is {cheapest.owner} at {cheapest.currency} {cheapest.total_amount:,.0f}"
    return {"status": "offers", "reply": reply + ".", "trace": state["trace"] + ["respond"]}


def _after(next_node: str):
    return lambda s: END if s.get("status") in ("needs_clarification", "error") else next_node


def build_graph(checkpointer=None):
    g = StateGraph(AgentState)
    for name, fn in [("parse", parse), ("validate", validate), ("resolve_places", resolve_places),
                     ("search", search), ("respond", respond)]:
        g.add_node(name, fn)
    g.add_edge(START, "parse")
    g.add_edge("parse", "validate")
    g.add_conditional_edges("validate", _after("resolve_places"))
    g.add_conditional_edges("resolve_places", _after("search"))
    g.add_conditional_edges("search", _after("respond"))
    g.add_edge("respond", END)
    return g.compile(checkpointer=checkpointer or InMemorySaver())


graph = build_graph()


def run_agent(message: str, thread_id: str | None = None) -> ChatResponse:
    thread_id = thread_id or uuid.uuid4().hex
    out = graph.invoke({"message": message, "status": None, "reply": ""},
                       {"configurable": {"thread_id": thread_id}})
    q = out.get("query")
    return ChatResponse(
        thread_id=thread_id,
        status=out.get("status") or "error",
        reply=out.get("reply") or "Something went wrong.",
        query=TripQuery.model_validate(q) if q else None,
        offers=[Offer.model_validate(o) for o in out.get("offers") or []],
        trace=out.get("trace", []),
    )
