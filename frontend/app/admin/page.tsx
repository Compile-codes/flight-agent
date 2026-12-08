"use client";

import { useEffect, useState } from "react";
import { SignInGate } from "@/components/Account";
import { RunList, utc } from "@/components/RunList";
import { api, type Run, type Stats, type User } from "@/lib/api";
import { useSession } from "@/lib/session";

export default function AdminPage() {
  return (
    <div className="mx-auto max-w-5xl space-y-6 px-5 py-10">
      <div>
        <h1 className="text-3xl font-semibold tracking-tight">Admin</h1>
        <p className="mt-1 text-sm text-muted">Usage across all accounts, who can sign in, and what the agent has been asked.</p>
      </div>
      <SignInGate what="the admin console" admin><Console /></SignInGate>
    </div>
  );
}

function Stat({ label, value, note }: { label: string; value: number | string; note?: string }) {
  return (
    <div className="rounded-2xl border border-line bg-card px-4 py-3.5">
      <div className="text-xs text-muted">{label}</div>
      <div className="num mt-1 text-2xl font-semibold tracking-tight">{value}</div>
      {note && <div className="mt-0.5 text-xs text-faint">{note}</div>}
    </div>
  );
}

function Toggle({ on, label, onChange, disabled }: { on: boolean; label: string; onChange: () => void; disabled?: boolean }) {
  return (
    <button type="button" role="switch" aria-checked={on} aria-label={label} onClick={onChange} disabled={disabled}
      className={`relative h-6 w-10 rounded-full transition-colors disabled:cursor-not-allowed disabled:opacity-40 ${on ? "bg-amber" : "bg-raised ring-1 ring-line"}`}>
      <span className={`absolute top-1 h-4 w-4 rounded-full transition-[left] ${on ? "left-5 bg-on-amber" : "left-1 bg-muted"}`} />
    </button>
  );
}

function Console() {
  const me = useSession().session?.user.id;
  const [stats, setStats] = useState<Stats | null>(null);
  const [users, setUsers] = useState<User[] | null>(null);
  const [runs, setRuns] = useState<Run[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = () =>
    Promise.all([api.adminStats(), api.adminUsers(), api.adminRuns()])
      .then(([s, u, r]) => { setStats(s); setUsers(u); setRuns(r); })
      .catch((e: Error) => setError(e.message));
  useEffect(() => { load(); }, []);

  async function change(u: User, patch: { is_admin?: boolean; is_active?: boolean }) {
    setError(null);
    try {
      const updated = await api.adminUpdateUser(u.id, patch);
      setUsers((us) => us?.map((x) => (x.id === u.id ? updated : x)) ?? null);
      api.adminStats().then(setStats).catch(() => {});
    } catch (e) { setError((e as Error).message); }
  }

  const rate = stats && stats.runs ? `${Math.round((stats.runs_with_offers / stats.runs) * 100)}% found flights` : undefined;
  return (
    <div className="space-y-8">
      {error && <p role="alert" className="rounded-xl bg-warn/10 px-4 py-2.5 text-sm text-warn ring-1 ring-warn/30">{error}</p>}

      <section aria-label="Usage" className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        {stats ? (
          <>
            <Stat label="Accounts" value={stats.users} note={`${stats.admins} admin${stats.admins === 1 ? "" : "s"}`} />
            <Stat label="Saved trips" value={stats.trips} />
            <Stat label="Price alerts" value={stats.trackers} note={`${stats.active_trackers} active`} />
            <Stat label="Agent runs" value={stats.runs} note={`${stats.runs_last_24h} today · ${rate ?? "none yet"}`} />
          </>
        ) : [0, 1, 2, 3].map((i) => <div key={i} className="skeleton h-[5.5rem] rounded-2xl" aria-hidden />)}
      </section>

      <section className="space-y-3">
        <h2 className="text-lg font-semibold tracking-tight">Accounts</h2>
        <div className="overflow-x-auto rounded-2xl border border-line bg-card">
          <table className="w-full min-w-[32rem] text-sm">
            <thead>
              <tr className="border-b border-line text-left text-xs text-muted">
                <th className="px-4 py-2.5 font-medium">Email</th>
                <th className="px-4 py-2.5 font-medium">Joined</th>
                <th className="px-4 py-2.5 font-medium">Admin</th>
                <th className="px-4 py-2.5 font-medium">Can sign in</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              {users?.map((u) => (
                <tr key={u.id} className={u.is_active ? "" : "text-faint"}>
                  <td className="px-4 py-2.5">{u.email}{u.id === me && <span className="ml-2 text-xs text-faint">you</span>}</td>
                  <td className="num px-4 py-2.5 text-muted">{utc(u.created_at).toLocaleDateString("en", { day: "numeric", month: "short", year: "numeric" })}</td>
                  <td className="px-4 py-2.5"><Toggle on={u.is_admin} label={`Admin: ${u.email}`} disabled={u.id === me} onChange={() => change(u, { is_admin: !u.is_admin })} /></td>
                  <td className="px-4 py-2.5"><Toggle on={u.is_active} label={`Can sign in: ${u.email}`} disabled={u.id === me} onChange={() => change(u, { is_active: !u.is_active })} /></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p className="text-xs text-faint">You can&apos;t remove your own admin access or deactivate yourself. Turning off sign-in ends that person&apos;s session immediately.</p>
      </section>

      <section className="space-y-3">
        <h2 className="text-lg font-semibold tracking-tight">Recent agent runs</h2>
        {runs === null ? <div className="skeleton h-40 rounded-2xl" aria-hidden />
          : runs.length === 0 ? <p className="text-sm text-muted">No runs yet.</p>
          : <RunList runs={runs} showUser />}
      </section>
    </div>
  );
}
