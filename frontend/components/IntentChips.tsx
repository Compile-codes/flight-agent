"use client";

import { useId, useRef, useState } from "react";
import { CABINS, shortDate, type TripQuery } from "@/lib/api";
import { PlaceInput, type PlaceValue } from "./PlaceInput";
import { TravellersPanel } from "./TravellersPicker";
import { CalendarIcon, LandingIcon, PersonIcon, ReturnIcon, SwapIcon, TakeoffIcon } from "./icons";

export type Intent = {
  from: PlaceValue; to: PlaceValue; depart: string; ret: string; roundTrip: boolean;
  adults: number; cabin: TripQuery["cabin_class"]; direct: boolean;
};

/** A chip that opens a small editor beneath it. Closes on Escape or when focus leaves. */
function Chip({ icon, label, value, empty, children }: {
  icon: React.ReactNode; label: string; value: string; empty: boolean;
  children: (close: () => void) => React.ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const id = useId();
  const box = useRef<HTMLDivElement>(null);
  const close = () => { setOpen(false); document.getElementById(`${id}-trigger`)?.focus(); };
  return (
    <div ref={box} className={`relative ${open ? "z-40" : ""}`}
      onBlur={(e) => { if (open && !box.current?.contains(e.relatedTarget as Node)) setOpen(false); }}
      onKeyDown={(e) => { if (e.key === "Escape" && open) { e.stopPropagation(); close(); } }}>
      <button id={`${id}-trigger`} type="button" aria-expanded={open} aria-controls={id} onClick={() => setOpen((v) => !v)}
        className={`group flex items-center gap-2 rounded-full border py-1.5 pl-2.5 pr-3.5 text-sm transition-[border-color,background-color] duration-300 ${
          empty ? "border-dashed border-faint text-muted hover:border-amber hover:text-ink"
            : open ? "border-amber bg-accent-soft text-cream" : "border-line bg-card/80 text-ink hover:border-amber/70"}`}>
        <span aria-hidden className={empty ? "text-faint" : "text-amber"}>{icon}</span>
        <span className="sr-only">{label}: </span>
        <span className="num whitespace-nowrap font-medium">{value}</span>
      </button>
      {open && (
        <div id={id} role="dialog" aria-label={`Edit ${label.toLowerCase()}`}
          className="reveal absolute left-0 top-full z-40 mt-2 rounded-2xl border border-line bg-raised p-3 shadow-2xl shadow-black/60">
          {children(close)}
        </div>
      )}
    </div>
  );
}

export function IntentChips({ value, onChange, today }: {
  value: Intent; onChange: (patch: Partial<Intent>) => void; today: string;
}) {
  const v = value;
  const dateField = "w-56 rounded-lg border border-line bg-card px-3 py-2 font-medium outline-none focus:border-amber";
  return (
    <div className="flex flex-wrap items-center gap-2" role="group" aria-label="What the agent understood. Select a detail to change it.">
      <Chip icon={<TakeoffIcon />} label="From" value={v.from?.label ?? "Add origin"} empty={!v.from}>
        {(close) => (
          <div className="w-72"><PlaceInput label="From" value={v.from} placeholder="City or airport" icon={<TakeoffIcon />} autoFocus
            onChange={(p) => { onChange({ from: p }); if (p && p.label !== p.code) close(); }} /></div>
        )}
      </Chip>
      <button type="button" aria-label="Swap origin and destination" onClick={() => onChange({ from: v.to, to: v.from })}
        className="grid h-8 w-8 place-items-center rounded-full text-muted transition-colors hover:bg-raised hover:text-amber">
        <SwapIcon />
      </button>
      <Chip icon={<LandingIcon />} label="To" value={v.to?.label ?? "Add destination"} empty={!v.to}>
        {(close) => (
          <div className="w-72"><PlaceInput label="To" value={v.to} placeholder="City or airport" icon={<LandingIcon />} autoFocus
            onChange={(p) => { onChange({ to: p }); if (p && p.label !== p.code) close(); }} /></div>
        )}
      </Chip>
      <Chip icon={<CalendarIcon />} label="Departure date" value={v.depart ? shortDate(v.depart) : "Add date"} empty={!v.depart}>
        {(close) => (
          <label className="block space-y-1.5 text-sm">
            <span className="font-medium">Departure date</span>
            <input type="date" autoFocus value={v.depart} min={today || undefined} className={`${dateField} block`}
              onChange={(e) => { const d = e.target.value; onChange({ depart: d, ...(v.ret && v.ret < d ? { ret: "" } : {}) }); if (d) close(); }} />
          </label>
        )}
      </Chip>
      <Chip icon={<ReturnIcon />} label="Return" value={!v.roundTrip ? "One way" : v.ret ? shortDate(v.ret) : "Add return"} empty={v.roundTrip && !v.ret}>
        {(close) => (
          <div className="space-y-3 text-sm">
            <div role="radiogroup" aria-label="Trip type" className="flex gap-1 rounded-full bg-card p-1">
              {[true, false].map((rt) => (
                <button key={String(rt)} type="button" role="radio" aria-checked={v.roundTrip === rt}
                  onClick={() => { onChange({ roundTrip: rt }); if (!rt) close(); }}
                  className={`flex-1 rounded-full px-3 py-1.5 font-medium transition-colors ${v.roundTrip === rt ? "bg-raised text-cream ring-1 ring-amber/60" : "text-muted hover:text-ink"}`}>
                  {rt ? "Return" : "One way"}
                </button>
              ))}
            </div>
            {v.roundTrip && (
              <label className="block space-y-1.5">
                <span className="font-medium">Return date</span>
                <input type="date" value={v.ret} min={v.depart || today || undefined} className={`${dateField} block`}
                  onChange={(e) => { onChange({ ret: e.target.value }); if (e.target.value) close(); }} />
              </label>
            )}
          </div>
        )}
      </Chip>
      <Chip icon={<PersonIcon />} label="Travellers and cabin" value={`${v.adults} adult${v.adults > 1 ? "s" : ""} · ${CABINS[v.cabin]}`} empty={false}>
        {(close) => <TravellersPanel adults={v.adults} cabin={v.cabin} onChange={(a, c) => onChange({ adults: a, cabin: c })} onDone={close} />}
      </Chip>
      <button type="button" aria-pressed={v.direct} onClick={() => onChange({ direct: !v.direct })}
        className={`rounded-full border px-3.5 py-1.5 text-sm font-medium transition-colors ${v.direct ? "border-amber bg-accent-soft text-cream" : "border-line text-muted hover:border-amber/70 hover:text-ink"}`}>
        Direct only
      </button>
    </div>
  );
}
