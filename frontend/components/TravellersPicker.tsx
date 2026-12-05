"use client";

import { useId } from "react";
import { CABINS, type TripQuery } from "@/lib/api";

type Cabin = TripQuery["cabin_class"];

/** Adults stepper and cabin choice, shown inside an intent chip's popover. */
export function TravellersPanel({ adults, cabin, onChange, onDone }: {
  adults: number; cabin: Cabin; onChange: (adults: number, cabin: Cabin) => void; onDone: () => void;
}) {
  const id = useId();
  const step = "grid h-8 w-8 place-items-center rounded-full border border-line text-lg leading-none transition-colors disabled:opacity-30 hover:border-amber";
  return (
    <div className="w-72 space-y-4">
      <div className="flex items-center justify-between">
        <div><div className="font-medium">Adults</div><div className="text-xs text-muted">Age 18 and over</div></div>
        <div className="flex items-center gap-3">
          <button type="button" className={step} aria-label="One fewer adult" disabled={adults <= 1} onClick={() => onChange(adults - 1, cabin)}>−</button>
          <span className="num w-4 text-center font-medium" aria-live="polite">{adults}</span>
          <button type="button" className={step} aria-label="One more adult" disabled={adults >= 9} onClick={() => onChange(adults + 1, cabin)}>+</button>
        </div>
      </div>
      <fieldset>
        <legend className="mb-2 font-medium">Cabin class</legend>
        <div className="grid grid-cols-2 gap-2">
          {(Object.keys(CABINS) as Cabin[]).map((c) => (
            <label key={c} className={`cursor-pointer rounded-lg border px-3 py-2 text-sm transition-colors has-focus-visible:outline-2 has-focus-visible:outline-amber ${c === cabin ? "border-amber bg-accent-soft font-medium text-cream" : "border-line hover:border-faint"}`}>
              <input type="radio" name={`${id}-cabin`} value={c} checked={c === cabin} onChange={() => onChange(adults, c)} className="sr-only" />
              {CABINS[c]}
            </label>
          ))}
        </div>
      </fieldset>
      <button type="button" onClick={onDone} className="btn-primary w-full rounded-lg py-2 text-sm font-semibold">Done</button>
    </div>
  );
}
