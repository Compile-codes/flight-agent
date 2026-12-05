"use client";

import { useId, useRef, useState } from "react";
import { api, type Place } from "@/lib/api";

export type PlaceValue = { code: string; label: string } | null;

/** An airport field with suggestions from the resolve_airport tool. */
export function PlaceInput({ label, value, onChange, placeholder, icon, autoFocus }: {
  label: string; value: PlaceValue; onChange: (v: PlaceValue) => void; placeholder: string; icon: React.ReactNode; autoFocus?: boolean;
}) {
  const id = useId();
  const [text, setText] = useState(value?.label ?? "");
  const [options, setOptions] = useState<Place[]>([]);
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const [emitted, setEmitted] = useState<PlaceValue>(value);
  const emit = (v: PlaceValue) => { setEmitted(v); onChange(v); };

  // Show the chosen place when the value changes from outside (swap, agent parse).
  const [shown, setShown] = useState<PlaceValue>(value);
  if (value !== shown) {
    setShown(value);
    if (value !== emitted) setText(value?.label ?? "");
  }

  const lookup = (raw: string) => {
    clearTimeout(timer.current);
    const q = raw.trim();
    if (q.length < 2) { setOptions([]); return; }
    timer.current = setTimeout(() => {
      api.places(q).then((p) => { if (inputRef.current && document.activeElement === inputRef.current && inputRef.current.value.trim() === q) { setOptions(p); setActive(0); setOpen(true); } }).catch(() => {});
    }, 180);
  };
  const inputRef = useRef<HTMLInputElement>(null);

  const pick = (p: Place) => {
    const v = { code: p.iata_code, label: `${p.city} (${p.iata_code})` };
    emit(v);
    setText(v.label);
    setOpen(false);
  };

  return (
    <div className="relative min-w-0">
      <label htmlFor={id} className="block px-3 pt-2 text-[0.7rem] font-medium uppercase tracking-wide text-muted">{label}</label>
      <div className="flex items-center gap-2 px-3 pb-2">
        <span aria-hidden className="text-faint">{icon}</span>
        <input id={id} ref={inputRef} role="combobox" aria-expanded={open && options.length > 0} aria-controls={`${id}-list`}
          aria-autocomplete="list" aria-activedescendant={open && options[active] ? `${id}-${active}` : undefined}
          autoComplete="off" autoFocus={autoFocus} value={text} placeholder={placeholder}
          className="w-full min-w-0 bg-transparent text-base font-medium outline-none placeholder:font-normal placeholder:text-faint"
          onChange={(e) => {
            setText(e.target.value);
            lookup(e.target.value);
            const raw = e.target.value.trim().toUpperCase();
            emit(/^[A-Z]{3}$/.test(raw) ? { code: raw, label: raw } : null);
          }}
          onFocus={() => options.length && setOpen(true)}
          onBlur={() => setTimeout(() => setOpen(false), 120)}
          onKeyDown={(e) => {
            if (!open || !options.length) return;
            if (e.key === "ArrowDown") { e.preventDefault(); setActive((a) => (a + 1) % options.length); }
            else if (e.key === "ArrowUp") { e.preventDefault(); setActive((a) => (a - 1 + options.length) % options.length); }
            else if (e.key === "Enter") { e.preventDefault(); pick(options[active]); }
            else if (e.key === "Escape") setOpen(false);
          }} />
      </div>
      {open && options.length > 0 && (
        <ul id={`${id}-list`} role="listbox" aria-label={`${label} suggestions`}
          className="absolute left-0 right-0 top-full z-30 mt-2 max-h-72 overflow-auto rounded-xl border border-line bg-raised p-1 text-ink shadow-2xl shadow-black/60">
          {options.map((p, i) => (
            <li key={p.iata_code} id={`${id}-${i}`} role="option" aria-selected={i === active}
              onMouseDown={(e) => { e.preventDefault(); pick(p); }} onMouseEnter={() => setActive(i)}
              className={`flex cursor-pointer items-center justify-between gap-3 rounded-lg px-3 py-2 ${i === active ? "bg-accent-soft" : ""}`}>
              <span className="min-w-0">
                <span className="block truncate font-medium">{p.city}</span>
                <span className="block truncate text-xs text-muted">{p.name}</span>
              </span>
              <span className="font-mono text-sm text-muted">{p.iata_code}</span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
