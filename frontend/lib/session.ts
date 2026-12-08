"use client";

import { useMemo, useSyncExternalStore } from "react";
import type { Session } from "./api";

// The signed-in session lives in localStorage so it survives reloads and is shared across tabs.
const KEY = "flight-agent.session";
const listeners = new Set<() => void>();
const emit = () => listeners.forEach((l) => l());

const raw = () => (typeof window === "undefined" ? null : window.localStorage.getItem(KEY));

export const session = {
  get(): Session | null {
    const r = raw();
    if (!r) return null;
    try { return JSON.parse(r) as Session; } catch { return null; }
  },
  set(s: Session) { window.localStorage.setItem(KEY, JSON.stringify(s)); emit(); },
  clear() { if (raw() !== null) { window.localStorage.removeItem(KEY); emit(); } },
  subscribe(l: () => void) {
    listeners.add(l);
    const onStorage = (e: StorageEvent) => { if (e.key === KEY) l(); };
    window.addEventListener("storage", onStorage);
    return () => { listeners.delete(l); window.removeEventListener("storage", onStorage); };
  },
};

const noop = () => () => {};

/** The current session (null when signed out) and whether the browser state has been read yet. */
export function useSession() {
  const r = useSyncExternalStore(session.subscribe, raw, () => null);
  const ready = useSyncExternalStore(noop, () => true, () => false);
  const value = useMemo<Session | null>(() => {
    if (!r) return null;
    try { return JSON.parse(r) as Session; } catch { return null; }
  }, [r]);
  return { session: value, ready };
}
