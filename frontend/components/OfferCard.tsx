"use client";

import { useId, useState } from "react";
import { dayShift, dur, hm, money, type Offer, type Slice } from "@/lib/api";
import { SparkIcon } from "./icons";

const TAG: Record<string, { label: string; cls: string }> = {
  best: { label: "Best", cls: "bg-cream text-on-amber" },
  cheapest: { label: "Cheapest", cls: "bg-good-soft text-good" },
  fastest: { label: "Fastest", cls: "bg-accent-soft text-accent" },
};

const HUES = [18, 32, 200, 160, 260, 340, 120, 220];
function AirlineMark({ code, name }: { code: string; name: string }) {
  const hue = HUES[[...code].reduce((n, c) => n + c.charCodeAt(0), 0) % HUES.length];
  return (
    <span aria-hidden title={name}
      className="grid h-9 w-9 shrink-0 place-items-center rounded-lg text-xs font-semibold text-white"
      style={{ background: `oklch(0.42 0.12 ${hue})` }}>
      {code}
    </span>
  );
}

function SliceRow({ slice, owner }: { slice: Slice; owner: string }) {
  const first = slice.segments[0];
  const last = slice.segments[slice.segments.length - 1];
  const stops = slice.segments.length - 1;
  const via = slice.segments.slice(0, -1).map((g) => g.destination);
  const plus = dayShift(first.departing_at, last.arriving_at);
  return (
    <div className="grid grid-cols-[auto_1fr] items-center gap-3 sm:gap-4">
      <AirlineMark code={first.carrier} name={owner} />
      <div className="grid grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-3">
        <div className="num text-right">
          <div className="text-lg font-semibold leading-tight">{hm(first.departing_at)}</div>
          <div className="text-xs text-muted">{slice.origin}</div>
        </div>
        <div className="text-center">
          <div className="num text-xs text-muted">{dur(slice.duration_minutes)}</div>
          <div className="relative my-1.5 h-px bg-faint">
            <div className="absolute inset-0 flex items-center justify-evenly">
              {via.map((v) => <span key={v} className="h-1.5 w-1.5 rounded-full bg-amber ring-2 ring-card" />)}
            </div>
            <span aria-hidden className="absolute -right-0.5 -top-[3px] h-1.5 w-1.5 rotate-45 border-r border-t border-faint" />
          </div>
          <div className={`text-xs ${stops === 0 ? "font-medium text-good" : "text-amber"}`}>
            {stops === 0 ? "Direct" : `${stops} stop${stops > 1 ? "s" : ""}`}
            {stops > 0 && <span className="text-muted"> · {via.join(", ")}</span>}
          </div>
        </div>
        <div className="num">
          <div className="text-lg font-semibold leading-tight">
            {hm(last.arriving_at)}
            {plus > 0 && <sup className="ml-0.5 text-[0.65rem] font-medium text-accent">+{plus}</sup>}
          </div>
          <div className="text-xs text-muted">{slice.destination}</div>
        </div>
      </div>
    </div>
  );
}

export function OfferCard({ offer, adults = 1, actions, why }: { offer: Offer; adults?: number; actions?: React.ReactNode; why?: string }) {
  const [open, setOpen] = useState(false);
  const detailsId = useId();
  return (
    <article className="reveal overflow-hidden rounded-2xl border border-line bg-card transition-[border-color,box-shadow] duration-300 hover:border-faint hover:shadow-[0_1.25rem_3rem_-1.5rem_rgb(252_95_43/0.35)]">
      <div className="grid gap-4 p-4 sm:grid-cols-[minmax(0,1fr)_12rem] sm:p-5">
        <div className="min-w-0 space-y-4">
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-sm font-medium">{offer.owner}</span>
            {offer.tags.map((t) => (
              <span key={t} className={`rounded-full px-2 py-0.5 text-xs font-medium ${TAG[t]?.cls ?? "bg-paper text-muted"}`}>
                {TAG[t]?.label ?? t}
              </span>
            ))}
          </div>
          {offer.slices.map((s, i) => <SliceRow key={i} slice={s} owner={offer.owner} />)}
          {why && (
            <p className="flex gap-2 rounded-xl bg-accent-soft/70 px-3 py-2 text-sm text-cream">
              <span aria-hidden className="mt-0.5 shrink-0 text-amber"><SparkIcon /></span>
              <span><span className="sr-only">Why this one: </span>{why}</span>
            </p>
          )}
        </div>
        <div className="flex flex-row items-center justify-between gap-3 border-t border-dashed border-line pt-4 sm:flex-col sm:items-end sm:justify-center sm:border-l sm:border-t-0 sm:pl-5 sm:pt-0">
          <div className="sm:text-right">
            <div className="num text-2xl font-semibold tracking-tight">{money(offer.total_amount, offer.currency)}</div>
            <div className="text-xs text-muted">
              {adults > 1 ? `${money(offer.total_amount / adults, offer.currency)} per traveller` : "total, 1 traveller"}
            </div>
          </div>
          <div className="flex flex-col items-end gap-1.5 sm:items-stretch sm:self-stretch">
            {actions}
            <button type="button" onClick={() => setOpen((v) => !v)} aria-expanded={open} aria-controls={detailsId}
              className="text-sm text-muted underline-offset-4 hover:text-ink hover:underline">
              {open ? "Hide details" : "Flight details"}
            </button>
          </div>
        </div>
      </div>
      {open && (
        <div id={detailsId} className="space-y-3 border-t border-line bg-paper/50 px-5 py-4 text-sm">
          {offer.slices.map((s, i) => (
            <div key={i}>
              <p className="mb-1.5 text-xs font-medium uppercase tracking-wide text-muted">
                {offer.slices.length > 1 ? (i === 0 ? "Outbound" : "Return") : "Flight"} · {s.origin} → {s.destination}
              </p>
              <ol className="space-y-1">
                {s.segments.map((g, j) => (
                  <li key={j} className="num grid grid-cols-[5.5rem_1fr] gap-3">
                    <span className="font-mono text-xs leading-5 text-muted">{g.flight_number.startsWith(g.carrier) ? g.flight_number : `${g.carrier} ${g.flight_number}`}</span>
                    <span>
                      {g.origin} {hm(g.departing_at)} → {g.destination} {hm(g.arriving_at)}
                      <span className="text-muted"> · {g.departing_at.slice(0, 10)}</span>
                    </span>
                  </li>
                ))}
              </ol>
            </div>
          ))}
          <p className="text-xs text-muted">Offer from {offer.provider}. Prices are demo data in test mode.</p>
        </div>
      )}
    </article>
  );
}
