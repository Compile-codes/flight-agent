"use client";

import { useEffect, useState } from "react";
import { SparkIcon } from "./icons";

export type Turn = {
  id: number; asked: string; source: "agent" | "manual";
  state: "pending" | "done" | "error";
  reply?: string; trace?: string[]; status?: string;
};

// What the agent is generally doing while the request is in flight. Replaced by the real trace on reply.
const PHASES = ["Reading your request", "Checking the details", "Finding airports", "Searching flights", "Ranking offers"];

/** Turns a trace line from the agent into plain words, keeping the raw call beside it. */
export function describe(line: string): string {
  const tool = line.match(/^tool (\w+)(?:\((.*)\))?/);
  if (tool) {
    const arg = tool[2]?.replace(/^'|'$/g, "");
    if (tool[1] === "resolve_airport") return arg ? `Found the airport for ${arg}` : "Found the airports";
    if (tool[1] === "search_flights") return "Searched for flights";
    return `Called ${tool[1]}`;
  }
  if (line.startsWith("parse")) return `Understood the request${line.includes("rules") ? " with the rule parser" : line.includes("via") ? ` with ${line.split("via ")[1]}` : ""}`;
  if (line.startsWith("validate")) return "Checked the details";
  if (line.startsWith("respond")) return "Ranked the offers and replied";
  if (line.startsWith("clarify") || line.startsWith("ask")) return "Asked you a question";
  return line;
}

function Pending() {
  const [step, setStep] = useState(0);
  useEffect(() => {
    const t = setInterval(() => setStep((s) => Math.min(s + 1, PHASES.length - 1)), 650);
    return () => clearInterval(t);
  }, []);
  return (
    <ol className="space-y-1.5" aria-label="The agent is working">
      {PHASES.slice(0, step + 1).map((p, i) => (
        <li key={p} className="reveal flex items-center gap-2.5 text-sm">
          <span aria-hidden className={`h-1.5 w-1.5 rounded-full ${i === step ? "pulse-dot bg-amber" : "bg-faint"}`} />
          <span className={i === step ? "text-ink" : "text-muted"}>{p}{i === step ? "…" : ""}</span>
        </li>
      ))}
    </ol>
  );
}

export function ThinkingStream({ turns }: { turns: Turn[] }) {
  if (!turns.length) return null;
  return (
    <ol className="space-y-6" aria-label="Conversation with the agent">
      {turns.map((t) => (
        <li key={t.id} className="grid grid-cols-[1.75rem_minmax(0,1fr)] gap-x-3 gap-y-3">
          <span aria-hidden className="mt-0.5 grid h-7 w-7 place-items-center rounded-full bg-raised text-xs font-semibold text-muted ring-1 ring-line">You</span>
          <p className="self-center text-ink">
            {t.source === "manual" ? <span className="text-muted">Edited the search: </span> : null}
            {t.source === "manual" ? t.asked : `“${t.asked}”`}
          </p>
          <span aria-hidden className={`mt-0.5 grid h-7 w-7 place-items-center rounded-full bg-gradient-to-br from-cream via-amber to-ember text-on-amber ${t.state === "pending" ? "pulse-dot" : ""}`}>
            <SparkIcon />
          </span>
          <div className="min-w-0 space-y-3" aria-live="polite">
            {t.state === "pending" && <Pending />}
            {t.state !== "pending" && t.trace && t.trace.length > 0 && (
              <ol className="space-y-1.5">
                {t.trace.map((line, i) => (
                  <li key={i} className="reveal flex flex-wrap items-baseline gap-x-2.5 gap-y-0.5 text-sm" style={{ animationDelay: `${i * 90}ms` }}>
                    <span aria-hidden className="h-1.5 w-1.5 translate-y-[-1px] rounded-full bg-good" />
                    <span className="text-muted">{describe(line)}</span>
                    <code className="font-mono text-xs text-faint">{line}</code>
                  </li>
                ))}
              </ol>
            )}
            {t.reply && (
              <p className={`reveal text-lg leading-snug ${t.status === "needs_clarification" ? "font-medium text-cream" : t.state === "error" ? "text-warn" : "text-ink"}`}
                style={{ animationDelay: `${(t.trace?.length ?? 0) * 90 + 120}ms` }}>
                {t.reply}
              </p>
            )}
          </div>
        </li>
      ))}
    </ol>
  );
}
