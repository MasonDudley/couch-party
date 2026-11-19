"use client";

// Building blocks shared by every game's screens.

import { useEffect, useRef, useState } from "react";
import { Avatar } from "@/components/ui";
import type { HubView } from "@/lib/hub/view";

/**
 * What phones call the shared display: "the TV", or "your room screen" in
 * phones-only rooms. Pure helper backed by `hub.noTv` (no global mutable state).
 */
export function tv(noTv: boolean): string {
  return noTv ? "your room screen" : "the TV";
}

export function Status({
  emoji,
  title,
  body,
  waiting = false,
  children,
}: {
  emoji: string;
  title: string;
  body: string;
  /** Adds animated "…" to the title for waiting states. */
  waiting?: boolean;
  children?: React.ReactNode;
}) {
  return (
    <div className="flex flex-col items-center gap-3 py-6 text-center">
      <div className="anim-pop" aria-hidden>
        <div className="anim-bob text-6xl">{emoji}</div>
      </div>
      <h1 className="font-display text-3xl font-extrabold">
        <span className={waiting ? "waiting-dots" : ""}>{title}</span>
      </h1>
      <p className="text-lg text-muted">{body}</p>
      {children && (
        <div className="mt-2 flex w-full flex-col gap-4">{children}</div>
      )}
    </div>
  );
}

export function Buzz() {
  useEffect(() => {
    navigator.vibrate?.([40, 80, 40, 80, 120]);
  }, []);
  return null;
}

export function Choice<T extends string | number | boolean>({
  value,
  options,
  onChange,
  label,
}: {
  value: T;
  options: { value: T; label: string; disabled?: boolean }[];
  onChange: (v: T) => void;
  label: string;
}) {
  return (
    <fieldset>
      <legend className="mb-2 text-sm font-semibold uppercase tracking-wider text-muted">
        {label}
      </legend>
      <div className="flex flex-wrap gap-2">
        {options.map((o) => (
          <button
            key={String(o.value)}
            type="button"
            className="chip"
            aria-pressed={o.value === value}
            disabled={o.disabled}
            onClick={() => onChange(o.value)}
          >
            {o.label}
          </button>
        ))}
      </div>
    </fieldset>
  );
}

/** Big pick-one buttons (vote for an answer, a player, a statement…). */
export function OptionList<T extends string>({
  options,
  value,
  onPick,
  disabled,
}: {
  options: {
    value: T;
    label: React.ReactNode;
    hint?: string;
    disabled?: boolean;
  }[];
  value: T | null;
  onPick: (v: T) => void;
  disabled?: boolean;
}) {
  return (
    <div className="flex flex-col gap-3" role="radiogroup">
      {options.map((o) => {
        const on = o.value === value;
        return (
          <button
            key={o.value}
            role="radio"
            aria-checked={on}
            disabled={disabled || o.disabled}
            onClick={() => {
              if (navigator.vibrate) navigator.vibrate(20);
              onPick(o.value);
            }}
            className={`flex min-h-16 items-center gap-3 rounded-2xl border-2 px-4 py-3 text-left text-lg font-semibold transition-transform active:scale-[0.98] disabled:opacity-40 ${
              on
                ? "anim-bump border-accent bg-accent/20"
                : "border-line bg-panel"
            }`}
          >
            <span className="min-w-0 flex-1 break-words">
              {o.label}
              {o.hint && (
                <span className="block text-sm font-normal text-muted">
                  {o.hint}
                </span>
              )}
            </span>
            {on && <span className="anim-stamp text-2xl">✓</span>}
          </button>
        );
      })}
    </div>
  );
}

