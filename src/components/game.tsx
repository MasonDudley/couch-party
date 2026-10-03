"use client";

// Building blocks shared by every game's screens.

import { useEffect } from "react";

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
      {children && <div className="mt-2 flex w-full flex-col gap-4">{children}</div>}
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
      <legend className="mb-2 text-sm font-semibold uppercase tracking-wider text-muted">{label}</legend>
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

