"""Deterministic offline provider: realistic-looking offers with no network or account.

Prices drift by time bucket so price tracking has something to show.
"""

import hashlib
import math
import time
from datetime import datetime, time as dtime, timedelta

from ..schemas import Offer, Segment, Slice, TripQuery
from .base import Place

AIRPORTS: dict[str, tuple[str, str, float, float]] = {
    # iata: (city, airport name, lat, lon)
    "SYD": ("Sydney", "Kingsford Smith", -33.95, 151.18),
    "MEL": ("Melbourne", "Tullamarine", -37.67, 144.84),
    "BNE": ("Brisbane", "Brisbane", -27.38, 153.12),
    "PER": ("Perth", "Perth", -31.94, 115.97),
    "AKL": ("Auckland", "Auckland", -37.01, 174.79),
    "SIN": ("Singapore", "Changi", 1.36, 103.99),
    "HKG": ("Hong Kong", "Hong Kong Intl", 22.31, 113.91),
    "NRT": ("Tokyo", "Narita", 35.77, 140.39),
    "HND": ("Tokyo", "Haneda", 35.55, 139.78),
    "ICN": ("Seoul", "Incheon", 37.46, 126.44),
    "BKK": ("Bangkok", "Suvarnabhumi", 13.69, 100.75),
    "KUL": ("Kuala Lumpur", "KLIA", 2.75, 101.71),
    "DPS": ("Bali", "Ngurah Rai", -8.75, 115.17),
    "DEL": ("Delhi", "Indira Gandhi", 28.56, 77.10),
    "BOM": ("Mumbai", "Chhatrapati Shivaji", 19.09, 72.87),
    "COK": ("Kochi", "Cochin Intl", 10.15, 76.40),
    "TRV": ("Thiruvananthapuram", "Trivandrum Intl", 8.48, 76.92),
    "MAA": ("Chennai", "Chennai Intl", 12.99, 80.17),
    "HYD": ("Hyderabad", "Rajiv Gandhi", 17.24, 78.43),
    "CCJ": ("Kozhikode", "Calicut Intl", 11.14, 75.96),
    "BLR": ("Bangalore", "Kempegowda", 13.20, 77.71),
    "DXB": ("Dubai", "Dubai Intl", 25.25, 55.36),
    "DOH": ("Doha", "Hamad", 25.27, 51.61),
    "LHR": ("London", "Heathrow", 51.47, -0.45),
    "LGW": ("London", "Gatwick", 51.15, -0.19),
    "CDG": ("Paris", "Charles de Gaulle", 49.01, 2.55),
    "AMS": ("Amsterdam", "Schiphol", 52.31, 4.76),
    "FRA": ("Frankfurt", "Frankfurt", 50.04, 8.56),
    "FCO": ("Rome", "Fiumicino", 41.80, 12.25),
    "MAD": ("Madrid", "Barajas", 40.47, -3.56),
    "BCN": ("Barcelona", "El Prat", 41.30, 2.08),
    "IST": ("Istanbul", "Istanbul", 41.26, 28.74),
    "JFK": ("New York", "John F. Kennedy", 40.64, -73.78),
    "EWR": ("New York", "Newark", 40.69, -74.17),
    "LAX": ("Los Angeles", "Los Angeles Intl", 33.94, -118.41),
    "SFO": ("San Francisco", "San Francisco Intl", 37.62, -122.38),
    "ORD": ("Chicago", "O'Hare", 41.97, -87.91),
    "YVR": ("Vancouver", "Vancouver Intl", 49.19, -123.18),
    "YYZ": ("Toronto", "Pearson", 43.68, -79.63),
}
HUBS = ["SIN", "DXB", "DOH", "HKG", "IST", "FRA", "LAX"]
CARRIERS = [("QF", "Qantas"), ("SQ", "Singapore Airlines"), ("EK", "Emirates"), ("QR", "Qatar Airways"),
            ("CX", "Cathay Pacific"), ("NZ", "Air New Zealand"), ("BA", "British Airways"), ("VA", "Virgin Australia")]