/** A text answer with submit; after submitting it shows "Locked in" with an edit button. */
export function AnswerBox({
  label,
  placeholder,
  maxLength = 60,
  submitted,
  onSubmit,
  multiline = false,
  inputMode,
  draftKey,
  seconds,
  paused,
  autoSubmit = false,
  canAutoSubmit,
  clearOnSubmit = false,
}: {
  label: string;
  placeholder?: string;
  maxLength?: number;
  /** The answer already on file, if any. */
  submitted: string | null;
  onSubmit: (text: string) => Promise<boolean>;
  multiline?: boolean;
  inputMode?: "text" | "numeric" | "decimal";
  draftKey?: string;
  /** With `autoSubmit`, whatever is typed is sent as the clock runs out. */
  seconds?: number | null;
  paused?: boolean;
  autoSubmit?: boolean;
  /** Optional guard for auto-submit (e.g. skip invalid numeric drafts). */
  canAutoSubmit?: (text: string) => boolean;
  /** Keep the input mounted, cleared, and focused across repeated submissions. */
  clearOnSubmit?: boolean;
}) {
  const [text, setText] = useState(() => {
    if (submitted !== null) return submitted;
    try {
      return draftKey
        ? (localStorage.getItem(draftKey)?.slice(0, maxLength) ?? "")
        : "";
    } catch {
      return "";
    }
  });
  const [editing, setEditing] = useState(submitted === null);
  const [busy, setBusy] = useState(false);
  const autoSent = useRef(false);
  const inputRef = useRef<HTMLInputElement | HTMLTextAreaElement | null>(null);
  const submit = async (value: string) => {
    setBusy(true);
    const ok = await onSubmit(value);
    setBusy(false);
    if (ok) {
      if (navigator.vibrate) navigator.vibrate(20);
      if (clearOnSubmit) {
        setText((t) => (t.trim() === value ? "" : t));
        inputRef.current?.focus();
      } else {
        setEditing(false);
      }
      if (draftKey)
        try {
          localStorage.removeItem(draftKey);
        } catch {}
    }
  };
  // Time's nearly up: send what's typed instead of losing it.
  useEffect(() => {
    if (seconds !== null && seconds !== undefined && seconds > 1) {
      autoSent.current = false;
    }
    const trimmed = text.trim();
    if (
      !autoSubmit ||
      paused ||
      seconds === null ||
      seconds === undefined ||
      seconds > 1 ||
      autoSent.current ||
      busy ||
      !editing ||
      !trimmed ||
      (canAutoSubmit && !canAutoSubmit(trimmed))
    )
      return;
    autoSent.current = true;
    void submit(trimmed);
  });
  if (!editing && submitted !== null) {
    return (
      <div className="anim-pop panel flex flex-col items-center gap-2 p-5 text-center">
        <div className="text-sm font-semibold uppercase tracking-wider text-good">
          🔒 Locked in
        </div>
        <div className="text-xl font-bold break-words">{submitted}</div>
        <button
          className="btn btn-ghost min-h-11 py-1 text-sm"
          onClick={() => setEditing(true)}
        >
          Change it
        </button>
      </div>
    );
  }
  const send = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!text.trim()) return;
    await submit(text.trim());
  };
  const onChange = (
    e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>,
  ) => {
    setText(e.target.value);
    if (draftKey)
      try {
        localStorage.setItem(draftKey, e.target.value);
      } catch {}
  };
  return (
    <form onSubmit={send} className="flex flex-col gap-3">
      <label className="flex flex-col gap-2">
        <span className="font-semibold">{label}</span>
        {multiline ? (
          <textarea
            ref={(el) => {
              inputRef.current = el;
            }}
            className="field min-h-28"
            value={text}
            maxLength={maxLength}
            placeholder={placeholder}
            inputMode={inputMode}
            enterKeyHint="send"
            autoComplete="off"
            onChange={onChange}
          />
        ) : (
          <input
            ref={(el) => {
              inputRef.current = el;
            }}
            className="field"
            value={text}
            maxLength={maxLength}
            placeholder={placeholder}
            inputMode={inputMode}
            enterKeyHint="send"
            autoComplete="off"
            onChange={onChange}
          />
        )}
      </label>
      <button
        className="btn btn-primary min-h-14 text-lg"
        disabled={busy || !text.trim()}
        onMouseDown={(e) => {
          if (clearOnSubmit) e.preventDefault();
        }}
      >
        {busy ? "Sending…" : "Lock it in"}
      </button>
      {autoSubmit && (
        <p className="text-center text-sm text-muted">
          Whatever you&apos;ve typed is sent when time runs out.
        </p>
      )}
    </form>
  );
}

