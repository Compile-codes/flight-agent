"use client";

import { useEffect, useState } from "react";
import { SignInGate } from "@/components/Account";
import { api, money, routeLabel, type Snapshot, type Tracker } from "@/lib/api";

function Sparkline({ points, target }: { points: Snapshot[]; target: number | null }) {
  const vals = points.map((p) => p.min_price).filter((v): v is number => v != null);
  if (vals.length < 2) return <div className="text-xs text-muted">Needs 2+ checks for a trend</div>;
  const all = target ? [...vals, target] : vals;
  const lo = Math.min(...all), hi = Math.max(...all), W = 220, H = 48;
  const y = (v: number) => H - 4 - ((v - lo) / (hi - lo || 1)) * (H - 8);
  const x = (i: number) => (i / (vals.length - 1)) * W;
  return (
    <svg width={W} height={H} role="img" aria-label={`Price trend over ${vals.length} checks`} className="overflow-visible">
      {target != null && <line x1={0} x2={W} y1={y(target)} y2={y(target)} stroke="var(--color-warn)" strokeDasharray="3 3" strokeWidth={1} />}
      <polyline fill="none" stroke="var(--color-accent)" strokeWidth={1.75}
        points={vals.map((v, i) => `${x(i)},${y(v)}`).join(" ")} />
      <circle cx={x(vals.length - 1)} cy={y(vals[vals.length - 1])} r={3} fill="var(--color-accent)" />
    </svg>
  );
}

const INTERVALS = [
  { m: 60, label: "Every hour" }, { m: 180, label: "Every 3 hours" }, { m: 360, label: "Every 6 hours" },
  { m: 720, label: "Every 12 hours" }, { m: 1440, label: "Once a day" },
];
const every = (m: number) => (m >= 60 ? `${m / 60}h` : `${m}m`);

/** Inline editor for a tracker's budget (target price) and check interval. */
function EditTracker({ t, onDone }: { t: Tracker; onDone: (updated?: Tracker) => void }) {
  const [target, setTarget] = useState(t.target_price?.toString() ?? "");
  const [interval, setIntervalMinutes] = useState(t.interval_minutes);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const options = INTERVALS.some((o) => o.m === t.interval_minutes) ? INTERVALS : [...INTERVALS, { m: t.interval_minutes, label: `Every ${every(t.interval_minutes)}` }];

  async function save(e: React.FormEvent) {
    e.preventDefault();
    const price = target.trim() ? Number(target) : null;
    if (price != null && !(price > 0)) { setError("Enter a price above zero, or leave it empty."); return; }
    setBusy(true); setError(null);
    try { onDone(await api.updateTracker(t.id, { target_price: price, interval_minutes: interval })); }
    catch (err) { setError((err as Error).message); setBusy(false); }
  }

  return (
    <form onSubmit={save} className="reveal mt-4 flex flex-wrap items-end gap-3 border-t border-line pt-4">
      <label className="block">
        <span className="text-xs text-muted">Alert me below ({t.currency})</span>
        <input inputMode="decimal" value={target} onChange={(e) => setTarget(e.target.value)} placeholder="Any 10% drop" autoFocus
          className="num mt-1 block w-36 rounded-lg border border-line bg-raised px-3 py-1.5 text-sm outline-none focus:border-amber" />
      </label>
      <label className="block">
        <span className="text-xs text-muted">Check</span>
        <select value={interval} onChange={(e) => setIntervalMinutes(Number(e.target.value))}
          className="mt-1 block rounded-lg border border-line bg-raised px-3 py-1.5 text-sm outline-none focus:border-amber">
          {options.map((o) => <option key={o.m} value={o.m}>{o.label}</option>)}
        </select>
      </label>
      <div className="flex gap-2">
        <button disabled={busy} className="btn-primary rounded-lg px-3.5 py-1.5 text-sm font-semibold disabled:opacity-60">{busy ? "Saving…" : "Save"}</button>
        <button type="button" onClick={() => onDone()} className="rounded-lg px-3 py-1.5 text-sm text-muted hover:text-ink">Cancel</button>
      </div>
      {error && <p role="alert" className="w-full text-sm text-warn">{error}</p>}
    </form>
  );
}

