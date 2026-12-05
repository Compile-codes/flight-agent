"""NL → TripQuery extraction.

LiteLLM Router: Gemini primary, configurable fallbacks (any LiteLLM model id; non-Gemini
providers read their usual env keys). If every model fails or none is configured, a
deterministic rule-based parser takes over so the app keeps working offline.
"""

import calendar
import json
import logging
import re
from datetime import date, timedelta
from functools import lru_cache

from pydantic import ValidationError

from .config import get_settings
from .schemas import TripQuery

log = logging.getLogger(__name__)

SYSTEM_PROMPT = """You convert travel requests into a JSON flight search. Today is {today}.
Return ONLY a JSON object with these keys (null when unknown):
origin, destination (3-letter IATA airport/city code if confident, otherwise the city name),
departure_date, return_date (YYYY-MM-DD; resolve relative dates against today; dates must not be in the past),
adults (int, default 1), cabin_class (economy|premium_economy|business|first),
max_stops (int or null; "direct"/"nonstop" = 0), max_price (number or null), currency (ISO code, default USD).
If a previous search is given, the user is refining it: keep its values unless the user changes them.
Never invent an origin or destination the user did not mention."""


@lru_cache
def get_router():
    s = get_settings()
    models = [s.llm_primary_model, *s.fallback_models]
    if not s.gemini_api_key and all(m.startswith("gemini/") for m in models):
        return None
    from litellm import Router

    model_list = []
    for m in models:
        params = {"model": m, "timeout": s.llm_timeout_s}
        if m.startswith("gemini/"):
            if not s.gemini_api_key:
                continue
            params["api_key"] = s.gemini_api_key
        model_list.append({"model_name": m, "litellm_params": params})
    if not model_list:
        return None
    names = [d["model_name"] for d in model_list]
    return Router(model_list=model_list, fallbacks=[{names[0]: names[1:]}] if len(names) > 1 else [],
                  num_retries=1)


def _llm_extract(message: str, prior: TripQuery | None, today: date) -> tuple[TripQuery, str] | None:
    router = get_router()
    if router is None:
        return None
    user = message if prior is None else f"Previous search: {prior.model_dump_json()}\nUser: {message}"
    try:
        resp = router.completion(
            model=router.model_list[0]["model_name"],
            messages=[{"role": "system", "content": SYSTEM_PROMPT.format(today=today.isoformat())},
                      {"role": "user", "content": user}],
            response_format={"type": "json_object"},
            temperature=0,
        )
        raw = resp.choices[0].message.content or ""
        data = json.loads(raw[raw.find("{"): raw.rfind("}") + 1])
        data = {k: v for k, v in data.items() if v is not None}
        q = TripQuery.model_validate({**(prior.model_dump() if prior else {}), **data})
        return q, f"llm:{getattr(resp, 'model', 'unknown')}"
    except (ValidationError, ValueError, KeyError) as e:
        log.warning("LLM output unusable: %s", e)
    except Exception as e:  # provider errors after all fallbacks
        log.warning("LLM routing failed: %s", e)
    return None


# ---------------- rule-based fallback ----------------

MONTHS = {m.lower(): i for i, m in enumerate(calendar.month_name) if m} | {
    m.lower(): i for i, m in enumerate(calendar.month_abbr) if m}
WEEKDAYS = {d.lower(): i for i, d in enumerate(calendar.day_name)}
_PLACE = r"([A-Za-z][A-Za-z .'-]*?)"
_STOP = r"(?=\s+(?:to|from|on|in|for|next|this|leaving|departing|returning|return|back|around|under|below|with|and|business|economy|first|premium|direct|nonstop|tomorrow|today|one|cheap|\d)\b|\s*[,.!?]|\s*$)"


def _future(d: date, today: date) -> date:
    return d if d >= today else d.replace(year=d.year + 1)


def _parse_date(text: str, today: date) -> date | None:
    t = text.lower().strip()
    if m := re.match(r"(\d{4})-(\d{2})-(\d{2})", t):
        return date(*map(int, m.groups()))
    if t.startswith("tomorrow"):
        return today + timedelta(days=1)
    if t.startswith("today"):
        return today
    if m := re.match(r"(next|this)?\s*(monday|tuesday|wednesday|thursday|friday|saturday|sunday)", t):
        # "friday" / "this friday" / "next friday" → the next upcoming Friday (never today)
        return today + timedelta(days=(WEEKDAYS[m.group(2)] - today.weekday()) % 7 or 7)
    if m := re.match(r"(\d{1,2})(?:st|nd|rd|th)?\s+([a-z]+)\.?(?:\s+(\d{4}))?", t):
        if (mon := MONTHS.get(m.group(2)[:3])) and (mon := MONTHS.get(m.group(2), mon)):
            d = date(int(m.group(3) or today.year), mon, int(m.group(1)))
            return d if m.group(3) else _future(d, today)
    if m := re.match(r"([a-z]+)\.?\s+(\d{1,2})(?:st|nd|rd|th)?(?:,?\s+(\d{4}))?", t):
        if mon := MONTHS.get(m.group(1)) or MONTHS.get(m.group(1)[:3]):
            d = date(int(m.group(3) or today.year), mon, int(m.group(2)))
            return d if m.group(3) else _future(d, today)
    if m := re.match(r"(?:early|mid|late)?\s*([a-z]+)\b", t):
        if (mon := MONTHS.get(m.group(1))) and len(m.group(1)) >= 3:
            day = 25 if "late" in t else 15 if ("mid" in t or "early" not in t) else 5
            return _future(date(today.year, mon, day), today)
    return None