CABIN_MULT = {"economy": 1.0, "premium_economy": 1.7, "business": 3.6, "first": 6.0}


def _h(*parts: object) -> int:
    return int(hashlib.sha256("|".join(map(str, parts)).encode()).hexdigest()[:12], 16)


def _km(a: str, b: str) -> float:
    _, _, la1, lo1 = AIRPORTS[a]
    _, _, la2, lo2 = AIRPORTS[b]
    p1, p2, dl = math.radians(la1), math.radians(la2), math.radians(lo2 - lo1)
    c = math.sin(p1) * math.sin(p2) + math.cos(p1) * math.cos(p2) * math.cos(dl)
    return 6371 * math.acos(max(-1.0, min(1.0, c)))


class MockProvider:
    name = "mock"

    def __init__(self, price_bucket_s: int = 3600):
        self.price_bucket_s = price_bucket_s

    def resolve_place(self, text: str) -> list[Place]:
        t = text.strip().lower()
        words = text.split()
        if len(words) > 1 and words[-1].strip("()").upper() in AIRPORTS:  # "Sydney SYD"
            t = words[-1].strip("()").lower()
        t = {"cochin": "kochi", "calicut": "kozhikode", "bengaluru": "bangalore", "madras": "chennai"}.get(t, t)
        hits = [
            Place(iata_code=code, name=name, city=city, type="airport")
            for code, (city, name, _, _) in AIRPORTS.items()
            if t == code.lower() or t in city.lower() or t in name.lower()
        ]
        return sorted(hits, key=lambda p: p["iata_code"].lower() != t)

    def _slice(self, o: str, d: str, day, seed: int) -> Slice:
        direct_ok = _km(o, d) < 9000 or seed % 3 == 0
        stops = 0 if (direct_ok and seed % 4 != 1) else 1 + (seed % 7 == 0)
        route = [o]
        for i in range(stops):
            hub = HUBS[(seed + i) % len(HUBS)]
            if hub not in (o, d) and hub not in route:
                route.append(hub)
        route.append(d)
        carrier, _ = CARRIERS[seed % len(CARRIERS)]
        t = datetime.combine(day, dtime(6 + seed % 15, (seed // 7) % 4 * 15))
        segs = []
        for i, (a, b) in enumerate(zip(route, route[1:])):
            mins = int(_km(a, b) / 800 * 60) + 35
            arr = t + timedelta(minutes=mins)
            segs.append(Segment(origin=a, destination=b, departing_at=t, arriving_at=arr,
                                carrier=carrier, flight_number=f"{carrier}{100 + (seed + i) % 900}"))
            t = arr + timedelta(minutes=75 + seed % 120)
        dur = int((segs[-1].arriving_at - segs[0].departing_at).total_seconds() // 60)
        return Slice(origin=o, destination=d, duration_minutes=dur, segments=segs)

    def search(self, query: TripQuery) -> list[Offer]:
        o, d = (query.origin or "").upper(), (query.destination or "").upper()
        if o not in AIRPORTS or d not in AIRPORTS or o == d or not query.departure_date:
            return []
        bucket = int(time.time() // self.price_bucket_s)
        base = 90 + _km(o, d) * 0.085
        offers = []
        for i in range(6):
            seed = _h(o, d, query.departure_date, query.return_date, i)
            slices = [self._slice(o, d, query.departure_date, seed)]
            if query.return_date:
                slices.append(self._slice(d, o, query.return_date, seed // 3))
            stops = max(s.stops for s in slices)
            drift = 1 + ((_h(seed, bucket) % 21) - 10) / 100  # ±10% per time bucket
            price = base * len(slices) * (1.15 - 0.12 * stops) * (0.85 + (seed % 40) / 100) * drift
            price *= CABIN_MULT[query.cabin_class] * query.adults
            code, owner = CARRIERS[seed % len(CARRIERS)]
            offers.append(Offer(id=f"mock_{seed:x}_{bucket}", provider=self.name, total_amount=round(price, 2),
                                currency=query.currency, owner=owner, slices=slices))
        return offers
