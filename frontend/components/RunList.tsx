"use client";

import { describe } from "./ThinkingStream";
import { routeLabel, type Run } from "@/lib/api";

const STATUS: Record<Run["status"], { label: string; cls: string }> = {
  offers: { label: "Found flights", cls: "bg-good-soft text-good" },
  no_offers: { label: "No flights", cls: "bg-raised text-muted" },
  needs_clarification: { label: "Asked a question", cls: "bg-accent-soft text-amber" },
  error: { label: "Failed", cls: "bg-warn/10 text-warn" },
};

/** API timestamps are UTC, sometimes without a zone suffix. */
export const utc = (iso: string) => new Date(/Z|[+-]\d\d:\d\d$/.test(iso) ? iso : `${iso}Z`);
const when = (iso: string) =>
  utc(iso).toLocaleString("en", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });

/** Agent runs, newest first. Each opens to show the agent's reply and the steps it took. */
export function RunList({ runs, showUser = false }: { runs: Run[]; showUser?: boolean }) {
  return (
    <ol className="divide-y divide-line overflow-hidden rounded-2xl border border-line bg-card">
      {runs.map((r) => {
        const st = STATUS[r.status] ?? STATUS.error;
        return (
          <li key={r.id}>
            <details className="group">
              <summary className="flex cursor-pointer list-none flex-wrap items-center gap-x-3 gap-y-1.5 px-4 py-3.5 transition-colors hover:bg-raised/60 sm:px-5 [&::-webkit-details-marker]:hidden">
                <span aria-hidden className="text-faint transition-transform group-open:rotate-90">›</span>
                <span className="min-w-0 flex-1 basis-60 truncate text-ink">“{r.message}”</span>
                <span className={`rounded-full px-2 py-0.5 text-xs font-medium ${st.cls}`}>{st.label}{r.status === "offers" ? ` · ${r.offer_count}` : ""}</span>
                <span className="num w-full text-xs text-faint sm:w-auto">
                  {showUser && <>{r.user_email ?? "signed out"} · </>}{when(r.created_at)} · {(r.duration_ms / 1000).toFixed(1)}s
                </span>
              </summary>
              <div className="space-y-3 border-t border-line/60 bg-paper/40 px-4 py-4 text-sm sm:px-5 sm:pl-10">
                {r.query?.origin && r.query.destination && r.query.departure_date && <p className="num text-muted">{routeLabel(r.query)}</p>}
                <p className="text-ink/90">{r.reply}</p>
                {r.trace.length > 0 && (
                  <ol className="space-y-1.5" aria-label="Agent steps">
                    {r.trace.map((line, i) => (
                      <li key={i} className="flex flex-wrap items-baseline gap-x-2.5">
                        <span aria-hidden className="h-1.5 w-1.5 translate-y-[-1px] rounded-full bg-amber/80" />
                        <span className="text-muted">{describe(line)}</span>
                        <code className="font-mono text-xs text-faint">{line}</code>
                      </li>
                    ))}
                  </ol>
                )}
                <p className="font-mono text-xs text-faint">thread {r.thread_id}</p>
              </div>
            </details>
          </li>
        );
      })}
    </ol>
  );
}