export default function TrackersPage() {
  return (
    <div className="mx-auto max-w-4xl space-y-5 px-5 py-10">
      <div>
        <h1 className="text-3xl font-semibold tracking-tight">Price alerts</h1>
        <p className="mt-1 text-sm text-muted">Background workers re-check each search on its schedule and flag drops below your budget.</p>
      </div>
      <SignInGate what="your price alerts"><Trackers /></SignInGate>
    </div>
  );
}

function Trackers() {
  const [trackers, setTrackers] = useState<Tracker[] | null>(null);
  const [history, setHistory] = useState<Record<number, Snapshot[]>>({});
  const [error, setError] = useState<string | null>(null);
  const [checking, setChecking] = useState<number | null>(null);
  const [editing, setEditing] = useState<number | null>(null);

  const load = () =>
    api.trackers()
      .then(async (ts) => {
        const hs = await Promise.all(ts.map((t) => api.history(t.id)));
        setTrackers(ts);
        setHistory(Object.fromEntries(ts.map((t, i) => [t.id, hs[i]])));
      })
      .catch((e: Error) => setError(e.message));
  useEffect(() => { load(); }, []);

  async function checkNow(id: number) {
    setChecking(id);
    try { await api.checkNow(id); } catch (e) { setError((e as Error).message); }
    setChecking(null);
    load();
  }

  const replace = (u: Tracker) => setTrackers((ts) => ts?.map((t) => (t.id === u.id ? u : t)) ?? null);

  return (
    <div className="space-y-3">
      {error && <p className="text-sm text-warn">{error}</p>}
      {trackers?.length === 0 && <p className="text-sm text-muted">Nothing tracked yet. Run a search and choose “Get price alerts”.</p>}
      {trackers?.map((t) => {
        const h = history[t.id] ?? [];
        const alerts = h.filter((s) => s.alert).length;
        return (
          <article key={t.id} className="rounded-2xl border border-line bg-card p-5">
            <div className={`flex flex-wrap items-center justify-between gap-4 ${t.active ? "" : "opacity-60"}`}>
              <div className="min-w-0">
                <div className="num font-medium">{routeLabel(t.query)}</div>
                <div className="num mt-1 text-sm text-muted">
                  Now {money(t.last_price, t.currency)} · lowest {money(t.lowest_price, t.currency)}
                  {t.target_price ? ` · budget ${money(t.target_price, t.currency)}` : " · alerts on 10% drops"}
                  {" · "}every {every(t.interval_minutes)}{t.active ? "" : " · paused"}
                </div>
                {alerts > 0 && <div className="mt-1 text-sm font-medium text-warn">{alerts} price alert{alerts > 1 ? "s" : ""}</div>}
              </div>
              <Sparkline points={h} target={t.target_price} />
            </div>
            <div className="mt-3 flex flex-wrap gap-x-4 gap-y-2 text-sm">
              <button onClick={() => checkNow(t.id)} disabled={checking === t.id} className="text-accent hover:underline disabled:opacity-50">
                {checking === t.id ? "Checking…" : "Check now"}
              </button>
              <button onClick={() => setEditing(editing === t.id ? null : t.id)} aria-expanded={editing === t.id} className="text-muted hover:text-ink">
                Edit budget
              </button>
              <button onClick={() => api.updateTracker(t.id, { active: !t.active }).then(replace).catch((e: Error) => setError(e.message))} className="text-muted hover:text-ink">
                {t.active ? "Pause" : "Resume"}
              </button>
              <button onClick={() => api.deleteTracker(t.id).then(load)} className="text-muted hover:text-warn">Delete</button>
            </div>
            {editing === t.id && <EditTracker t={t} onDone={(u) => { if (u) replace(u); setEditing(null); }} />}
          </article>
        );
      })}
    </div>
  );
}
