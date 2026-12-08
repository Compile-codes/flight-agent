"use client";

import Link from "next/link";
import { useMemo, useRef, useState, useSyncExternalStore } from "react";
import { AgentPrompt } from "@/components/AgentPrompt";
import { Filters, NO_FILTERS, applyFilters, type FilterState } from "@/components/Filters";
import { IntentChips, type Intent } from "@/components/IntentChips";
import { OfferCard } from "@/components/OfferCard";
import { ThinkingStream, type Turn } from "@/components/ThinkingStream";
import { BellIcon, FilterIcon } from "@/components/icons";
import { session } from "@/lib/session";
import { CABINS, api, dur, money, shortDate, stopsOf, totalMinutes, type Offer, type TripQuery } from "@/lib/api";

type Sort = "best" | "cheapest" | "fastest";

const EXAMPLES = [
  "business class from Perth to London in late April for 2 weeks",
  "Sydney to Tokyo on 15 March, back 29 March, 2 adults",
  "direct from Melbourne to Auckland next Friday under $500",
];
const REFINE = ["make it direct", "from Melbourne", "2 adults", "business class"];
const EMPTY: Intent = { from: null, to: null, depart: "", ret: "", roundTrip: true, adults: 1, cabin: "economy", direct: false };

const iso = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
const noop = () => () => {};
const todayIso = () => iso(new Date());
const SORTERS: Record<Sort, (a: Offer, b: Offer) => number> = {
  best: (a, b) => (b.score ?? 0) - (a.score ?? 0),
  cheapest: (a, b) => a.total_amount - b.total_amount,
  fastest: (a, b) => totalMinutes(a) - totalMinutes(b),
};

/** A plain-language reason for each offer, computed from the ranking data rather than generated. */
function why(o: Offer, all: Offer[]): string {
  const best = all.find((x) => x.tags.includes("best")) ?? all[0];
  const cur = o.currency;
  const dp = o.total_amount - best.total_amount, dt = totalMinutes(o) - totalMinutes(best);
  const stops = stopsOf(o);
  if (o.id === best.id) {
    const also = [o.tags.includes("cheapest") && "the cheapest", o.tags.includes("fastest") && "the fastest"].filter(Boolean);
    return `Top score on price, flying time and stops${also.length ? `, and it's also ${also.join(" and ")}` : ""}. ${stops === 0 ? "Direct both ways." : `${stops} stop${stops > 1 ? "s" : ""} at most.`}`;
  }
  if (o.tags.includes("cheapest")) return `Lowest fare: ${money(-dp, cur)} less than the best pick${dt > 0 ? `, for ${dur(dt)} more travel time` : ""}.`;
  if (o.tags.includes("fastest")) return `Shortest trip: ${dur(-dt)} quicker than the best pick${dp > 0 ? ` for ${money(dp, cur)} more` : ""}.`;
  const parts = [
    dp > 0 ? `${money(dp, cur)} more` : dp < 0 ? `${money(-dp, cur)} cheaper` : "the same price",
    dt > 0 ? `${dur(dt)} longer` : dt < 0 ? `${dur(-dt)} quicker` : "the same flying time",
  ];
  return `${parts.join(" and ")} than the best pick${stops === 0 ? ", and direct" : ""}.`.replace(/^./, (c) => c.toUpperCase());
}

