from functools import lru_cache

from ..config import get_settings
from .base import FlightProvider, Place, ProviderError
from .duffel import DuffelProvider
from .mock import MockProvider

__all__ = ["FlightProvider", "Place", "ProviderError", "get_provider", "DuffelProvider", "MockProvider"]


@lru_cache
def get_provider() -> FlightProvider:
    s = get_settings()
    use_duffel = s.flight_provider == "duffel" or (s.flight_provider == "auto" and s.duffel_access_token)
    if use_duffel:
        if not s.duffel_access_token:
            raise ProviderError("FLIGHT_PROVIDER=duffel but DUFFEL_ACCESS_TOKEN is not set")
        return DuffelProvider(s.duffel_access_token, s.duffel_base_url)
    return MockProvider()
