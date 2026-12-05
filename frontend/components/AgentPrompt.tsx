"use client";

import { forwardRef, useEffect, useRef, useState, useSyncExternalStore } from "react";
import { MicIcon, SendIcon, SparkIcon, StopIcon } from "./icons";

type SpeechResult = { isFinal: boolean; 0: { transcript: string } };
type Recognition = {
  lang: string; interimResults: boolean; continuous: boolean;
  start(): void; stop(): void;
  onresult: ((e: { results: ArrayLike<SpeechResult> }) => void) | null;
  onend: (() => void) | null;
  onerror: ((e: { error: string }) => void) | null;
};
type RecognitionCtor = new () => Recognition;
const speechCtor = (): RecognitionCtor | undefined => {
  const w = window as unknown as { SpeechRecognition?: RecognitionCtor; webkitSpeechRecognition?: RecognitionCtor };
  return w.SpeechRecognition ?? w.webkitSpeechRecognition;
};
const noop = () => () => {};

export const AgentPrompt = forwardRef<HTMLTextAreaElement, {
  value: string; onChange: (v: string) => void; onSubmit: (v: string) => void;
  busy: boolean; placeholders: string[]; onVoiceError: (msg: string) => void; size: "hero" | "compact";
}>(function AgentPrompt({ value, onChange, onSubmit, busy, placeholders, onVoiceError, size }, ref) {
  const canSpeak = useSyncExternalStore(noop, () => !!speechCtor(), () => false);
  const [listening, setListening] = useState(false);
  const [hint, setHint] = useState(0);
  const rec = useRef<Recognition | null>(null);

  // Cycle through example requests in the placeholder while the prompt is empty.
  useEffect(() => {
    if (placeholders.length < 2) return;
    const t = setInterval(() => setHint((h) => (h + 1) % placeholders.length), 3800);
    return () => clearInterval(t);
  }, [placeholders.length]);

  useEffect(() => () => rec.current?.stop(), []);

  function toggleVoice() {
    if (listening) { rec.current?.stop(); return; }
    const Ctor = speechCtor();
    if (!Ctor) return;
    const r = new Ctor();
    r.lang = navigator.language || "en-US";
    r.interimResults = true;
    r.continuous = false;
    let finalText = "";
    r.onresult = (e) => {
      let text = "";
      for (let i = 0; i < e.results.length; i++) {
        text += e.results[i][0].transcript;
        if (e.results[i].isFinal) finalText = text;
      }
      onChange(text);
    };
    r.onerror = (e) => {
      if (e.error === "not-allowed" || e.error === "service-not-allowed") onVoiceError("Microphone access was blocked. Allow it in the browser to speak your trip.");
      else if (e.error !== "no-speech" && e.error !== "aborted") onVoiceError(`Voice input stopped: ${e.error}.`);
    };
    r.onend = () => {
      setListening(false);
      rec.current = null;
      if (finalText.trim()) onSubmit(finalText.trim());
    };
    rec.current = r;
    setListening(true);
    r.start();
  }

  const hero = size === "hero";
  return (
    <div className="prompt-ring" data-thinking={busy || listening}>
      <form onSubmit={(e) => { e.preventDefault(); onSubmit(value); }}
        className={`flex items-end gap-2 rounded-[1.2rem] bg-card ${hero ? "p-2.5 pl-4" : "p-1.5 pl-3.5"}`}>
        <span aria-hidden className={`shrink-0 text-amber ${hero ? "pb-3" : "pb-2.5"}`}><SparkIcon /></span>
        <label htmlFor="agent-prompt" className="sr-only">Describe your trip</label>
        <textarea id="agent-prompt" ref={ref} rows={1} value={value} maxLength={2000} disabled={busy}
          placeholder={listening ? "Listening…" : placeholders[hint] ?? ""}
          onChange={(e) => onChange(e.target.value)}
          onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); onSubmit(value); } }}
          className={`max-h-40 min-w-0 flex-1 resize-none bg-transparent outline-none [field-sizing:content] disabled:opacity-60 ${hero ? "py-2.5 text-lg sm:text-xl" : "py-2 text-base"}`} />
        {canSpeak && (
          <button type="button" onClick={toggleVoice} disabled={busy} aria-pressed={listening}
            aria-label={listening ? "Stop listening" : "Speak your trip"}
            className={`grid shrink-0 place-items-center rounded-xl transition-colors disabled:opacity-40 ${hero ? "h-12 w-12" : "h-10 w-10"} ${listening ? "listening bg-ember text-on-amber" : "text-muted hover:bg-raised hover:text-ink"}`}>
            {listening ? <StopIcon /> : <MicIcon />}
          </button>
        )}
        <button type="submit" disabled={busy || !value.trim()} aria-label="Ask the agent"
          className={`btn-primary grid shrink-0 place-items-center rounded-xl transition-[filter,opacity] disabled:[background:var(--color-raised)] disabled:text-faint ${hero ? "h-12 w-12" : "h-10 w-10"}`}>
          <SendIcon />
        </button>
      </form>
    </div>
  );
});
