"use client";

import { money, stopsOf, type Offer } from "@/lib/api";

export type FilterState = { stops: number[]; maxPrice: number | null; airlines: string[]; times: string[] };
export const NO_FILTERS: FilterState = { stops: [], maxPrice: null, airlines: [], times: [] };

export const TIMES = [
  { id: "night", label: "Night", hint: "00:00–04:59", from: 0, to: 5 },
  { id: "morning", label: "Morning", hint: "05:00–11:59", from: 5, to: 12 },
  { id: "afternoon", label: "Afternoon", hint: "12:00–17:59", from: 12, to: 18 },
  { id: "evening", label: "Evening", hint: "18:00–23:59", from: 18, to: 24 },
];
const STOP_LABEL = ["Direct", "1 stop", "2+ stops"];
const stopBucket = (o: Offer) => Math.min(stopsOf(o), 2);
const timeBucket = (o: Offer) => {
  const h = Number(o.slices[0].segments[0].departing_at.slice(11, 13));
  return TIMES.find((t) => h >= t.from && h < t.to)!.id;
};

export function applyFilters(offers: Offer[], f: FilterState) {
  return offers.filter((o) =>
    (!f.stops.length || f.stops.includes(stopBucket(o))) &&
    (f.maxPrice == null || o.total_amount <= f.maxPrice) &&
    (!f.airlines.length || f.airlines.includes(o.owner)) &&
    (!f.times.length || f.times.includes(timeBucket(o))));
}

const minBy = (offers: Offer[], key: (o: Offer) => string | number) => {
  const m = new Map<string | number, number>();
  for (const o of offers) m.set(key(o), Math.min(m.get(key(o)) ?? Infinity, o.total_amount));
  return m;
};
const toggle = <T,>(list: T[], v: T) => (list.includes(v) ? list.filter((x) => x !== v) : [...list, v]);

function Check({ checked, onChange, label, hint, price }: {
  checked: boolean; onChange: () => void; label: string; hint?: string; price?: string;
}) {
  return (
    <label className="flex cursor-pointer items-center gap-2.5 py-1 text-sm">
      <input type="checkbox" checked={checked} onChange={onChange} className="h-4 w-4 accent-[var(--color-accent)]" />
      <span className="flex-1">
        {label}
        {hint && <span className="block text-xs text-muted">{hint}</span>}
      </span>
      {price && <span className="num text-xs text-muted">{price}</span>}
    </label>
  );
}

export function Filters({ offers, value, onChange }: { offers: Offer[]; value: FilterState; onChange: (f: FilterState) => void }) {
  if (!offers.length) return null;
  const cur = offers[0].currency;
  const prices = offers.map((o) => o.total_amount);
  const lo = Math.floor(Math.min(...prices)), hi = Math.ceil(Math.max(...prices));
  const byStops = minBy(offers, stopBucket);
  const byAirline = minBy(offers, (o) => o.owner);
  const byTime = minBy(offers, timeBucket);
  const active = value.stops.length + value.airlines.length + value.times.length + (value.maxPrice != null ? 1 : 0);
  const section = "space-y-1 border-t border-line pt-4";

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <h2 className="font-semibold">Filters</h2>
        {active > 0 && <button type="button" onClick={() => onChange(NO_FILTERS)} className="text-sm text-accent hover:underline">Clear all</button>}
      </div>
      <fieldset className={section}>
        <legend className="mb-1 text-sm font-medium">Stops</legend>
        {[0, 1, 2].filter((s) => byStops.has(s)).map((s) => (
          <Check key={s} label={STOP_LABEL[s]} checked={value.stops.includes(s)}
            price={`from ${money(byStops.get(s), cur)}`} onChange={() => onChange({ ...value, stops: toggle(value.stops, s) })} />
        ))}
      </fieldset>
      {hi > lo && (
        <div className={section}>
          <label htmlFor="max-price" className="flex justify-between text-sm font-medium">
            Maximum price <span className="num font-normal text-muted">{money(value.maxPrice ?? hi, cur)}</span>
          </label>
          <input id="max-price" type="range" min={lo} max={hi} step={Math.max(1, Math.round((hi - lo) / 50))}
            value={value.maxPrice ?? hi} className="w-full accent-[var(--color-accent)]"
            onChange={(e) => { const v = Number(e.target.value); onChange({ ...value, maxPrice: v >= hi ? null : v }); }} />
          <div className="num flex justify-between text-xs text-muted"><span>{money(lo, cur)}</span><span>{money(hi, cur)}</span></div>
        </div>
      )}
      <fieldset className={section}>
        <legend className="mb-1 text-sm font-medium">Outbound departure</legend>
        {TIMES.filter((t) => byTime.has(t.id)).map((t) => (
          <Check key={t.id} label={t.label} hint={t.hint} checked={value.times.includes(t.id)}
            price={money(byTime.get(t.id), cur)} onChange={() => onChange({ ...value, times: toggle(value.times, t.id) })} />
        ))}
      </fieldset>
      <fieldset className={section}>
        <legend className="mb-1 text-sm font-medium">Airlines</legend>
        {[...byAirline.keys()].sort().map((a) => (
          <Check key={a} label={String(a)} checked={value.airlines.includes(String(a))}
            price={money(byAirline.get(a), cur)} onChange={() => onChange({ ...value, airlines: toggle(value.airlines, String(a)) })} />
        ))}
      </fieldset>
    </div>
  );
}
