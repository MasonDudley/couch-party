// Small shared toolkit for game modules: errors, text cleaning, shuffling,
// timers, and scoreboards. Pure functions only (safe on client and server).

export class GameError extends Error {
  constructor(
    message: string,
    public status = 400,
    public code?: string,
  ) {
    super(message);
  }
}

export function clampText(value: unknown, max: number): string {
  return typeof value === "string" ? value.replace(/\s+/g, " ").trim().slice(0, max) : "";
}

export function shuffle<T>(items: readonly T[], rand: () => number = Math.random): T[] {
  const a = [...items];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

export function pick<T>(value: unknown, options: readonly T[], fallback: T): T {
  return options.includes(value as T) ? (value as T) : fallback;
}

export const str = (v: unknown) => (typeof v === "string" ? v : "");
export const num = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : 0);
export const obj = (v: unknown): Record<string, unknown> => (v && typeof v === "object" ? (v as Record<string, unknown>) : {});

// ---------------------------------------------------------------------------
// Phase timers. `total` is kept so screens can draw a countdown ring.

export interface Timer {
  endsAt: number | null;
  pausedMs: number | null;
  total: number | null;
}

export const noTimer = (): Timer => ({ endsAt: null, pausedMs: null, total: null });

export function startTimer(ms: number | null, now: number): Timer {
  return ms === null ? noTimer() : { endsAt: now + ms, pausedMs: null, total: ms };
}

export function timerExpired(t: Timer, now: number) {
  return t.endsAt !== null && now >= t.endsAt;
}

export const MAX_PHASE_MS = 600_000;

/** Handles the shared host timer actions. Returns true if the action was one of them. */
export function timerAction(t: Timer, action: { type?: unknown; seconds?: unknown }, now: number): boolean {
  switch (action.type) {
    case "pause":
      if (t.endsAt !== null) {
        t.pausedMs = Math.max(0, t.endsAt - now);
        t.endsAt = null;
      }
      return true;
    case "resume":
      if (t.pausedMs !== null) {
        t.endsAt = now + t.pausedMs;
        t.pausedMs = null;
      }
      return true;
    case "addTime": {
      const ms = Math.min(60, Math.max(5, Math.round(num(action.seconds) || 30))) * 1000;
      if (t.pausedMs !== null) t.pausedMs = Math.min(MAX_PHASE_MS, t.pausedMs + ms);
      else if (t.endsAt !== null) t.endsAt = Math.min(now + MAX_PHASE_MS, t.endsAt + ms);
      if (t.total !== null) t.total += ms;
      return true;
    }
  }
  return false;
}

// ---------------------------------------------------------------------------
// Scores

export type Scores = Record<string, number>;

export function addPoints(scores: Scores, id: string, points: number) {
  scores[id] = (scores[id] ?? 0) + points;
}

/** Everyone tied for the highest positive score. */
export function leaders(scores: Scores): string[] {
  const best = Math.max(0, ...Object.values(scores));
  return best > 0 ? Object.keys(scores).filter((id) => scores[id] === best) : [];
}

/** Normalizes a typed answer for matching ("The Pizza!" → "pizza"). */
export function normalizeAnswer(text: string): string {
  return text
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[^a-z0-9 ]/g, " ")
    .replace(/\b(the|a|an)\b/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .replace(/(?<=[a-z]{3})(es|s)$/, "");
}
