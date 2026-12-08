"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { api } from "@/lib/api";
import { session } from "@/lib/session";

type Mode = "signin" | "register";

/** Only follow same-site paths after signing in. */
const safeNext = () => {
  const n = new URLSearchParams(window.location.search).get("next") ?? "/";
  return n.startsWith("/") && !n.startsWith("//") && n !== "/login" ? n : "/";
};

export default function LoginPage() {
  const router = useRouter();
  const [mode, setMode] = useState<Mode>("signin");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true); setError(null);
    try {
      const r = mode === "signin" ? await api.login(email, password) : await api.register(email, password);
      session.set({ token: r.access_token, user: r.user });
      router.push(safeNext());
    } catch (err) {
      const msg = (err as Error).message;
      setError(msg.includes("pattern") ? "Enter a valid email address." : msg.includes("at least 8") ? "Use a password of at least 8 characters." : msg);
      setBusy(false);
    }
  }

  const tab = (m: Mode, label: string) => (
    <button type="button" role="tab" aria-selected={mode === m} onClick={() => { setMode(m); setError(null); }}
      className={`flex-1 rounded-full py-1.5 text-sm font-medium transition-colors ${mode === m ? "bg-raised text-ink ring-1 ring-line" : "text-muted hover:text-ink"}`}>
      {label}
    </button>
  );

  return (
    <div className="relative overflow-hidden">
      <div aria-hidden className="aurora" />
      <div className="relative mx-auto max-w-sm px-5 py-16 sm:py-24">
        <h1 className="text-4xl font-semibold tracking-[-0.03em]">{mode === "signin" ? "Welcome back" : "Create your account"}</h1>
        <p className="mt-2 text-muted">
          {mode === "signin" ? "Sign in to see your saved trips, price alerts and agent history." : "An account keeps your trips, price alerts and agent history private to you."}
        </p>

        <div role="tablist" aria-label="Account" className="mt-8 flex gap-1 rounded-full bg-card p-1 ring-1 ring-line">
          {tab("signin", "Sign in")}
          {tab("register", "Create account")}
        </div>

        <form onSubmit={submit} className="mt-5 space-y-4">
          <label className="block">
            <span className="text-sm text-muted">Email</span>
            <input type="email" required autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)}
              className="mt-1.5 w-full rounded-xl border border-line bg-card px-3.5 py-2.5 outline-none transition-colors focus:border-amber" />
          </label>
          <label className="block">
            <span className="text-sm text-muted">Password</span>
            <input type="password" required minLength={8} maxLength={200} value={password} onChange={(e) => setPassword(e.target.value)}
              autoComplete={mode === "signin" ? "current-password" : "new-password"}
              className="mt-1.5 w-full rounded-xl border border-line bg-card px-3.5 py-2.5 outline-none transition-colors focus:border-amber" />
            {mode === "register" && <span className="mt-1.5 block text-xs text-faint">At least 8 characters.</span>}
          </label>
          {error && <p role="alert" className="reveal rounded-xl bg-warn/10 px-4 py-2.5 text-sm text-warn ring-1 ring-warn/30">{error}</p>}
          <button disabled={busy} className="btn-primary w-full rounded-xl py-2.5 font-semibold disabled:opacity-60">
            {busy ? "One moment…" : mode === "signin" ? "Sign in" : "Create account"}
          </button>
        </form>
      </div>
    </div>
  );
}
