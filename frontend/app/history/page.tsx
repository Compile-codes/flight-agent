"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { SignInGate } from "@/components/Account";
import { RunList } from "@/components/RunList";
import { api, type Run } from "@/lib/api";

export default function HistoryPage() {
  return (
    <div className="mx-auto max-w-4xl space-y-5 px-5 py-10">
      <div>
        <h1 className="text-3xl font-semibold tracking-tight">Agent history</h1>
        <p className="mt-1 text-sm text-muted">Every request you&apos;ve sent the agent while signed in, with what it understood and the steps it took.</p>
      </div>
      <SignInGate what="your agent history"><Runs /></SignInGate>
    </div>
  );
}

function Runs() {
  const [runs, setRuns] = useState<Run[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => { api.runs().then(setRuns).catch((e: Error) => setError(e.message)); }, []);

  if (error) return <p className="text-sm text-warn">Could not load your history: {error}</p>;
  if (!runs) return <div className="skeleton h-40 rounded-2xl" aria-hidden />;
  if (runs.length === 0) {
    return (
      <p className="text-sm text-muted">
        Nothing yet. <Link href="/" className="text-ink underline underline-offset-4">Ask the agent for a flight</Link> and it will show up here.
      </p>
    );
  }
  return <RunList runs={runs} />;
}
