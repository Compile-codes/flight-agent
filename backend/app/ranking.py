from .schemas import Offer, TripQuery


def apply_constraints(offers: list[Offer], q: TripQuery) -> list[Offer]:
    out = offers
    if q.max_stops is not None:
        out = [o for o in out if o.max_stops <= q.max_stops]
    if q.max_price is not None:
        out = [o for o in out if o.total_amount <= q.max_price]
    return out


def rank(offers: list[Offer], limit: int = 10) -> list[Offer]:
    """Weighted score (lower is better): 60% price, 30% total duration, 10% stops; plus tags."""
    if not offers:
        return []
    pmin, pmax = min(o.total_amount for o in offers), max(o.total_amount for o in offers)
    dmin, dmax = min(o.total_minutes for o in offers), max(o.total_minutes for o in offers)

    def norm(v, lo, hi):
        return 0.0 if hi == lo else (v - lo) / (hi - lo)

    scored = []
    for o in offers:
        s = 0.6 * norm(o.total_amount, pmin, pmax) + 0.3 * norm(o.total_minutes, dmin, dmax) + 0.1 * min(o.max_stops, 2) / 2
        scored.append(o.model_copy(update={"score": round(1 - s, 3), "tags": []}))
    scored.sort(key=lambda o: -o.score)
    scored[0].tags.append("best")
    min(scored, key=lambda o: o.total_amount).tags.append("cheapest")
    min(scored, key=lambda o: o.total_minutes).tags.append("fastest")
    return scored[:limit]
