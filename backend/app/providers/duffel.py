"""Duffel Flights API client (https://duffel.com/docs/api). Works with test-mode tokens."""

import re
from datetime import datetime

import httpx

from ..schemas import Offer, Segment, Slice, TripQuery
from .base import Place, ProviderError

_DUR = re.compile(r"P(?:(\d+)D)?T?(?:(\d+)H)?(?:(\d+)M)?")


def iso_minutes(s: str | None) -> int:
    m = _DUR.fullmatch(s or "")
    if not m:
        return 0
    d, h, mi = (int(x or 0) for x in m.groups())
    return d * 1440 + h * 60 + mi


class DuffelProvider:
    name = "duffel"

    def __init__(self, token: str, base_url: str = "https://api.duffel.com", client: httpx.Client | None = None):
        self._client = client or httpx.Client(
            base_url=base_url,
            timeout=httpx.Timeout(45.0, connect=10.0),
            headers={
                "Authorization": f"Bearer {token}",
                "Duffel-Version": "v2",
                "Accept": "application/json",
                "Accept-Encoding": "gzip",
            },
        )

    def _request(self, method: str, url: str, **kw) -> dict:
        try:
            r = self._client.request(method, url, **kw)
        except httpx.HTTPError as e:
            raise ProviderError(f"Duffel unreachable: {e}") from e
        if r.status_code >= 400:
            try:
                errs = r.json().get("errors", [])
                msg = "; ".join(e.get("message", "") for e in errs) or r.text[:200]
            except ValueError:
                msg = r.text[:200]
            raise ProviderError(f"Duffel {r.status_code}: {msg}")
        return r.json()

    def resolve_place(self, text: str) -> list[Place]:
        data = self._request("GET", "/places/suggestions", params={"query": text}).get("data", [])
        out: list[Place] = []
        for p in data:
            if p.get("iata_code"):
                out.append(Place(iata_code=p["iata_code"], name=p.get("name", ""),
                                 city=p.get("city_name") or p.get("name", ""), type=p.get("type", "")))
        return out

    def search(self, query: TripQuery) -> list[Offer]:
        slices = [{"origin": query.origin, "destination": query.destination,
                   "departure_date": query.departure_date.isoformat()}]
        if query.return_date:
            slices.append({"origin": query.destination, "destination": query.origin,
                           "departure_date": query.return_date.isoformat()})
        body: dict = {"data": {"slices": slices, "passengers": [{"type": "adult"}] * query.adults,
                               "cabin_class": query.cabin_class}}
        if query.max_stops is not None:
            body["data"]["max_connections"] = query.max_stops
        data = self._request("POST", "/air/offer_requests", json=body,
                             params={"return_offers": "true", "supplier_timeout": 20000})["data"]
        return [self._to_offer(o) for o in data.get("offers", [])]

    def _to_offer(self, o: dict) -> Offer:
        slices = []
        for s in o["slices"]:
            segs = [
                Segment(
                    origin=g["origin"]["iata_code"],
                    destination=g["destination"]["iata_code"],
                    departing_at=datetime.fromisoformat(g["departing_at"]),
                    arriving_at=datetime.fromisoformat(g["arriving_at"]),
                    carrier=(g.get("marketing_carrier") or {}).get("iata_code", "??"),
                    flight_number=f'{(g.get("marketing_carrier") or {}).get("iata_code", "")}'
                                  f'{g.get("marketing_carrier_flight_number", "")}',
                )
                for g in s["segments"]
            ]
            slices.append(Slice(origin=s["origin"]["iata_code"], destination=s["destination"]["iata_code"],
                                duration_minutes=iso_minutes(s.get("duration")), segments=segs))
        exp = o.get("expires_at")
        return Offer(id=o["id"], provider=self.name, total_amount=float(o["total_amount"]),
                     currency=o["total_currency"], owner=(o.get("owner") or {}).get("name", "Unknown"),
                     slices=slices, expires_at=datetime.fromisoformat(exp.replace("Z", "+00:00")) if exp else None)