/**
 * Host's always-visible controls: the next step, plus pause and +time while a timer runs.
 * Set `quiet` on a step that cuts players short (closing answers early), so it doesn't
 * compete with the player's own primary action above it.
 */
export function HostBar({
  primary,
  timed,
  paused,
  send,
}: {
  primary: { label: string; onClick: () => void; disabled?: boolean; quiet?: boolean } | null;
  timed?: boolean;
  paused?: boolean;
  send: (a: unknown) => Promise<boolean>;
}) {
  if (!primary && !timed) return null;
  return (
    <section
      className="mt-2 flex flex-col gap-2 rounded-2xl border border-line/70 bg-bg-2/80 p-3"
      aria-label="Host controls"
    >
      <p className="px-1 text-xs font-bold uppercase tracking-[0.18em] text-muted">👑 Host controls</p>
      {primary && (
        <button
          className={`btn ${primary.quiet ? "" : "btn-primary min-h-16 text-lg"}`}
          onClick={primary.onClick}
          disabled={primary.disabled}
        >
          {primary.label}
        </button>
      )}
      {timed && (
        <div className="grid grid-cols-2 gap-2">
          <button
            className="btn btn-ghost min-h-11 text-base"
            onClick={() => send({ type: paused ? "resume" : "pause" })}
          >
            {paused ? "▶️ Resume" : "⏸️ Pause"}
          </button>
          <button
            className="btn btn-ghost min-h-11 text-base"
            onClick={() => send({ type: "addTime", seconds: 15 })}
          >
            ⏱️ +15s
          </button>
        </div>
      )}
    </section>
  );
}

/** "12s left" chip for phones. */
export function SecondsLeft({
  seconds,
  paused,
}: {
  seconds: number | null;
  paused?: boolean;
}) {
  if (paused) return <span className="text-sm text-muted">⏸️ Paused</span>;
  if (seconds === null) return null;
  return (
    <span
      className={`text-sm tabular-nums ${seconds <= 5 ? "font-bold text-accent" : "text-muted"}`}
    >
      ⏱️ {seconds}s left
    </span>
  );
}

/**
 * TV centerpiece while everyone works on their phones: each player lights up
 * when they lock in, so the room can see who's still going.
 */
export function LockedIn({
  hub,
  doneIds,
  working = "writing…",
}: {
  hub: HubView;
  doneIds: string[] | null;
  working?: string;
}) {
  const done = new Set(doneIds ?? []);
  const big = hub.players.length <= 8;
  return (
    <div className="flex flex-wrap content-center justify-center gap-x-8 gap-y-6">
      {hub.players.map((p) => {
        const ok = done.has(p.id);
        return (
          <div
            key={p.id}
            className={`flex w-32 flex-col items-center gap-2 text-center transition-opacity duration-300 ${ok ? "" : "opacity-50"}`}
          >
            <div key={String(ok)} className={ok ? "anim-pop" : "anim-bob"}>
              <Avatar
                player={p}
                size={big ? 96 : 72}
                dim={!ok}
                badge={
                  ok ? (
                    <span className="grid size-8 place-items-center rounded-full bg-good text-lg font-black text-bg">
                      ✓
                    </span>
                  ) : null
                }
              />
            </div>
            <span className="w-full truncate text-xl font-bold">{p.name}</span>
            <span className={`text-base ${ok ? "font-bold text-good" : "text-muted"}`}>
              {ok ? "Locked in" : working}
            </span>
          </div>
        );
      })}
    </div>
  );
}
