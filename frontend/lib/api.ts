import { session } from "./session";

export const API = process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:8000";

export type TripQuery = {
  origin: string | null;
  destination: string | null;
  departure_date: string | null;
  return_date: string | null;
  adults: number;
  cabin_class: "economy" | "premium_economy" | "business" | "first";
  max_stops: number | null;
  max_price: number | null;
  currency: string;
};
export type Segment = {
  origin: string; destination: string; departing_at: string; arriving_at: string;
  carrier: string; flight_number: string;
};
export type Slice = { origin: string; destination: string; duration_minutes: number; segments: Segment[] };
export type Offer = {
  id: string; provider: string; total_amount: number; currency: string; owner: string;
  slices: Slice[]; expires_at: string | null; score: number | null; tags: string[];
};
export type ChatResponse = {
  thread_id: string;
  status: "needs_clarification" | "offers" | "no_offers" | "error";
  reply: string; query: TripQuery | null; offers: Offer[]; trace: string[];
};
export type Trip = { id: number; name: string; query: TripQuery; offer: Offer | null; created_at: string };
export type Tracker = {
  id: number; query: TripQuery; target_price: number | null; interval_minutes: number; active: boolean;
  last_checked_at: string | null; last_price: number | null; lowest_price: number | null;
  currency: string; trip_id: number | null; created_at: string;
};
export type Snapshot = { checked_at: string; min_price: number | null; currency: string; offer_count: number; alert: boolean };

export type User = { id: number; email: string; is_admin: boolean; is_active: boolean; created_at: string };
export type Session = { token: string; user: User };
export type Run = {
  id: number; thread_id: string; message: string; status: ChatResponse["status"]; reply: string;
  query: TripQuery | null; offer_count: number; trace: string[]; duration_ms: number; created_at: string;
  user_email: string | null;
};
export type Stats = {
  users: number; admins: number; trips: number; trackers: number; active_trackers: number;
  runs: number; runs_last_24h: number; runs_with_offers: number;
};

async function req<T>(path: string, init?: RequestInit): Promise<T> {
  const token = session.get()?.token;
  const res = await fetch(`${API}${path}`, {
    ...init,
    headers: { "Content-Type": "application/json", ...(token ? { Authorization: `Bearer ${token}` } : {}), ...init?.headers },
  });
  // A rejected token means the session ended (expired, or deactivated by an admin): sign out locally.
  if (res.status === 401 && token) session.clear();
  if (!res.ok) {
    let detail = res.statusText;
    try { detail = (await res.json()).detail ?? detail; } catch {}
    throw new Error(typeof detail === "string" ? detail : JSON.stringify(detail));
  }
  return res.status === 204 ? (undefined as T) : res.json();
}

export type Place = { iata_code: string; name: string; city: string; type: string };
type ToolResult<T> = { isError: boolean; content: T | string };

export const api = {
  register: (email: string, password: string) =>
    req<{ access_token: string; user: User }>("/api/auth/register", { method: "POST", body: JSON.stringify({ email, password }) }),
  login: (email: string, password: string) =>
    req<{ access_token: string; user: User }>("/api/auth/login", { method: "POST", body: JSON.stringify({ email, password }) }),
  me: () => req<User>("/api/auth/me"),
  runs: () => req<Run[]>("/api/runs"),
  adminStats: () => req<Stats>("/api/admin/stats"),
  adminUsers: () => req<User[]>("/api/admin/users"),
  adminRuns: () => req<Run[]>("/api/admin/runs"),
  adminUpdateUser: (id: number, patch: { is_admin?: boolean; is_active?: boolean }) =>
    req<User>(`/api/admin/users/${id}`, { method: "PATCH", body: JSON.stringify(patch) }),
  chat: (message: string, thread_id?: string) =>
    req<ChatResponse>("/api/chat", { method: "POST", body: JSON.stringify({ message, thread_id }) }),
  search: (query: TripQuery) =>
    req<Offer[]>("/api/search", { method: "POST", body: JSON.stringify(query) }),
  places: async (text: string) => {
    const r = await req<ToolResult<Place[]>>("/api/tools/resolve_airport", { method: "POST", body: JSON.stringify({ text }) });
    return r.isError || typeof r.content === "string" ? [] : r.content;
  },
  trips: () => req<Trip[]>("/api/trips"),
  saveTrip: (name: string, query: TripQuery, offer?: Offer) =>
    req<Trip>("/api/trips", { method: "POST", body: JSON.stringify({ name, query, offer }) }),
  deleteTrip: (id: number) => req<void>(`/api/trips/${id}`, { method: "DELETE" }),
  trackers: () => req<Tracker[]>("/api/trackers"),
  track: (query: TripQuery, target_price?: number | null, interval_minutes = 360, trip_id?: number) =>
    req<Tracker>("/api/trackers", {
      method: "POST", body: JSON.stringify({ query, target_price: target_price || null, interval_minutes, trip_id }),
    }),
  updateTracker: (id: number, patch: { active?: boolean; target_price?: number | null; interval_minutes?: number }) =>
    req<Tracker>(`/api/trackers/${id}`, { method: "PATCH", body: JSON.stringify(patch) }),
  deleteTracker: (id: number) => req<void>(`/api/trackers/${id}`, { method: "DELETE" }),
  checkNow: (id: number) => req<Snapshot>(`/api/trackers/${id}/check`, { method: "POST" }),
  history: (id: number) => req<Snapshot[]>(`/api/trackers/${id}/history`),
};

export const money = (n: number | null | undefined, cur: string) =>
  n == null ? "—" : new Intl.NumberFormat("en", { style: "currency", currency: cur, maximumFractionDigits: 0 }).format(n);
export const hm = (iso: string) => iso.slice(11, 16);
export const dur = (m: number) => `${Math.floor(m / 60)}h ${m % 60}m`;
export const stopsOf = (o: Offer) => Math.max(...o.slices.map((s) => s.segments.length - 1));
export const totalMinutes = (o: Offer) => o.slices.reduce((n, s) => n + s.duration_minutes, 0);
/** Calendar days between the local dates of two ISO timestamps, for a "+1" arrival marker. */
export const dayShift = (from: string, to: string) =>
  Math.round((Date.parse(to.slice(0, 10)) - Date.parse(from.slice(0, 10))) / 86_400_000);
export const shortDate = (d: string | null) =>
  d ? new Date(`${d}T00:00:00`).toLocaleDateString("en", { weekday: "short", day: "numeric", month: "short" }) : "";
export const CABINS: Record<TripQuery["cabin_class"], string> = {
  economy: "Economy", premium_economy: "Premium economy", business: "Business", first: "First",
};
export const routeLabel = (q: TripQuery) =>
  `${q.origin} → ${q.destination}${q.return_date ? " ⇄" : ""} · ${q.departure_date}${q.return_date ? ` – ${q.return_date}` : ""}`;
