"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect } from "react";
import { api } from "@/lib/api";
import { session, useSession } from "@/lib/session";

/** Header slot: who is signed in, with sign out; or a sign-in link. Re-reads the account once per load
 *  so admin changes and deactivation show up without signing in again. */
export function AccountMenu() {
  const { session: s, ready } = useSession();
  const path = usePathname();
  const router = useRouter();
  const token = s?.token;

  useEffect(() => {
    if (!token) return;
    api.me().then((user) => { const cur = session.get(); if (cur?.token === token) session.set({ token, user }); }).catch(() => {});
  }, [token]);

  if (!ready) return <span className="ml-auto h-8 w-16" aria-hidden />;
  if (!s) {
    return (
      <Link href={`/login?next=${encodeURIComponent(path)}`}
        className="ml-auto shrink-0 whitespace-nowrap rounded-full px-3 py-1.5 text-sm font-medium text-ink ring-1 ring-line transition-colors hover:bg-raised lg:ml-0">
        Sign in
      </Link>
    );
  }
  return (
    <div className="ml-auto flex shrink-0 items-center gap-2 lg:ml-0">
      <span title={s.user.email} className="hidden max-w-[14rem] truncate text-sm text-muted md:block">
        {s.user.email}{s.user.is_admin && <span className="ml-1.5 rounded-full bg-accent-soft px-1.5 py-0.5 text-[0.6875rem] font-medium text-amber">admin</span>}
      </span>
      <button type="button" onClick={() => { session.clear(); router.push("/"); }}
        className="whitespace-nowrap rounded-full px-3 py-1.5 text-sm text-muted ring-1 ring-line transition-colors hover:bg-raised hover:text-ink">
        Sign out
      </button>
    </div>
  );
}

/** Renders its children only for a signed-in user (or an admin, with `admin`); otherwise explains why not. */
export function SignInGate({ children, what, admin = false }: { children: React.ReactNode; what: string; admin?: boolean }) {
  const { session: s, ready } = useSession();
  const path = usePathname();
  if (!ready) return <div className="skeleton h-32 rounded-2xl" aria-hidden />;
  if (!s) {
    return (
      <div className="rounded-2xl border border-line bg-card p-6">
        <p className="text-ink">Sign in to see {what}.</p>
        <p className="mt-1 text-sm text-muted">Each account keeps its own trips, alerts and agent history. Nobody else can see them.</p>
        <Link href={`/login?next=${encodeURIComponent(path)}`} className="btn-primary mt-4 inline-block rounded-full px-4 py-2 text-sm font-semibold">
          Sign in or create an account
        </Link>
      </div>
    );
  }
  if (admin && !s.user.is_admin) {
    return (
      <div className="rounded-2xl border border-line bg-card p-6">
        <p className="text-ink">This page is for admins.</p>
        <p className="mt-1 text-sm text-muted">You&apos;re signed in as {s.user.email}, which isn&apos;t an admin account.</p>
      </div>
    );
  }
  return <>{children}</>;
}
