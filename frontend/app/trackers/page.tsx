"use client";

import { useEffect, useState } from "react";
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

export default function TrackersPage() {
  const [trackers, setTrackers] = useState<Tracker[] | null>(null);
  const [history, setHistory] = useState<Record<number, Snapshot[]>>({});
  const [error, setError] = useState<string | null>(null);
  const [checking, setChecking] = useState<number | null>(null);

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

  return (
    <div className="mx-auto max-w-4xl space-y-5 px-5 py-10">
      <div>
        <h1 className="text-3xl font-semibold tracking-tight">Price alerts</h1>
        <p className="mt-1 text-sm text-muted">Background workers re-check each search on its schedule and flag drops.</p>
      </div>
      {error && <p className="text-sm text-warn">{error}</p>}
      {trackers?.length === 0 && <p className="text-sm text-muted">Nothing tracked yet. Run a search and choose “Get price alerts”.</p>}
      <div className="space-y-3">
        {trackers?.map((t) => {
          const h = history[t.id] ?? [];
          const alerts = h.filter((s) => s.alert).length;
          return (
            <article key={t.id} className={`rounded-2xl border border-line bg-card p-5 ${t.active ? "" : "opacity-60"}`}>
              <div className="flex flex-wrap items-center justify-between gap-4">
                <div className="min-w-0">
                  <div className="num font-medium">{routeLabel(t.query)}</div>
                  <div className="num mt-1 text-sm text-muted">
                    Now {money(t.last_price, t.currency)} · lowest {money(t.lowest_price, t.currency)}
                    {t.target_price ? ` · target ${money(t.target_price, t.currency)}` : " · alerts on 10% drops"}
                    {" · "}every {t.interval_minutes >= 60 ? `${t.interval_minutes / 60}h` : `${t.interval_minutes}m`}
                  </div>
                  {alerts > 0 && <div className="mt-1 text-sm font-medium text-warn">{alerts} price alert{alerts > 1 ? "s" : ""}</div>}
                </div>
                <Sparkline points={h} target={t.target_price} />
                <div className="flex gap-3 text-sm">
                  <button onClick={() => checkNow(t.id)} disabled={checking === t.id} className="text-accent hover:underline disabled:opacity-50">
                    {checking === t.id ? "Checking…" : "Check now"}
                  </button>
                  <button onClick={() => api.setActive(t.id, !t.active).then(load)} className="text-muted hover:text-ink">
                    {t.active ? "Pause" : "Resume"}
                  </button>
                  <button onClick={() => api.deleteTracker(t.id).then(load)} className="text-muted hover:text-warn">Delete</button>
                </div>
              </div>
            </article>
          );
        })}
      </div>
    </div>
  );
}