_DATE_PAT = (r"(\d{4}-\d{2}-\d{2}|tomorrow|today|(?:next |this )?(?:mon|tues|wednes|thurs|fri|satur|sun)day"
             r"|\d{1,2}(?:st|nd|rd|th)?\s+[a-z]{3,9}\.?(?:\s+\d{4})?|[a-z]{3,9}\.?\s+\d{1,2}(?:st|nd|rd|th)?(?:,?\s+\d{4})?"
             r"|(?:early |mid |late )?(?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*)")


def rule_extract(message: str, prior: TripQuery | None, today: date) -> TripQuery:
    t = " " + message.strip() + " "
    low = t.lower()
    q = prior.model_dump() if prior else {}

    if m := re.search(r"\bfrom\s+" + _PLACE + _STOP, t, re.I):
        q["origin"] = m.group(1).strip()
    for m in re.finditer(r"\bto\s+" + _PLACE + _STOP, t, re.I):
        cand = m.group(1).strip()
        if not re.fullmatch(r"(?i)(fly|go|travel|book|visit|return|come back|be|head)", cand):
            q["destination"] = cand
            break
    if not q.get("origin") and (m := re.match(r"\s*" + _PLACE + r"\s+to\s+", t, re.I)):
        cand = m.group(1).strip()  # "Trivandrum to Bali"
        if len(cand.split()) <= 3 and not re.search(r"(?i)\b(i|want|fly|flight|go|trip|need|like)\b", cand):
            q["origin"] = cand
    if not (q.get("origin") and q.get("destination")):
        codes = re.findall(r"\b([A-Z]{3})\b", t)
        if len(codes) >= 2:
            q["origin"] = q.get("origin") or codes[0]
            q["destination"] = q.get("destination") or codes[1]

    ret_m = re.search(r"\b(?:return(?:ing)?|back|coming back)\s+(?:on\s+|around\s+)?" + _DATE_PAT, low)
    dep_iter = [m for m in re.finditer(r"(?:\bon|\bin|\bleaving|\bdeparting|\baround|^|\s)\s*" + _DATE_PAT, low)
                if not (ret_m and m.start(1) >= ret_m.start(1) - 1 and m.end(1) <= ret_m.end(1) + 1)]
    for m in dep_iter:
        if d := _parse_date(m.group(1), today):
            q["departure_date"] = d
            break
    if ret_m and (d := _parse_date(ret_m.group(1), today)):
        q["return_date"] = d
    if (m := re.search(r"\bfor\s+(\d{1,2}|a)\s+(day|night|week)s?\b", low)) and q.get("departure_date"):
        n = 1 if m.group(1) == "a" else int(m.group(1))
        q["return_date"] = q["departure_date"] + timedelta(days=n * (7 if m.group(2) == "week" else 1))
    if "one way" in low or "one-way" in low:
        q["return_date"] = None

    if m := re.search(r"\b(\d)\s+(?:adults?|people|persons|passengers|pax|of us)\b", low):
        q["adults"] = int(m.group(1))
    for cabin, pat in [("premium_economy", r"premium"), ("business", r"business"), ("first", r"first class"),
                       ("economy", r"economy")]:
        if re.search(pat, low):
            q["cabin_class"] = cabin
            break
    if re.search(r"\b(direct|non-?stop)\b", low):
        q["max_stops"] = 0
    elif m := re.search(r"\b(?:max(?:imum)?|at most|up to)\s+(\d)\s+stops?\b", low):
        q["max_stops"] = int(m.group(1))
    if m := re.search(r"\b(?:under|below|less than|max(?:imum)?|budget(?: of)?|up to)\s*([$€£]|aud|usd|eur|gbp)?\s*(\d[\d,]*)", low):
        q["max_price"] = float(m.group(2).replace(",", ""))
        cur = {"$": None, "€": "EUR", "£": "GBP"}.get(m.group(1) or "", (m.group(1) or "").upper() or None)
        if cur:
            q["currency"] = cur
    if m := re.search(r"\b(aud|usd|eur|gbp|inr|sgd|nzd)\b", low):
        q["currency"] = m.group(1).upper()
    # A bare reply ("SYD", "Kochi") answers the question we just asked.
    before = prior.model_dump() if prior else None
    bare = message.strip(" .!?")
    if before and q == before and re.fullmatch(r"[A-Za-z][A-Za-z .'()-]{1,40}", bare) and len(bare.split()) <= 3 \
            and bare.lower() not in {"yes", "no", "ok", "okay", "thanks", "hi", "hello"}:
        if missing := [k for k in ("origin", "destination") if not q.get(k)]:
            q[missing[0]] = bare
    return TripQuery.model_validate(q)


def extract_trip(message: str, prior: TripQuery | None = None, today: date | None = None) -> tuple[TripQuery, str]:
    today = today or date.today()
    if got := _llm_extract(message, prior, today):
        return got
    return rule_extract(message, prior, today), "rules"
