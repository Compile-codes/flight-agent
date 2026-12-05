"""MCP-style tool registry.

Each tool has a name, description and JSON-Schema input (same shape as MCP `tools/list`),
and `call_tool` returns an MCP-like result ({content, isError}). The LangGraph agent calls
tools only through this registry, and `mcp_server.py` exposes the same tools over real MCP.
"""

from collections.abc import Callable
from dataclasses import dataclass
from typing import Any

from pydantic import BaseModel, Field, ValidationError

from .db import SessionLocal, Tracker, Trip
from .providers import ProviderError, get_provider
from .ranking import apply_constraints, rank
from .schemas import TripQuery


@dataclass
class Tool:
    name: str
    description: str
    input_model: type[BaseModel]
    handler: Callable[[Any], Any]

    def spec(self) -> dict:
        return {"name": self.name, "description": self.description,
                "inputSchema": self.input_model.model_json_schema()}


class ResolveAirportIn(BaseModel):
    text: str = Field(description="City, airport name or IATA code")


class SearchFlightsIn(BaseModel):
    query: TripQuery
    limit: int = Field(10, ge=1, le=50)


class SaveTripIn(BaseModel):
    name: str
    query: TripQuery
    offer: dict | None = None


class TrackPriceIn(BaseModel):
    query: TripQuery
    target_price: float | None = None
    interval_minutes: int = Field(360, ge=15)


class PriceHistoryIn(BaseModel):
    tracker_id: int


def _resolve(a: ResolveAirportIn):
    return get_provider().resolve_place(a.text)[:5]


def _search(a: SearchFlightsIn):
    offers = rank(apply_constraints(get_provider().search(a.query), a.query), a.limit)
    return [o.model_dump(mode="json") for o in offers]


def _save_trip(a: SaveTripIn):
    with SessionLocal() as s:
        t = Trip(name=a.name, query=a.query.model_dump(mode="json"), offer=a.offer)
        s.add(t)
        s.commit()
        return {"trip_id": t.id}


def _track(a: TrackPriceIn):
    with SessionLocal() as s:
        t = Tracker(query=a.query.model_dump(mode="json"), target_price=a.target_price,
                    interval_minutes=a.interval_minutes, currency=a.query.currency)
        s.add(t)
        s.commit()
        return {"tracker_id": t.id}


def _history(a: PriceHistoryIn):
    with SessionLocal() as s:
        t = s.get(Tracker, a.tracker_id)
        if not t:
            raise LookupError(f"tracker {a.tracker_id} not found")
        return [{"checked_at": p.checked_at.isoformat(), "min_price": p.min_price, "alert": p.alert}
                for p in t.snapshots]


TOOLS: dict[str, Tool] = {t.name: t for t in [
    Tool("resolve_airport", "Resolve a city or airport name to IATA codes.", ResolveAirportIn, _resolve),
    Tool("search_flights", "Search live flight offers, filtered by the query constraints and ranked.",
         SearchFlightsIn, _search),
    Tool("save_trip", "Save a trip (search plus optional chosen offer).", SaveTripIn, _save_trip),
    Tool("track_price", "Start scheduled price tracking for a search.", TrackPriceIn, _track),
    Tool("get_price_history", "Price snapshots recorded for a tracker.", PriceHistoryIn, _history),
]}


def list_tools() -> list[dict]:
    return [t.spec() for t in TOOLS.values()]


def call_tool(name: str, arguments: dict) -> dict:
    tool = TOOLS.get(name)
    if tool is None:
        return {"isError": True, "content": f"unknown tool: {name}"}
    try:
        return {"isError": False, "content": tool.handler(tool.input_model.model_validate(arguments))}
    except ValidationError as e:
        return {"isError": True, "content": f"invalid arguments: {e.errors(include_url=False)}"}
    except (ProviderError, LookupError) as e:
        return {"isError": True, "content": str(e)}