export default function SearchPage() {
  const today = useSyncExternalStore(noop, todayIso, () => "");
  const [intent, setIntent] = useState<Intent>(EMPTY);
  const [prompt, setPrompt] = useState("");
  const [thread, setThread] = useState<string>();
  const [turns, setTurns] = useState<Turn[]>([]);
  const [manual, setManual] = useState(false);
  const [dirty, setDirty] = useState(false);

  const [query, setQuery] = useState<TripQuery | null>(null);
  const [offers, setOffers] = useState<Offer[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [filters, setFilters] = useState<FilterState>(NO_FILTERS);
  const [sort, setSort] = useState<Sort>("best");
  const [notice, setNotice] = useState<React.ReactNode>(null);
  const [saved, setSaved] = useState<string[]>([]);
  const [alertOpen, setAlertOpen] = useState(false);
  const [target, setTarget] = useState("");
  const promptRef = useRef<HTMLTextAreaElement>(null);
  const results = useRef<HTMLDivElement>(null);
  const nextId = useRef(0);

  const update = (id: number, patch: Partial<Turn>) => setTurns((ts) => ts.map((t) => (t.id === id ? { ...t, ...patch } : t)));
  const begin = (asked: string, source: Turn["source"]) => {
    const id = ++nextId.current;
    setTurns((ts) => [...ts, { id, asked, source, state: "pending" }]);
    return id;
  };

  function show(q: TripQuery | null, list: Offer[]) {
    setQuery(q); setOffers(list); setFilters(NO_FILTERS); setSort("best"); setSaved([]); setAlertOpen(false); setDirty(false);
    if (list.length) setTimeout(() => results.current?.scrollIntoView({ behavior: "smooth", block: "start" }), 900);
  }

  /** Replace bare airport codes from the agent with "City (CODE)" once the names are known. */
  function nameAirports(q: TripQuery) {
    for (const key of ["from", "to"] as const) {
      const code = key === "from" ? q.origin : q.destination;
      if (!code) continue;
      api.places(code).then((ps) => {
        const p = ps.find((x) => x.iata_code === code);
        if (p) setIntent((i) => (i[key]?.code === code ? { ...i, [key]: { code, label: `${p.city} (${code})` } } : i));
      }).catch(() => {});
    }
  }

  async function ask(text: string) {
    const t = text.trim();
    if (!t || busy) return;
    setBusy(true); setError(null); setNotice(null); setPrompt("");
    const id = begin(t, "agent");
    try {
      const r = await api.chat(t, thread);
      setThread(r.thread_id);
      update(id, { state: "done", reply: r.reply, trace: r.trace, status: r.status });
      const q = r.query;
      if (q) {
        setIntent({
          from: q.origin ? { code: q.origin, label: q.origin } : null,
          to: q.destination ? { code: q.destination, label: q.destination } : null,
          depart: q.departure_date ?? "", ret: q.return_date ?? "", roundTrip: !!q.return_date || !q.departure_date,
          adults: q.adults, cabin: q.cabin_class, direct: q.max_stops === 0,
        });
        nameAirports(q);
      }
      if (r.status === "offers" || r.status === "no_offers") show(q, r.offers);
      else setTimeout(() => promptRef.current?.focus(), 50);
    } catch (e) {
      update(id, { state: "error", reply: `I couldn't reach the flight agent: ${(e as Error).message}. Is the API running on port 8000?` });
    } finally {
      setBusy(false);
    }
  }

  async function searchIntent() {
    const v = intent;
    if (!v.from || !v.to) return setError("Add where you're flying from and to. Pick a city from the list, or type a three-letter airport code.");
    if (v.from.code === v.to.code) return setError("The departure and arrival airports are the same.");
    if (!v.depart) return setError("Add a departure date.");
    if (v.roundTrip && (!v.ret || v.ret < v.depart)) return setError("Add a return date on or after the departure date, or switch to one way.");
    const q: TripQuery = {
      origin: v.from.code, destination: v.to.code, departure_date: v.depart, return_date: v.roundTrip ? v.ret : null,
      adults: v.adults, cabin_class: v.cabin, max_stops: v.direct ? 0 : null, max_price: null, currency: "USD",
    };
    setBusy(true); setError(null); setNotice(null);
    const id = begin(`${v.from.code} → ${v.to.code}, ${shortDate(v.depart)}${v.roundTrip ? ` – ${shortDate(v.ret)}` : ", one way"}, ${v.adults} adult${v.adults > 1 ? "s" : ""}, ${CABINS[v.cabin]}${v.direct ? ", direct only" : ""}`, "manual");
    try {
      const list = await api.search(q);
      update(id, {
        state: "done", trace: ["tool search_flights", "rank"],
        reply: list.length ? `Found ${list.length} offers for ${q.origin} → ${q.destination}.` : "No flights for that search. Try other dates or allow stops.",
      });
      show(q, list);
    } catch (e) {
      update(id, { state: "error", reply: `The search failed: ${(e as Error).message}` });
    } finally {
      setBusy(false);
    }
  }

  function reset() {
    setTurns([]); setThread(undefined); setIntent(EMPTY); setQuery(null); setOffers(null); setManual(false);
    setDirty(false); setError(null); setNotice(null);
    setTimeout(() => promptRef.current?.focus(), 50);
  }

  const needSignIn = (what: string) => {
    if (session.get()) return false;
    setAlertOpen(false);
    setNotice(<><Link href="/login?next=/" className="font-medium underline underline-offset-4">Sign in</Link> to {what}. Each account keeps its own trips and alerts.</>);
    return true;
  };

  async function save(o: Offer) {
    if (!query || needSignIn("save trips")) return;
    try {
      await api.saveTrip(`${query.origin} → ${query.destination}`, query, o);
      setSaved((s) => [...s, o.id]);
      setNotice(<>Trip saved. <Link href="/trips" className="font-medium underline underline-offset-4">See saved trips</Link></>);
    } catch (e) {
      setNotice(`Couldn't save the trip: ${(e as Error).message}`);
    }
  }

  async function track(e: React.FormEvent) {
    e.preventDefault();
    if (!query) return;
    try {
      await api.track(query, target ? Number(target) : null);
      setAlertOpen(false);
      setNotice(<>Price alert set. The worker checks every 6 hours. <Link href="/trackers" className="font-medium underline underline-offset-4">See price alerts</Link></>);
    } catch (err) {
      setNotice(`Couldn't set the alert: ${(err as Error).message}`);
    }
  }

  const visible = useMemo(() => (offers ? applyFilters(offers, filters).sort(SORTERS[sort]) : []), [offers, filters, sort]);
  const tops = useMemo(() => {
    const list = offers ? applyFilters(offers, filters) : [];
    return (Object.keys(SORTERS) as Sort[]).map((s) => ({ s, o: [...list].sort(SORTERS[s])[0] }));
  }, [offers, filters]);

  const started = turns.length > 0;
  const editIntent = (patch: Partial<Intent>) => { setIntent((i) => ({ ...i, ...patch })); setDirty(true); };
  const chipBar = (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-3">
      <IntentChips value={intent} onChange={editIntent} today={today} />
      {(dirty || !started) && (
        <button type="button" onClick={searchIntent} disabled={busy} className="btn-primary rounded-full px-4 py-1.5 text-sm font-semibold disabled:opacity-50">
          {started ? "Update results" : "Search flights"}
        </button>
      )}
    </div>
  );
  const errorLine = error && <p role="alert" className="reveal rounded-xl bg-warn/10 px-4 py-2.5 text-sm text-warn ring-1 ring-warn/30">{error}</p>;

  return (
    <div className={`relative isolate overflow-x-clip ${started ? "pb-36" : ""}`}>
      <div aria-hidden className="aurora -z-10" data-thinking={busy} />

      {!started ? (
        <section className="mx-auto flex max-w-3xl flex-col px-5 pb-20 pt-[12vh] sm:pt-[16vh]">
          <h1 className="text-5xl font-semibold tracking-[-0.035em] text-ink [text-wrap:balance] sm:text-7xl">Where to?</h1>
          <p className="mt-4 max-w-xl text-lg text-muted">
            Tell the agent about your trip in your own words, or say it out loud. It finds the flights, ranks them and explains its picks.
          </p>
          <div className="mt-9">
            <AgentPrompt ref={promptRef} size="hero" value={prompt} onChange={setPrompt} onSubmit={ask} busy={busy}
              placeholders={EXAMPLES.map((e) => `“${e}”`)} onVoiceError={setError} />
          </div>
          <ul className="mt-4 flex flex-wrap gap-2" aria-label="Example requests">
            {EXAMPLES.map((ex) => (
              <li key={ex}>
                <button type="button" onClick={() => ask(ex)}
                  className="rounded-full border border-line bg-card/60 px-3.5 py-1.5 text-left text-sm text-muted backdrop-blur-sm transition-colors hover:border-amber/70 hover:text-ink">
                  {ex}
                </button>
              </li>
            ))}
          </ul>
          <div className="mt-10 space-y-4">
            {manual ? <div className="reveal">{chipBar}</div> : (
              <button type="button" onClick={() => setManual(true)} className="text-sm text-muted underline decoration-faint underline-offset-4 hover:text-ink">
                Prefer to fill in the details yourself?
              </button>
            )}
            {errorLine}
          </div>
          <p className="mt-16 text-sm text-faint">
            A LangGraph agent with five tools, live Duffel offers and a rule-based fallback, so it works with no API keys.{" "}
            <a href="/site/index.html" className="text-muted underline decoration-faint underline-offset-4 hover:text-ink">See how it works</a>
          </p>
        </section>
      ) : (
        <section className="mx-auto max-w-3xl space-y-7 px-5 pt-10">
          <div className="flex items-center justify-between gap-4">
            <h1 className="text-2xl font-semibold tracking-tight">Your trip</h1>
            <button type="button" onClick={reset} className="rounded-full border border-line px-3.5 py-1.5 text-sm text-muted transition-colors hover:border-amber/70 hover:text-ink">
              New trip
            </button>
          </div>
          <ThinkingStream turns={turns} />
          {(intent.from || intent.to || manual) && (
            <div className="space-y-2 rounded-2xl border border-line bg-card/80 p-4">
              <p className="text-sm text-muted">What the agent understood. Select any detail to change it.</p>
              {chipBar}
            </div>
          )}
          {errorLine}
        </section>
      )}

      {started && (
        <div className="fixed inset-x-0 bottom-0 z-30 bg-gradient-to-t from-paper via-paper/90 to-transparent px-4 pb-4 pt-10">
          <div className="mx-auto max-w-3xl space-y-2">
            {thread && !busy && (
              <ul className="flex flex-wrap gap-1.5" aria-label="Quick refinements">
                {REFINE.map((r) => (
                  <li key={r}>
                    <button type="button" onClick={() => ask(r)}
                      className="rounded-full border border-line bg-card/80 px-3 py-1 text-xs text-muted backdrop-blur-sm transition-colors hover:border-amber/70 hover:text-ink">
                      {r}
                    </button>
                  </li>
                ))}
              </ul>
            )}
            <AgentPrompt ref={promptRef} size="compact" value={prompt} onChange={setPrompt} onSubmit={ask} busy={busy}
              placeholders={[turns.at(-1)?.status === "needs_clarification" ? "Answer the agent…" : "Refine it, or ask for something new…"]} onVoiceError={setError} />
          </div>
        </div>
      )}

      <div ref={results} className="mx-auto max-w-6xl scroll-mt-20 px-5 py-10">
        {busy && !offers && started && (
          <div className="grid gap-6 lg:grid-cols-[16rem_minmax(0,1fr)]" aria-hidden>
            <div className="hidden space-y-3 lg:block">{[0, 1, 2].map((i) => <div key={i} className="skeleton h-24 rounded-2xl" />)}</div>
            <div className="space-y-3"><div className="skeleton h-20 rounded-2xl" />{[0, 1, 2].map((i) => <div key={i} className="skeleton h-40 rounded-2xl" />)}</div>
          </div>
        )}

        {offers && query && (
          <div className="grid gap-6 lg:grid-cols-[16rem_minmax(0,1fr)]">
            <aside className="lg:sticky lg:top-20 lg:self-start">
              <details className="rounded-2xl border border-line bg-card lg:hidden">
                <summary className="flex cursor-pointer items-center gap-2 px-4 py-3 font-medium"><FilterIcon /> Filters</summary>
                <div className="border-t border-line p-4"><Filters offers={offers} value={filters} onChange={setFilters} /></div>
              </details>
              <div className="hidden rounded-2xl border border-line bg-card p-5 lg:block"><Filters offers={offers} value={filters} onChange={setFilters} /></div>
            </aside>

            <section className="min-w-0 space-y-4" aria-label="Results">
              <div className="flex flex-wrap items-end justify-between gap-3">
                <div>
                  <h2 className="text-2xl font-semibold tracking-tight">{query.origin} → {query.destination}{query.return_date ? " and back" : ""}</h2>
                  <p className="num text-sm text-muted">
                    {shortDate(query.departure_date)}{query.return_date ? ` – ${shortDate(query.return_date)}` : ""} · {query.adults} adult{query.adults > 1 ? "s" : ""} · {CABINS[query.cabin_class]}
                    {query.max_stops === 0 ? " · direct only" : ""} · {visible.length} of {offers.length} offers
                  </p>
                </div>
                <div className="relative">
                  <button type="button" onClick={() => { if (!needSignIn("set price alerts")) setAlertOpen((v) => !v); }} aria-expanded={alertOpen}
                    className="flex items-center gap-2 rounded-full border border-line px-4 py-2 text-sm font-medium transition-colors hover:border-amber hover:text-cream">
                    <BellIcon /> Get price alerts
                  </button>
                  {alertOpen && (
                    <form onSubmit={track} className="reveal absolute right-0 top-full z-20 mt-2 w-72 space-y-3 rounded-2xl border border-line bg-raised p-4 shadow-2xl shadow-black/60">
                      <label htmlFor="target" className="block text-sm font-medium">Alert me when the price drops to</label>
                      <input id="target" type="number" min={1} inputMode="decimal" value={target} onChange={(e) => setTarget(e.target.value)}
                        placeholder={offers[0] ? `e.g. ${Math.floor(Math.min(...offers.map((o) => o.total_amount)) * 0.9)}` : ""}
                        className="w-full rounded-lg border border-line bg-card px-3 py-2 outline-none focus:border-amber" />
                      <p className="text-xs text-muted">Leave it empty to get an alert whenever the price falls 10% below the lowest seen.</p>
                      <button className="btn-primary w-full rounded-lg py-2 text-sm font-semibold">Start tracking</button>
                    </form>
                  )}
                </div>
              </div>

              {notice && <p role="status" className="reveal rounded-xl bg-good-soft px-4 py-2.5 text-sm text-good">{notice}</p>}

              {offers.length > 0 && (
                <div role="tablist" aria-label="Sort offers" className="grid grid-cols-3 gap-1 rounded-2xl border border-line bg-card p-1">
                  {tops.map(({ s, o }) => (
                    <button key={s} role="tab" aria-selected={sort === s} onClick={() => setSort(s)}
                      className={`rounded-xl px-3 py-2.5 text-left transition-colors sm:px-4 ${sort === s ? "bg-raised ring-1 ring-amber/60" : "hover:bg-raised/60"}`}>
                      <span className={`block text-sm font-semibold capitalize ${sort === s ? "text-cream" : "text-ink"}`}>{s}</span>
                      <span className={`num block text-sm ${sort === s ? "text-amber" : "text-muted"}`}>{o ? money(o.total_amount, o.currency) : "—"}</span>
                      <span className="num block text-xs text-faint">{o ? dur(totalMinutes(o)) : ""}</span>
                    </button>
                  ))}
                </div>
              )}

              {visible.map((o) => (
                <OfferCard key={o.id} offer={o} adults={query.adults} why={why(o, offers)} actions={
                  <button type="button" onClick={() => save(o)} disabled={saved.includes(o.id)}
                    className="btn-primary rounded-lg px-5 py-2 text-sm font-semibold disabled:opacity-60">
                    {saved.includes(o.id) ? "Saved" : "Save trip"}
                  </button>
                } />
              ))}

              {offers.length > 0 && visible.length === 0 && (
                <div className="rounded-2xl border border-dashed border-line p-10 text-center text-sm text-muted">
                  No flights match these filters. <button onClick={() => setFilters(NO_FILTERS)} className="text-amber underline underline-offset-4">Clear filters</button>
                </div>
              )}
              {offers.length === 0 && (
                <div className="rounded-2xl border border-dashed border-line p-10 text-center text-sm text-muted">
                  No flights for this search. Ask the agent to try other dates, or allow stops.
                </div>
              )}
              <p className="pt-2 text-xs text-faint">Prices are demo data from Duffel test mode or the offline mock provider. Booking isn&apos;t available yet.</p>
            </section>
          </div>
        )}
      </div>
    </div>
  );
}
