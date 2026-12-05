from typing import Protocol

from ..schemas import Offer, TripQuery


class ProviderError(RuntimeError):
    pass


class Place(dict):
    """{'iata_code', 'name', 'city', 'type'}"""


class FlightProvider(Protocol):
    name: str

    def search(self, query: TripQuery) -> list[Offer]: ...

    def resolve_place(self, text: str) -> list[Place]: ...
