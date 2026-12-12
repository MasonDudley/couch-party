"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import {
  AnswerBox,
  Choice,
  HostBar,
  SecondsLeft,
  Status, tv } from "@/components/game";
import { PhoneRecap, TvRecap } from "@/components/recap";
import { Avatar, TimerRing } from "@/components/ui";
import type { HubView } from "@/lib/hub/view";
import { sfx } from "@/lib/client/sound";
import type { SendFn } from "@/games/screens";
import { GAME_INFO } from "@/games/catalog";
import { PACKS } from "../rounds/packs";
import type { ArcadeView, Settings } from "./module";
const SHAPES = ["●", "▲", "■", "★"],
  COLORS = ["#fa5252", "#4dabf7", "#51cf66", "#fcc419"],
  COLOR_NAMES = ["red", "blue", "green", "yellow"];
const label = (n: number) =>
  `${COLOR_NAMES[Math.floor(n / 4)]} ${["circle", "triangle", "square", "star"][n % 4]}`;
function Board({
  letters,
  size = 5,
  className = "",
  onPick,
  selected = [],
  disabled = false,
}: {
  letters: string[];
  size?: number;
  className?: string;
  onPick?: (n: number) => void;
  selected?: number[];
  disabled?: boolean;
}) {
  return (
    <div
      className={`letter-board ${className}`}
      style={{ gridTemplateColumns: `repeat(${size},minmax(0,1fr))` }}
    >
      {letters.map((letter, i) => (
        <button
          key={i}
          type="button"
          className={`letter-cell ${selected.includes(i) ? "selected" : ""}`}
          disabled={disabled || !onPick}
          aria-label={`Row ${Math.floor(i / size) + 1}, column ${(i % size) + 1}: ${letter}`}
          aria-pressed={selected.includes(i)}
          onClick={() => onPick?.(i)}
        >
          {letter.toUpperCase()}
        </button>
      ))}
    </div>
  );
}
function Clock({
  seconds,
  paused,
  total,
}: {
  seconds: number;
  paused: boolean;
  total: number | null;
}) {
  return (
    <TimerRing
      seconds={seconds}
      paused={paused}
      total={(total ?? 90000) / 1000}
      size={112}
    />
  );
}
function Ready({
  g,
  seconds,
  paused,
  phone = false,
}: {
  g: ArcadeView;
  seconds: number | null;
  paused: boolean;
  phone?: boolean;
}) {
  return (
    <div
      className={`flex min-h-0 flex-1 flex-col items-center justify-center gap-5 text-center ${phone ? "py-10" : ""}`}
    >
      <p className="game-kicker">Round {g.round} · Get ready</p>
      <strong
        aria-live="polite"
        className={`font-display text-accent ${phone ? "text-8xl" : "text-[length:calc(18*var(--tv-vh))]"}`}
      >
        {paused ? "⏸" : Math.max(1, seconds ?? 1)}
      </strong>
      <h1 className={phone ? "text-2xl font-bold" : "game-title"}>
        {GAME_INFO[g.id].name}
      </h1>
      <p className="text-muted">
        {paused
          ? "The host paused the countdown."
          : "Everyone starts when the countdown ends."}
      </p>
    </div>
  );
}
const ordinal = (n: number) =>
  `${n}${n % 10 === 1 && n % 100 !== 11 ? "st" : n % 10 === 2 && n % 100 !== 12 ? "nd" : n % 10 === 3 && n % 100 !== 13 ? "rd" : "th"}`;
function useLocalDraft<T>(
  key: string,
  fallback: T,
  validate: (v: unknown) => boolean,
) {
  const [value, set] = useState<T>(() => {
    try {
      const v = JSON.parse(localStorage.getItem(key) ?? "null");
      if (Array.isArray(fallback))
        return Array.isArray(v) && v.length === fallback.length && validate(v)
          ? (v as T)
          : fallback;
    } catch {}
    return fallback;
  });
  const update = useCallback(
    (next: T) => {
      set(next);
      try {
        localStorage.setItem(key, JSON.stringify(next));
      } catch {}
    },
    [key],
  );
  return [value, update] as const;
}
/** Serialize autosaves so an older request cannot overwrite a newer arrangement. */
const AUTOSAVE_DEBOUNCE_MIN_MS = 2200;
const AUTOSAVE_DEBOUNCE_JITTER_MS = 600;
const AUTOSAVE_MAX_WAIT_MS = 5000;
const DEADLINE_FLUSH_LEAD_MIN_MS = 1400;
const DEADLINE_FLUSH_LEAD_JITTER_MS = 600;

function useAutosave<T>(
  initial: T,
  send: (value: T, final: boolean) => Promise<boolean>,
  options: {
    enabled?: boolean;
    serverInitial?: T;
    endsAt?: number | null;
    syncedNow?: number;
  } = {},
) {
  const { enabled = true, serverInitial, endsAt = null, syncedNow } = options;
  const [value, setValue] = useState(initial),
    [saving, setSaving] = useState(false);
  const latest = useRef(initial),
    dirty = useRef(
      serverInitial !== undefined
        ? JSON.stringify(initial) !== JSON.stringify(serverInitial)
        : false,
    ),
    busy = useRef(false),
    sendRef = useRef(send),
    enabledRef = useRef(enabled),
    debounceTimer = useRef<ReturnType<typeof setTimeout> | null>(null),
    maxWaitTimer = useRef<ReturnType<typeof setTimeout> | null>(null),
    deadlineLeadRef = useRef<number | null>(null);
  const clearTimers = useCallback(() => {
    if (debounceTimer.current !== null) {
      clearTimeout(debounceTimer.current);
      debounceTimer.current = null;
    }
    if (maxWaitTimer.current !== null) {
      clearTimeout(maxWaitTimer.current);
      maxWaitTimer.current = null;
    }
  }, []);
  const schedule = useCallback(
    function scheduleFlush(flushFn: (final?: boolean) => Promise<boolean>) {
      if (!enabledRef.current || !dirty.current) return;
      if (debounceTimer.current !== null) clearTimeout(debounceTimer.current);
      debounceTimer.current = setTimeout(() => {
        debounceTimer.current = null;
        void flushFn(false);
      }, AUTOSAVE_DEBOUNCE_MIN_MS + Math.random() * AUTOSAVE_DEBOUNCE_JITTER_MS);
      if (maxWaitTimer.current === null) {
        maxWaitTimer.current = setTimeout(() => {
          maxWaitTimer.current = null;
          void flushFn(false);
        }, AUTOSAVE_MAX_WAIT_MS);
      }
    },
    [],
  );
  const flush = useCallback(
    async function flushDraft(final = false): Promise<boolean> {
      if (!enabledRef.current) return false;
      if (final) {
        while (busy.current) await new Promise((r) => setTimeout(r, 30));
      } else if (busy.current) {
        return false;
      }
      if (!dirty.current && !final) return true;
      clearTimers();
      busy.current = true;
      setSaving(true);
      const snapshot = latest.current;
      dirty.current = false;
      try {
        const ok = await sendRef.current(snapshot, final);
        if (!ok) dirty.current = true;
        return ok;
      } finally {
        busy.current = false;
        setSaving(false);
        if (dirty.current && !final) schedule(flushDraft);
      }
    },
    [clearTimers, schedule],
  );
  useEffect(() => {
    sendRef.current = send;
    enabledRef.current = enabled;
    if (enabled && dirty.current && !busy.current) schedule(flush);
  }, [send, enabled, flush, schedule]);
  useEffect(() => {
    if (!enabled || endsAt === null) return;
    const baseNow = syncedNow ?? Date.now();
    deadlineLeadRef.current ??=
      DEADLINE_FLUSH_LEAD_MIN_MS + Math.random() * DEADLINE_FLUSH_LEAD_JITTER_MS;
    const wait = Math.max(0, endsAt - baseNow - deadlineLeadRef.current);
    const t = setTimeout(() => {
      if (dirty.current && !busy.current) void flush(false);
    }, wait);
    return () => clearTimeout(t);
  }, [enabled, endsAt, syncedNow, flush]);
  useEffect(() => clearTimers, [clearTimers]);
  const update = (next: T) => {
    latest.current = next;
    dirty.current = true;
    setValue(next);
    schedule(flush);
  };
  return { value, update, flush, saving };
}
/**
 * Event-driven clock for PatternPanic: wakes up ONLY at exact light-on, dark-gap,
 * and watch-end boundaries while watching, and schedules zero timers when idle/inputting.
 */
function usePatternNow(g: ArcadeView, watchAt: number | null, watchEndsAt: number | null) {
  const paused = g.meta.pausedMs !== null;
  const [tick, setTick] = useState<{ base: number; now: number }>({ base: g.now, now: g.now });
  const now = tick.base === g.now ? tick.now : g.now;
  useEffect(() => {
    if (paused || watchAt === null || watchEndsAt === null) return;
    const mountedAt = performance.now();
    let timer: ReturnType<typeof setTimeout> | null = null;
    const scheduleNext = () => {
      const cur = g.now + (performance.now() - mountedAt);
      setTick({ base: g.now, now: cur });
      if (cur >= watchEndsAt) return;
      const leadEnd = watchAt + 800;
      let target: number;
      if (cur < leadEnd) {
        target = leadEnd;
      } else {
        const elapsed = cur - leadEnd;
        const step = Math.floor(elapsed / PATTERN_STEP_MS);
        const within = elapsed - step * PATTERN_STEP_MS;
        target =
          within < PATTERN_LIT_MS
            ? leadEnd + step * PATTERN_STEP_MS + PATTERN_LIT_MS
            : leadEnd + (step + 1) * PATTERN_STEP_MS;
      }
      const nextBoundary = Math.min(watchEndsAt, target);
      const delay = Math.max(1, Math.ceil(nextBoundary - cur));
      timer = setTimeout(scheduleNext, delay);
    };
    scheduleNext();
    return () => {
      if (timer !== null) clearTimeout(timer);
    };
  }, [g.now, paused, watchAt, watchEndsAt]);
  return paused ? g.now : now;
}

/**
 * Event-driven index for TapTarget: schedules a single timeout per target boundary
 * instead of polling at 10 Hz.
 */
function useTapIndex(g: ArcadeView) {
  const paused = g.meta.pausedMs !== null;
  const initialIndex = Math.max(0, Math.floor((g.now - g.startedAt) / g.tapWindow));
  const [state, setState] = useState<{ key: string; index: number }>({
    key: `${g.now}:${g.startedAt}:${g.tapWindow}`,
    index: initialIndex,
  });
  const key = `${g.now}:${g.startedAt}:${g.tapWindow}`;
  const index = state.key === key ? state.index : initialIndex;
  useEffect(() => {
    if (paused) return;
    const mountedAt = performance.now();
    let timer: ReturnType<typeof setTimeout> | null = null;
    const scheduleNext = () => {
      const cur = g.now + (performance.now() - mountedAt);
      const curIndex = Math.max(0, Math.floor((cur - g.startedAt) / g.tapWindow));
      setState({ key, index: curIndex });
      if (curIndex >= g.tapDeck.length) return;
      const nextBoundary = g.startedAt + (curIndex + 1) * g.tapWindow;
      const delay = Math.max(1, Math.ceil(nextBoundary - cur));
      timer = setTimeout(scheduleNext, delay);
    };
    scheduleNext();
    return () => {
      if (timer !== null) clearTimeout(timer);
    };
  }, [key, g.now, g.startedAt, g.tapWindow, g.tapDeck.length, paused]);
  return index;
}
export function ArcadeTv({
  hub,
  game: g,
  seconds,
  paused,
}: {
  hub: HubView;
  game: ArcadeView;
  seconds: number;
  paused: boolean;
}) {
  if (g.phase === "recap")
    return (
      <TvRecap
        hub={hub}
        scores={g.scores}
        subtitle={`${GAME_INFO[g.id].name} · ${g.settings.rounds} rounds`}
      />
    );
  if (g.phase === "ready")
    return <Ready g={g} seconds={seconds} paused={paused} />;
  if (g.phase === "reveal")
    return <ArcadeReveal hub={hub} g={g} seconds={seconds} paused={paused} />;
  if (g.phase === "judge")
    return (
      <div className="flex flex-1 flex-col items-center justify-center gap-6 text-center">
        <div className="text-8xl">💬</div>
        <h1 className="game-title">A quick answer check</h1>
        <p className="max-w-3xl text-2xl text-muted">
          The host is checking which answers fit “{g.category}”, beginning with{" "}
          {g.letter}. The reveal is next.
        </p>
      </div>
    );
  const study = g.phase === "study";
  return (
    <div className="arcade-tv-play grid min-h-0 flex-1 grid-cols-[minmax(0,1fr)_minmax(340px,calc(28*var(--tv-vw)))] gap-10">
      <section className="flex min-h-0 flex-col gap-4">
        <p className="game-kicker">
          {study ? "Study the same board" : "Play on your phone"}
        </p>
        <h1 className="game-title">
          {study ? "Remember every position." : g.prompt}
        </h1>
        <div className="flex min-h-0 flex-1 items-center justify-center">
          <TvStage g={g} study={study} />
        </div>
      </section>
      <aside className="flex min-h-0 flex-col gap-5">
        <div className="flex items-center gap-5">
          <Clock seconds={seconds} paused={paused} total={g.meta.timerTotal} />
          <div>
            <p className="text-2xl font-bold">
              {study ? "Look carefully" : `${g.done} of ${g.total} done`}
            </p>
            <p className="text-lg text-muted">
              {study
                ? "The board hides when the clock runs out."
                : g.id === "riskit"
                  ? "Bank before time runs out."
                  : "Same challenge for everyone."}
            </p>
          </div>
        </div>
        {!study && <RaceBoard hub={hub} g={g} />}
      </aside>
    </div>
  );
}
function TvStage({ g, study }: { g: ArcadeView; study: boolean }) {
  const boardSize =
    g.id === "wordrush"
      ? 5
      : g.board.length === 6
        ? 3
        : Math.ceil(Math.sqrt(g.board.length));
  if (g.id === "wordrush" || study)
    return (
      <Board
        letters={g.board}
        size={boardSize}
        className="tv-letter-board"
        disabled
      />
    );
  if (g.id === "categorysprint")
    return (
      <div className="flex flex-col items-center gap-6 text-center">
        <div className="tv-big-tile">{g.letter}</div>
        <p className="text-3xl font-bold text-muted">{g.category}</p>
      </div>
    );
  if (g.id === "oneletter")
    return (
      <div className="flex flex-col items-center gap-8">
        <WordTiles word={g.start} />
        <p className="text-4xl text-muted" aria-hidden>
          ↓ one letter at a time ↓
        </p>
        <WordTiles word={g.goal} accent />
      </div>
    );
  if (g.id === "codebreak")
    return (
      <div className="flex flex-col items-center gap-8">
        <div className="flex gap-4">
          {Array.from({ length: g.codeLength }, (_, i) => (
            <span key={i} className="tv-code-slot">
              ?
            </span>
          ))}
        </div>
        <p className="text-2xl text-muted">
          Digits 1–6 · repeats allowed · ten guesses each
        </p>
      </div>
    );
  if (g.id === "tiletangle" && g.letters.length)
    return (
      <div className="flex max-w-4xl flex-wrap justify-center gap-3">
        {g.letters.map((l, i) => (
          <span key={i} className="tv-tray-tile">
            {l.toUpperCase()}
          </span>
        ))}
      </div>
    );
  if (g.id === "quicksort" && g.items.length)
    return (
      <div className="grid w-full max-w-4xl grid-cols-2 gap-4">
        {g.items.map((x) => (
          <span
            key={x.id}
            className="rounded-2xl border border-line bg-panel px-6 py-5 text-2xl font-bold"
          >
            {x.label}
          </span>
        ))}
      </div>
    );
  if (g.id === "riskit")
    return (
      <div className="flex flex-wrap items-end justify-center gap-4">
        {[10, 20, 40, 80, 160, 320].map((n, i) => (
          <span
            key={n}
            className="tv-pot-step"
            style={{ height: `${6 + i * 2.2}rem` }}
          >
            {n}
          </span>
        ))}
      </div>
    );
  return (
    <div className="flex flex-col items-center gap-8 text-center">
      <div className="anim-float text-[length:calc(14*var(--tv-vh))] leading-none" aria-hidden>
        {GAME_INFO[g.id].emoji}
      </div>
      <ol className="flex flex-col gap-3 text-left text-3xl">
        {GAME_INFO[g.id].howTo.map((step, i) => (
          <li key={step} className="flex items-baseline gap-4">
            <span className="font-display font-extrabold text-accent">
              {i + 1}
            </span>
            <span>{step}</span>
          </li>
        ))}
      </ol>
    </div>
  );
}
function WordTiles({ word, accent = false }: { word: string; accent?: boolean }) {
  return (
    <div className="flex gap-3">
      {[...word.toUpperCase()].map((c, i) => (
        <span key={i} className={`tv-word-tile ${accent ? "accent" : ""}`}>
          {c}
        </span>
      ))}
    </div>
  );
}
function RaceBoard({ hub, g }: { hub: HubView; g: ArcadeView }) {
  const rows = g.progress
    .map((r) => ({ ...r, player: hub.players.find((p) => p.id === r.id) }))
    .filter((r) => r.player);
  if (!rows.length) return null;
  const compact = rows.length > 6;
  return (
    <ol className={`flex min-h-0 flex-col overflow-hidden ${compact ? "gap-2" : "gap-4"}`}>
      {rows.map(({ id, frac, label, done, player }) => (
        <li key={id} className="flex items-center gap-3">
          <Avatar player={player!} size={compact ? 34 : 44} />
          <div className="min-w-0 flex-1">
            <div className="flex items-baseline justify-between gap-2">
              <span className={`truncate font-bold ${compact ? "text-base" : "text-xl"}`}>
                {player!.name}
              </span>
              <span className={`shrink-0 tabular-nums text-muted ${compact ? "text-sm" : "text-base"}`}>
                {done ? "✓ " : ""}
                {label}
              </span>
            </div>
            <div className="race-track">
              <div
                className={`race-fill ${done ? "done" : ""}`}
                style={{ width: `${Math.max(3, frac * 100)}%`, background: player!.color }}
              />
            </div>
          </div>
        </li>
      ))}
    </ol>
  );
}
function roundHeadline(hub: HubView, g: ArcadeView) {
  const best = Math.max(0, ...Object.values(g.gains));
  if (best <= 0) return `Round ${g.round}: nobody scored`;
  const names = hub.players
    .filter((p) => (g.gains[p.id] ?? 0) === best)
    .map((p) => p.name);
  if (names.length === 1) return `${names[0]} takes round ${g.round}`;
  if (names.length === 2) return `${names[0]} and ${names[1]} tie round ${g.round}`;
  return `${names.length}-way tie for round ${g.round}`;
}
function ArcadeReveal({
  hub,
  g,
  seconds,
  paused,
}: {
  hub: HubView;
  g: ArcadeView;
  seconds: number;
  paused: boolean;
}) {
  const results = g.results
    .map((r) => ({ ...r, person: hub.players.find((p) => p.id === r.id) }))
    .filter((r) => r.person)
    .sort((a, b) => b.points - a.points);
  const many = results.length > 6;
  return (
    <div className="flex min-h-0 flex-1 flex-col gap-5">
      <div className="flex items-end justify-between gap-6">
        <div className="min-w-0">
          <p className="game-kicker">Round {g.round} · The results</p>
          <h1 className="game-title">
            {g.id === "codebreak"
              ? `The code was ${g.code.join(" · ")}`
              : roundHeadline(hub, g)}
          </h1>
        </div>
        {g.meta.timerTotal !== null && (
          <p className="shrink-0 text-xl font-bold text-muted">
            {paused ? "Paused" : `Next round in ${seconds}s`}
          </p>
        )}
      </div>
      <div className="grid min-h-0 flex-1 grid-cols-[minmax(0,1fr)_340px] gap-8">
        <section className="flex min-h-0 flex-col gap-5 overflow-y-auto pr-2">
          <SharedAnswer g={g} />
          <div className={`grid gap-3 ${many ? "grid-cols-3" : "grid-cols-2"}`}>
            {results.map((r, i) => (
              <article
                key={r.id}
                className="anim-rise flex min-w-0 flex-col gap-2 rounded-2xl border border-line bg-panel/80 p-4"
                style={{ animationDelay: `${i * 80}ms` }}
              >
                <div className="flex items-center gap-3">
                  <Avatar player={r.person!} size={many ? 36 : 44} />
                  <p className="min-w-0 flex-1 truncate text-xl font-bold">{r.person!.name}</p>
                  <span className="font-display text-3xl font-extrabold text-good">+{r.points}</span>
                </div>
                <p className="text-base text-muted">{r.detail}</p>
                {g.id === "tiletangle" && r.layout.some((c) => c >= 0) && (
                  <CroppedTiles layout={r.layout} letters={g.letters} />
                )}
                {g.id === "oneletter" && r.chain.length > 1 && (
                  <p className="font-display text-lg font-bold break-words">
                    {r.chain.join(" → ").toUpperCase()}
                  </p>
                )}
                {r.words.length > 0 && (
                  <div className="flex flex-wrap gap-1.5">
                    {r.words.slice(0, many ? 8 : 14).map((w) => (
                      <span key={w} className="chip text-base">
                        {w}
                      </span>
                    ))}
                    {r.words.length > (many ? 8 : 14) && (
                      <span className="chip text-base text-muted">
                        +{r.words.length - (many ? 8 : 14)} more
                      </span>
                    )}
                  </div>
                )}
              </article>
            ))}
          </div>
        </section>
        <aside className="flex min-h-0 flex-col gap-3 overflow-y-auto border-l border-line pl-6">
          <p className="text-sm font-bold uppercase tracking-[0.16em] text-muted">Total so far</p>
          {[...hub.players]
            .sort((a, b) => (g.scores[b.id] ?? 0) - (g.scores[a.id] ?? 0))
            .map((p, i) => (
              <div key={p.id} className="flex items-center gap-3">
                <span className="w-5 text-right font-bold text-muted">{i + 1}</span>
                <Avatar player={p} size={36} />
                <span className="min-w-0 flex-1 truncate text-lg font-bold">{p.name}</span>
                {!!g.gains[p.id] && (
                  <span className="shrink-0 text-xs font-bold text-good tabular-nums">+{g.gains[p.id]}</span>
                )}
                <strong className="shrink-0 text-right text-xl tabular-nums">{g.scores[p.id] ?? 0}</strong>
              </div>
            ))}
        </aside>
      </div>
    </div>
  );
}
function CroppedTiles({ layout, letters }: { layout: number[]; letters: string[] }) {
  const cells = layout.filter((c) => c >= 0);
  const rows = cells.map((c) => Math.floor(c / 9)),
    cols = cells.map((c) => c % 9);
  const top = Math.min(...rows),
    left = Math.min(...cols),
    width = Math.max(...cols) - left + 1,
    height = Math.max(...rows) - top + 1;
  const grid = Array.from({ length: width * height }, (_, i) => {
    const n = layout.indexOf((top + Math.floor(i / width)) * 9 + left + (i % width));
    return n >= 0 ? letters[n] : "";
  });
  return (
    <div
      className="tv-crossword"
      style={{ gridTemplateColumns: `repeat(${width}, 2.1rem)` }}
      aria-label="Crossword"
    >
      {grid.map((c, i) => (
        <span key={i} className={c ? "tile" : ""}>
          {c.toUpperCase()}
        </span>
      ))}
    </div>
  );
}
/** What everyone was working toward this round, shown once above the results. */
function SharedAnswer({
  g,
  phone = false,
}: {
  g: ArcadeView;
  phone?: boolean;
}) {
  if (g.id === "codebreak" && phone && g.code.length > 0)
    return (
      <div className="panel flex flex-col items-center gap-2 p-3 text-center">
        <span className="text-xs font-bold uppercase tracking-wider text-muted">
          Secret code
        </span>
        <p className="font-display text-2xl font-extrabold">
          The code was {g.code.join(" · ")}
        </p>
      </div>
    );
  if (g.id === "memorydash")
    return (
      <div
        className={
          phone
            ? "panel flex flex-col items-center gap-2 p-3"
            : "flex items-center gap-6"
        }
      >
        <Board
          letters={g.board}
          size={g.board.length === 6 ? 3 : Math.ceil(Math.sqrt(g.board.length))}
          className={phone ? "max-w-[240px]" : "tv-answer-board"}
          disabled
        />
        <p className={phone ? "text-sm font-semibold text-muted" : "text-2xl text-muted"}>
          The board you studied
        </p>
      </div>
    );
  if (g.id === "quicksort")
    return (
      <ol
        className={`grid rounded-2xl border border-line ${phone ? "grid-cols-1 gap-y-1 p-3" : "grid-cols-2 gap-x-8 gap-y-1 p-4"}`}
      >
        {g.sortAnswer.map((id, i) => {
          const item = g.items.find((x) => x.id === id);
          return (
            <li
              key={id}
              className={`flex items-center gap-3 py-1 ${phone ? "text-base" : "text-xl"}`}
            >
              <span className="font-bold text-accent">{i + 1}</span>
              <span className="min-w-0 flex-1 truncate">{item?.label}</span>
              <strong className="tabular-nums">
                {item?.value?.toLocaleString()}
              </strong>
            </li>
          );
        })}
      </ol>
    );
  if (g.id === "oneletter")
    return (
      <p className={phone ? "panel p-3 text-center text-base" : "text-2xl"}>
        <span className="text-muted">Shortest route: </span>
        <strong className="font-display">
          {g.ladder.join(" → ").toUpperCase()}
        </strong>
      </p>
    );
  if (g.id === "categorysprint")
    return (
      <p className={phone ? "text-center text-base text-muted" : "text-2xl text-muted"}>
        {g.category} beginning with <strong className="text-ink">{g.letter}</strong>
      </p>
    );
  if (g.id === "wordrush" && g.solutions.length)
    return (
      <p className={phone ? "panel p-3 text-sm text-muted" : "text-xl text-muted"}>
        Longest words hiding in the board:{" "}
        <strong className="text-ink">
          {g.solutions
            .slice(0, 6)
            .map((x) => x.word.toUpperCase())
            .join(" · ")}
        </strong>
      </p>
    );
  if (g.id === "riskit")
    return (
      <div
        className={`grid rounded-2xl border border-line ${phone ? "grid-cols-1 gap-y-2 p-3" : "grid-cols-2 gap-x-8 gap-y-2 p-4"}`}
      >
        {g.riskAnswers.map((q) => (
          <p key={q.prompt} className={phone ? "text-sm" : "text-base"}>
            <span className="text-muted">{q.prompt}</span>{" "}
            <strong className="text-good">{q.answer}</strong>
          </p>
        ))}
      </div>
    );
  return null;
}
export function ArcadePhone({
  hub,
  game: g,
  sendGame,
  seconds,
}: {
  hub: HubView;
  game: ArcadeView;
  sendGame: SendFn;
  seconds: number | null;
}) {
  const send: SendFn = (a) =>
    sendGame({ ...(a as object), phaseId: g.phaseId });
  const me = g.me,
    isHost = hub.me?.isHost;
  if (g.phase === "recap") return <PhoneRecap hub={hub} scores={g.scores} />;
  const draft = `cp.arcade.${hub.code}.${hub.gameNumber}.${g.phaseId}.${hub.me?.id}`;
  const controls = (
    <HostBar
      primary={
        g.phase === "ready" || g.phase === "study"
          ? null
          : {
              label:
                g.phase === "reveal"
                  ? g.round >= g.settings.rounds
                    ? "See final scores"
                    : "Next round →"
                  : g.phase === "judge"
                    ? "Reveal accepted answers →"
                    : `Close the round early (${g.done}/${g.total} done)`,
              onClick: () => send({ type: "advance" }),
              quiet: g.phase === "play" && g.done < g.total,
            }
      }
      timed={g.meta.timerTotal !== null}
      paused={g.meta.pausedMs !== null}
      send={send}
    />
  );
  let body;
  if (g.phase === "ready")
    body = (
      <Ready g={g} seconds={seconds} paused={g.meta.pausedMs !== null} phone />
    );
  else if (g.phase === "reveal") {
    const result = g.results.find((r) => r.id === hub.me?.id);
    const ranked = [...hub.players].sort(
        (a, b) => (g.scores[b.id] ?? 0) - (g.scores[a.id] ?? 0),
      ),
      mine = g.scores[hub.me?.id ?? ""] ?? 0,
      place = ranked.filter((p) => (g.scores[p.id] ?? 0) > mine).length + 1;
    const results = g.results
      .map((r) => ({ ...r, person: hub.players.find((p) => p.id === r.id) }))
      .filter((r) => r.person)
      .sort((a, b) => b.points - a.points);
    body = (
      <>
        <Status
          emoji={result?.points ? "✨" : "😅"}
          title={`+${result?.points ?? 0} points`}
          body={result?.detail ?? roundHeadline(hub, g)}
        >
          {result && (
            <p className="chip mx-auto">
              {ordinal(place)} of {ranked.length} · {mine} total
            </p>
          )}
        </Status>
        <SharedAnswer g={g} phone />
        {results.length > 0 && (
          <section className="flex flex-col gap-2.5" aria-label="Round results">
            <div className="flex items-baseline justify-between gap-2">
              <h2 className="font-display text-lg font-extrabold">
                {roundHeadline(hub, g)}
              </h2>
              {g.meta.timerTotal !== null && (
                <span className="shrink-0 text-xs font-bold text-muted">
                  {g.meta.pausedMs !== null
                    ? "Paused"
                    : `Next in ${seconds ?? 0}s`}
                </span>
              )}
            </div>
            {results.map((r) => (
              <article
                key={r.id}
                className={`panel flex flex-col gap-2 p-3 ${r.id === hub.me?.id ? "border-accent/60 bg-white/10" : ""}`}
              >
                <div className="flex items-center gap-2.5">
                  <Avatar player={r.person!} size={30} />
                  <p className="min-w-0 flex-1 truncate text-base font-bold">
                    {r.person!.name}
                  </p>
                  <span className="font-display text-xl font-extrabold text-good tabular-nums">
                    +{r.points}
                  </span>
                </div>
                <p className="text-sm text-muted">{r.detail}</p>
                {g.id === "tiletangle" && r.layout.some((c) => c >= 0) && (
                  <div className="overflow-x-auto">
                    <CroppedTiles layout={r.layout} letters={g.letters} />
                  </div>
                )}
                {g.id === "oneletter" && r.chain.length > 1 && (
                  <p className="font-display text-sm font-bold break-words">
                    {r.chain.join(" → ").toUpperCase()}
                  </p>
                )}
                {r.words.length > 0 && (
                  <div className="flex flex-wrap gap-1.5">
                    {r.words.slice(0, 12).map((w) => (
                      <span key={w} className="chip min-h-0 px-2.5 py-1 text-xs">
                        {w}
                      </span>
                    ))}
                    {r.words.length > 12 && (
                      <span className="chip min-h-0 px-2.5 py-1 text-xs text-muted">
                        +{r.words.length - 12} more
                      </span>
                    )}
                  </div>
                )}
              </article>
            ))}
          </section>
        )}
        <section className="flex flex-col gap-2" aria-label="Total so far">
          <p className="text-xs font-bold uppercase tracking-[0.16em] text-muted">
            Total so far
          </p>
          <ol className="panel flex flex-col gap-1.5 p-3">
            {ranked.map((p) => {
              const pScore = g.scores[p.id] ?? 0;
              const pRank =
                1 +
                ranked.filter((x) => (g.scores[x.id] ?? 0) > pScore).length;
              return (
                <li
                  key={p.id}
                  className={`flex items-center gap-2.5 rounded-xl px-2 py-1 ${p.id === hub.me?.id ? "bg-white/10" : ""}`}
                >
                  <span className="w-5 text-right text-sm font-bold text-muted">
                    {pRank}
                  </span>
                  <Avatar player={p} size={28} />
                  <span className="min-w-0 flex-1 truncate font-semibold">
                    {p.name}
                  </span>
                  {!!g.gains[p.id] && (
                    <span className="shrink-0 text-xs font-bold text-good tabular-nums">
                      +{g.gains[p.id]}
                    </span>
                  )}
                  <strong className="shrink-0 tabular-nums">{pScore}</strong>
                </li>
              );
            })}
          </ol>
        </section>
      </>
    );
  } else if (g.phase === "judge")
    body = isHost ? (
      <CategoryReview g={g} send={send} />
    ) : (
      <Status
        emoji="💬"
        title="The host is checking answers"
        body="Hang tight. Your points are coming next."
      />
    );
  else if (!me?.canPlay)
    body = (
      <Status
        emoji="👋"
        title="You're in for the next round"
        body={`Watch ${tv(hub.noTv)} for now.`}
      />
    );
  else if (g.phase === "study")
    body = (
      <>
        <h2 className="text-2xl font-bold">Remember these positions</h2>
        <Board
          letters={g.board}
          size={g.board.length === 6 ? 3 : Math.ceil(Math.sqrt(g.board.length))}
          disabled
        />
        <p className="text-center text-muted">
          The symbols disappear when study time ends.
        </p>
      </>
    );
  else if (me.done)
    body = (
      <Status
        emoji={me.solved ? "🏅" : "🔒"}
        title={me.solved ? "Challenge solved!" : "Your round is locked"}
        body={`Watch ${tv(hub.noTv)} while everyone else finishes.`}
      />
    );
  else if (g.id === "wordrush")
    body = <WordRush key={draft} g={g} send={send} />;
  else if (g.id === "tiletangle")
    body = <TileTangle key={draft} g={g} send={send} draftKey={draft} />;
  else if (g.id === "categorysprint")
    body = (
      <>
        <AnswerBox
          key={draft}
          submitted={null}
          clearOnSubmit
          draftKey={`${draft}.answer`}
          label={`An answer beginning with ${g.letter}`}
          placeholder={`${g.category}…`}
          maxLength={40}
          onSubmit={(text) => send({ type: "category", text })}
        />
        <p className="font-bold">{me.words.length} answers saved</p>
        <div className="flex flex-wrap gap-2">
          {me.words.map((w) => (
            <span key={w} className="chip">
              {w}
            </span>
          ))}
        </div>
        <button className="btn" onClick={() => send({ type: "finish" })}>
          I&apos;m finished
        </button>
        <p className="text-sm text-muted">
          The host checks answers before scoring. Accepted answers count once;
          unique answers score double.
        </p>
      </>
    );
  else if (g.id === "memorydash")
    body = <MemoryDash key={draft} g={g} send={send} draftKey={draft} />;
  else if (g.id === "codebreak")
    body = <Codebreak key={draft} g={g} send={send} />;
  else if (g.id === "quicksort")
    body = <QuickSort key={draft} g={g} send={send} draftKey={draft} />;
  else if (g.id === "patternpanic")
    body = (
      <PatternPanic
        key={`${draft}.${me.level}.${me.lives}`}
        g={g}
        send={send}
      />
    );
  else if (g.id === "oneletter")
    body = (
      <>
        <ol className="flex flex-col items-center gap-2" aria-label="Your ladder">
          {me.chain.map((word, i) => (
            <li key={`${i}-${word}`} className="flex gap-1.5">
              {[...word.toUpperCase()].map((c, k) => (
                <span
                  key={k}
                  className={`ladder-tile ${i > 0 && me.chain[i - 1][k] !== word[k] ? "changed" : ""}`}
                >
                  {c}
                </span>
              ))}
            </li>
          ))}
          <li className="text-muted" aria-hidden>
            ⋮
          </li>
          <li className="flex gap-1.5" aria-label={`Goal: ${g.goal}`}>
            {[...g.goal.toUpperCase()].map((c, k) => (
              <span key={k} className="ladder-tile goal">
                {c}
              </span>
            ))}
          </li>
        </ol>
        <AnswerBox
          key={draft}
          submitted={null}
          clearOnSubmit
          draftKey={`${draft}.word`}
          label="Your next word"
          placeholder={`Change one letter in ${me.chain[me.chain.length - 1]}`}
          maxLength={g.start.length}
          onSubmit={(word) => send({ type: "ladder", word })}
        />
        <button
          className="btn btn-ghost"
          disabled={me.chain.length < 2}
          onClick={() => send({ type: "undo" })}
        >
          ↶ Undo last word
        </button>
        <p className="text-sm text-muted">
          Change one letter at a time. Dictionary words only. A shorter finished
          chain scores more.
        </p>
      </>
    );
  else if (g.id === "taptarget")
    body = <TapTarget key={draft} g={g} send={send} />;
  else body = <RiskIt key={draft} g={g} send={send} />;
  return (
    <>
      <div className="flex items-center justify-between gap-3">
        <span className="text-sm font-semibold uppercase tracking-wide text-muted">
          {GAME_INFO[g.id].name} · Round {g.round}
        </span>
        <SecondsLeft seconds={seconds} paused={g.meta.pausedMs !== null} />
      </div>
      {g.phase !== "ready" &&
        g.phase !== "reveal" &&
        g.phase !== "study" &&
        g.id !== "oneletter" && (
          <h1 className="text-2xl font-bold break-words">{g.prompt}</h1>
        )}
      {g.meta.pausedMs !== null && g.phase === "play" && (
        <p className="chip text-center">Paused by the host</p>
      )}
      <fieldset
        disabled={g.meta.pausedMs !== null && g.phase === "play"}
        className="contents"
      >
        {body}
      </fieldset>
      {isHost && controls}
    </>
  );
}
function WordRush({ g, send }: { g: ArcadeView; send: SendFn }) {
  const [path, setPath] = useState<number[]>([]),
    [busy, setBusy] = useState(false),
    [feedback, setFeedback] = useState("");
  const pathRef = useRef<number[]>([]),
    drag = useRef(false),
    moved = useRef(false),
    last = useRef<number | null>(null);
  const update = (next: number[]) => {
    pathRef.current = next;
    setPath(next);
  };
  const add = (n: number) => {
    const p = pathRef.current;
    if (p.length && n === p[p.length - 2]) {
      update(p.slice(0, -1));
      return;
    }
    if (p.includes(n) || p.length >= 15) return;
    const previous = p[p.length - 1];
    if (
      previous !== undefined &&
      (Math.abs((n % 5) - (previous % 5)) > 1 ||
        Math.abs(Math.floor(n / 5) - Math.floor(previous / 5)) > 1)
    )
      return;
    update([...p, n]);
  };
  const submit = async () => {
    if (busy || pathRef.current.length < 3) return;
    setBusy(true);
    const word = pathRef.current.map((i) => g.board[i]).join("");
    setFeedback("");
    const ok = await send({ type: "word", path: pathRef.current });
    setFeedback(
      !ok
        ? `✗ ${word.toUpperCase()} · not accepted`
        : g.me?.words.includes(word.toLowerCase())
          ? `${word.toUpperCase()} · already found`
          : `✓ ${word.toUpperCase()}`,
    );
    update([]);
    setBusy(false);
  };
  const cell = (x: number, y: number) => {
    const e = document.elementFromPoint(x, y)?.closest("[data-word-cell]");
    return e ? Number(e.getAttribute("data-word-cell")) : null;
  };
  return (
    <>
      <div className="flex min-h-12 items-center justify-between">
        <strong className="font-display text-2xl">
          {path.map((i) => g.board[i]).join("") || "Trace a word"}
        </strong>
        <span className="text-muted">{g.me?.words.length} found</span>
      </div>
      <div
        className="letter-board touch-none"
        style={{
          gridTemplateColumns: "repeat(5,minmax(0,1fr))",
          touchAction: "none",
        }}
        onPointerDown={(e) => {
          if (busy) return;
          const n = cell(e.clientX, e.clientY);
          if (n === null) return;
          e.currentTarget.setPointerCapture(e.pointerId);
          drag.current = true;
          moved.current = false;
          last.current = n;
        }}
        onPointerMove={(e) => {
          if (!drag.current || busy) return;
          const n = cell(e.clientX, e.clientY);
          if (n !== null && n !== last.current) {
            if (!moved.current) {
              update([]);
              if (last.current !== null) add(last.current);
            }
            moved.current = true;
            add(n);
            last.current = n;
          }
        }}
        onPointerUp={(e) => {
          if (!drag.current) return;
          drag.current = false;
          if (moved.current) void submit();
          else {
            const n = cell(e.clientX, e.clientY);
            if (n !== null) add(n);
          }
        }}
        onPointerCancel={() => {
          drag.current = false;
        }}
      >
        {g.board.map((c, i) => (
          <button
            key={i}
            data-word-cell={i}
            className={`letter-cell ${path.includes(i) ? "selected" : ""}`}
            disabled={busy}
            aria-label={`Letter ${c}, row ${Math.floor(i / 5) + 1}, column ${(i % 5) + 1}`}
            aria-pressed={path.includes(i)}
            onClick={(e) => {
              if (e.detail === 0) add(i);
            }}
          >
            {c}
            {path.includes(i) && <small>{path.indexOf(i) + 1}</small>}
          </button>
        ))}
      </div>
      <div className="grid grid-cols-2 gap-2">
        <button
          className="btn btn-ghost"
          disabled={busy || !path.length}
          onClick={() => update([])}
        >
          Clear path
        </button>
        <button
          className="btn btn-primary"
          disabled={busy || path.length < 3}
          onClick={() => void submit()}
        >
          {busy ? "Saving…" : "Submit word"}
        </button>
      </div>
      <p
        role="status"
        className={`min-h-6 text-center font-bold ${feedback.startsWith("✗") ? "text-accent" : "text-good"}`}
      >
        {feedback}
      </p>
      <p className="text-sm text-muted">
        Drag through touching letters, or tap them and submit. Diagonals count;
        don&apos;t reuse a tile. 3–4 letters: 1 point · 5: 2 · 6: 3 · 7: 5 · 8+:
        8.
        {g.settings.uniqueWords
          ? " Only words nobody else found will score."
          : ""}
      </p>
      <div className="flex max-h-32 flex-wrap gap-2 overflow-auto">
        {g.me?.words.map((w) => (
          <span key={w} className="chip">
            {w}
          </span>
        ))}
      </div>
      <button className="btn" onClick={() => send({ type: "finish" })}>
        I&apos;m finished
      </button>
    </>
  );
}
function TileTangle({
  g,
  send,
  draftKey,
}: {
  g: ArcadeView;
  send: SendFn;
  draftKey: string;
}) {
  const [saved, save] = useLocalDraft<number[]>(
      draftKey,
      g.me!.layout,
      (v) =>
        Array.isArray(v) &&
        v.every(Number.isInteger) &&
        v.every((x) => x >= -1 && x < 81) &&
        new Set(v.filter((x) => x >= 0)).size ===
          v.filter((x) => x >= 0).length,
    ),
    [selected, setSelected] = useState<number | null>(null),
    [zoom, setZoom] = useState(false),
    [history, setHistory] = useState<number[][]>([]);
  const revision = useRef(Math.max(g.me!.revision, 0)),
    dragging = useRef<number | null>(null),
    origin = useRef<{ x: number; y: number } | null>(null),
    moved = useRef(false),
    scroll = useRef<HTMLDivElement>(null);
  const layout = useAutosave(
    saved,
    (positions, final) =>
      send({ type: "layout", positions, revision: ++revision.current, final }),
    {
      enabled: g.meta.pausedMs === null,
      serverInitial: g.me!.layout,
      endsAt: g.meta.endsAt,
      syncedNow: g.now,
    },
  );
  const change = (next: number[]) => {
    setHistory((h) => [...h.slice(-19), layout.value]);
    layout.update(next);
    save(next);
  };
  const place = (tile: number, cell: number) => {
    const next = [...layout.value],
      other = next.indexOf(cell),
      old = next[tile];
    if (other >= 0 && other !== tile) next[other] = old;
    next[tile] = cell;
    change(next);
    setSelected(null);
  };
  const press = (e: React.PointerEvent, tile: number) => {
    dragging.current = tile;
    origin.current = { x: e.clientX, y: e.clientY };
    moved.current = false;
    e.currentTarget.setPointerCapture(e.pointerId);
  };
  const move = (e: React.PointerEvent) => {
    if (dragging.current === null || !origin.current) return;
    if (
      Math.hypot(e.clientX - origin.current.x, e.clientY - origin.current.y) > 7
    )
      moved.current = true;
    if (moved.current && scroll.current) {
      const r = scroll.current.getBoundingClientRect();
      if (e.clientX < r.left + 32) scroll.current.scrollLeft -= 12;
      if (e.clientX > r.right - 32) scroll.current.scrollLeft += 12;
      if (e.clientY < r.top + 32) scroll.current.scrollTop -= 12;
      if (e.clientY > r.bottom - 32) scroll.current.scrollTop += 12;
    }
  };
  const release = (e: React.PointerEvent) => {
    const tile = dragging.current;
    dragging.current = null;
    origin.current = null;
    if (tile === null) return;
    if (moved.current) {
      const el = document
        .elementFromPoint(e.clientX, e.clientY)
        ?.closest("[data-tile-cell]");
      if (el) place(tile, Number(el.getAttribute("data-tile-cell")));
      else if (
        document
          .elementFromPoint(e.clientX, e.clientY)
          ?.closest("[data-tile-tray]")
      ) {
        const next = [...layout.value];
        next[tile] = -1;
        change(next);
      }
    }
  };
  const check = g.me!.tileCheck;
  return (
    <>
      <div className="flex items-center justify-between gap-2">
        <p className="text-sm text-muted">
          {selected === null
            ? "Choose a tile, then a cell"
            : `Place ${g.letters[selected]} in a cell`}
        </p>
        <button className="chip" onClick={() => setZoom((z) => !z)}>
          {zoom ? "Fit board" : "Zoom in"}
        </button>
      </div>
      <div ref={scroll} className="tile-workspace">
        <div
          className={`tile-grid ${zoom ? "zoomed" : ""}`}
          role="group"
          aria-label="Nine by nine crossword workspace"
        >
          {Array.from({ length: 81 }, (_, cell) => {
            const tile = layout.value.indexOf(cell);
            return (
              <button
                key={cell}
                data-tile-cell={cell}
                className={`tile-cell ${tile >= 0 ? "filled" : ""} ${selected === tile && tile >= 0 ? "selected" : ""}`}
                aria-label={`Row ${Math.floor(cell / 9) + 1}, column ${(cell % 9) + 1}${tile >= 0 ? ": " + g.letters[tile] : ": empty"}`}
                onPointerDown={(e) => {
                  if (tile >= 0 && selected === null) press(e, tile);
                }}
                onPointerMove={move}
                onPointerUp={(e) => {
                  if (dragging.current !== null) release(e);
                }}
                onPointerCancel={() => {
                  dragging.current = null;
                }}
                onClick={() => {
                  if (moved.current) {
                    moved.current = false;
                    return;
                  }
                  if (selected !== null) place(selected, cell);
                  else if (tile >= 0) setSelected(tile);
                }}
              >
                {tile >= 0 ? g.letters[tile] : ""}
              </button>
            );
          })}
        </div>
      </div>
      <div
        data-tile-tray
        className="tile-tray"
        aria-label="Your remaining tiles"
      >
        {g.letters.map((c, i) =>
          layout.value[i] === -1 ? (
            <button
              key={i}
              className={`tray-tile ${selected === i ? "selected" : ""}`}
              aria-label={`Choose ${c}, tile ${i + 1}`}
              onPointerDown={(e) => press(e, i)}
              onPointerMove={move}
              onPointerUp={release}
              onPointerCancel={() => {
                dragging.current = null;
              }}
              onClick={() => {
                if (moved.current) {
                  moved.current = false;
                  return;
                }
                setSelected((tile) => (tile === i ? null : i));
              }}
            >
              {c}
            </button>
          ) : null,
        )}
      </div>
      <p className="text-sm text-muted">
        Drag tiles, or tap a tile and then a cell. You can swap occupied cells.
        Zoom and scroll for larger touch targets.
      </p>
      <div className="grid grid-cols-3 gap-2">
        <button
          className="btn btn-ghost"
          disabled={!history.length}
          onClick={() => {
            const prev = history[history.length - 1];
            setHistory((h) => h.slice(0, -1));
            layout.update(prev);
            save(prev);
          }}
        >
          ↶ Undo
        </button>
        <button
          className="btn btn-ghost"
          onClick={() => change(g.letters.map(() => -1))}
        >
          Clear
        </button>
        <button
          className="btn btn-ghost"
          disabled={selected === null}
          onClick={() => {
            if (selected !== null) {
              const next = [...layout.value];
              next[selected] = -1;
              change(next);
              setSelected(null);
            }
          }}
        >
          To tray
        </button>
      </div>
      <p role="status" className="text-sm font-bold">
        {layout.saving
          ? "Saving layout…"
          : check?.connected
            ? check.invalid.length
              ? `Repair: ${check.invalid.join(", ")}`
              : `Saved crossword: ${check.points} points`
            : "Make one connected crossword to score."}
      </p>
      {!!check?.words.length && (
        <p className="text-sm text-muted">{check.words.join(" · ")}</p>
      )}
      <button
        className="btn btn-primary"
        disabled={layout.saving}
        onClick={() => void layout.flush(true)}
      >
        Lock my crossword
      </button>
    </>
  );
}
function MemoryDash({
  g,
  send,
  draftKey,
}: {
  g: ArcadeView;
  send: SendFn;
  draftKey: string;
}) {
  const [saved, save] = useLocalDraft<(string | null)[]>(
      draftKey,
      g.me!.memory,
      (v) =>
        Array.isArray(v) &&
        v.every((x) => x === null || g.palette.includes(x)) &&
        new Set(v.filter((x) => x !== null)).size ===
          v.filter((x) => x !== null).length,
    ),
    [selected, setSelected] = useState<string | null>(null);
  const draft = useAutosave(
    saved,
    (values, final) => send({ type: "memory", values, final }),
    {
      enabled: g.meta.pausedMs === null,
      serverInitial: g.me!.memory,
      endsAt: g.meta.endsAt,
      syncedNow: g.now,
    },
  );
  const place = (cell: number) => {
    const next = [...draft.value];
    if (selected) {
      const previous = next.indexOf(selected);
      if (previous >= 0) next[previous] = next[cell];
      next[cell] = selected;
      setSelected(null);
    } else if (next[cell]) {
      setSelected(next[cell]);
      next[cell] = null;
    }
    draft.update(next);
    save(next);
  };
  return (
    <>
      <p className="text-muted">
        Tap a symbol, then its remembered position. Tap a placed symbol to move
        it.
      </p>
      <div
        className="letter-board"
        style={{
          gridTemplateColumns: `repeat(${draft.value.length === 6 ? 3 : Math.ceil(Math.sqrt(draft.value.length))},minmax(0,1fr))`,
        }}
      >
        {draft.value.map((c, i) => (
          <button
            key={i}
            className="letter-cell memory-cell"
            onClick={() => place(i)}
            aria-label={`Position ${i + 1}: ${c ?? "empty"}`}
          >
            {c ?? <span className="text-muted">{i + 1}</span>}
          </button>
        ))}
      </div>
      <div className="flex flex-wrap justify-center gap-2">
        {g.palette.map((c) => (
          <button
            key={c}
            className={`symbol-pick ${selected === c ? "selected" : ""}`}
            onClick={() => setSelected(c)}
            disabled={draft.value.includes(c)}
            aria-label={`Choose ${c}`}
          >
            {c}
          </button>
        ))}
      </div>
      <p className="text-center text-sm text-muted">
        {draft.saving ? "Saving…" : "Your placement is saved as you go."}
      </p>
      <button
        className="btn btn-primary"
        disabled={draft.saving}
        onClick={() => void draft.flush(true)}
      >
        Lock my remembered board
      </button>
    </>
  );
}
function Codebreak({ g, send }: { g: ArcadeView; send: SendFn }) {
  const [digits, setDigits] = useState<number[]>(Array(g.codeLength).fill(1)),
    [busy, setBusy] = useState(false);
  return (
    <>
      <p className="text-muted">
        Digits 1–6. Repeated digits are allowed. ● means right digit, right
        place; ◇ means right digit, wrong place.
      </p>
      <div className="flex justify-center gap-2">
        {digits.map((n, i) => (
          <button
            key={i}
            className="code-digit"
            aria-label={`Code position ${i + 1}: ${n}. Tap to change.`}
            onClick={() =>
              setDigits((v) => v.map((x, j) => (j === i ? (x % 6) + 1 : x)))
            }
          >
            {n}
          </button>
        ))}
      </div>
      <p className="text-center text-sm text-muted">
        Tap each digit to change it. Attempt {(g.me?.guesses.length ?? 0) + 1}{" "}
        of 10.
      </p>
      <button
        className="btn btn-primary"
        disabled={busy}
        onClick={async () => {
          setBusy(true);
          await send({ type: "guess", digits, attempt: g.me!.guesses.length });
          setBusy(false);
        }}
      >
        {busy ? "Checking…" : "Try this code"}
      </button>
      <ol className="space-y-3">
        {g.me?.guesses.map((guess, i) => (
          <li
            key={i}
            className="flex items-center justify-between gap-3 border-b border-line pb-3"
          >
            <strong className="font-display text-xl tracking-[.3em]">
              {guess.digits.join(" ")}
            </strong>
            <span className="text-right text-sm">
              <span className="text-good">● {guess.exact} exact</span>
              <br />
              <span className="text-accent">◇ {guess.misplaced} misplaced</span>
            </span>
          </li>
        ))}
      </ol>
    </>
  );
}
function QuickSort({
  g,
  send,
  draftKey,
}: {
  g: ArcadeView;
  send: SendFn;
  draftKey: string;
}) {
  const [saved, save] = useLocalDraft<string[]>(
      draftKey,
      g.me!.order,
      (v) =>
        Array.isArray(v) &&
        new Set(v).size === v.length &&
        v.every((x) => g.items.some((item) => item.id === x)),
    ),
    drag = useRef<string | null>(null),
    moved = useRef(false),
    startY = useRef(0);
  const draft = useAutosave(
    saved,
    (order, final) => send({ type: "order", order, final }),
    {
      enabled: g.meta.pausedMs === null,
      serverInitial: g.me!.order,
      endsAt: g.meta.endsAt,
      syncedNow: g.now,
    },
  );
  const move = (from: number, to: number) => {
    if (to < 0 || to >= draft.value.length || from === to) return;
    const next = [...draft.value],
      item = next.splice(from, 1)[0];
    next.splice(to, 0, item);
    draft.update(next);
    save(next);
  };
  return (
    <>
      <p className="text-muted">
        Drag by the handle, or use the arrows. The first item belongs at the
        top.
      </p>
      <ol className="sort-list">
        {draft.value.map((id, i) => (
          <li key={id} data-sort-row={id} className="sort-row">
            <button
              className="sort-handle"
              aria-label={`Drag ${g.items.find((x) => x.id === id)?.label}`}
              onPointerDown={(e) => {
                drag.current = id;
                startY.current = e.clientY;
                moved.current = false;
                e.currentTarget.setPointerCapture(e.pointerId);
              }}
              onPointerMove={(e) => {
                if (drag.current && Math.abs(e.clientY - startY.current) > 8)
                  moved.current = true;
              }}
              onPointerUp={(e) => {
                const from = drag.current;
                drag.current = null;
                if (!from || !moved.current) return;
                const target = document
                  .elementFromPoint(e.clientX, e.clientY)
                  ?.closest("[data-sort-row]")
                  ?.getAttribute("data-sort-row");
                if (target)
                  move(draft.value.indexOf(from), draft.value.indexOf(target));
              }}
              onPointerCancel={() => {
                drag.current = null;
              }}
            >
              ⠿
            </button>
            <span className="text-muted">{i + 1}</span>
            <strong className="min-w-0 flex-1 break-words">
              {g.items.find((x) => x.id === id)?.label}
            </strong>
            <div className="flex flex-col">
              <button
                aria-label={`Move ${g.items.find((x) => x.id === id)?.label} up`}
                disabled={i === 0}
                onClick={() => move(i, i - 1)}
              >
                ↑
              </button>
              <button
                aria-label={`Move ${g.items.find((x) => x.id === id)?.label} down`}
                disabled={i === draft.value.length - 1}
                onClick={() => move(i, i + 1)}
              >
                ↓
              </button>
            </div>
          </li>
        ))}
      </ol>
      <p className="text-center text-sm text-muted">
        {draft.saving ? "Saving your order…" : "Your order is saved as you go."}
      </p>
      <button
        className="btn btn-primary"
        disabled={draft.saving}
        onClick={() => void draft.flush(true)}
      >
        Lock this order
      </button>
    </>
  );
}
const PATTERN_STEP_MS = 650;
const PATTERN_LIT_MS = 500; // 150ms dark gap at the end of each step separates consecutive identical lights.
function PatternPanic({ g, send }: { g: ArcadeView; send: SendFn }) {
  const p = g.me!,
    now = usePatternNow(g, p.watchAt, p.watchEndsAt),
    [input, setInput] = useState<number[]>([]),
    [busy, setBusy] = useState(false),
    watching = p.watchAt !== null && now < (p.watchEndsAt ?? 0),
    elapsed = watching ? now - p.watchAt! - 800 : -1,
    step = elapsed >= 0 ? Math.floor(elapsed / PATTERN_STEP_MS) : -1,
    inRange = step >= 0 && step < p.level,
    active = inRange && elapsed % PATTERN_STEP_MS < PATTERN_LIT_MS ? step : -1,
    litPad = active >= 0 ? p.sequence[active] : -1;
  useEffect(() => {
    if (litPad >= 0) sfx.pad(litPad);
  }, [p.watchAt, active, litPad]);
  const choose = async (n: number) => {
    if (busy || watching || p.watchAt === null) return;
    sfx.pad(n);
    const next = [...input, n];
    setInput(next);
    if (next.length === p.level) {
      setBusy(true);
      await send({ type: "pattern", values: next, level: p.level });
      setBusy(false);
    }
  };
  return (
    <>
      <div className="flex justify-between font-bold">
        <span>
          Sequence {p.level} · Best {p.best}
        </span>
        <span>
          {"♥".repeat(p.lives)}
          {"♡".repeat(2 - p.lives)}
        </span>
      </div>
      <p className="text-center text-lg font-bold">
        {p.watchAt === null
          ? "Ready to watch?"
          : watching
            ? inRange
              ? `Watch the numbered lights · ${step + 1} / ${p.level}`
              : "Watch the numbered lights"
            : busy
              ? "Checking…"
              : `Repeat ${p.level} lights · ${input.length} entered`}
      </p>
      <div className="pattern-grid">
        {COLORS.map((color, i) => (
          <button
            key={i}
            className={`pattern-pad ${litPad === i ? "lit" : ""}`}
            style={{ "--pad-color": color } as React.CSSProperties}
            aria-label={`Light ${i + 1}, ${COLOR_NAMES[i]}`}
            disabled={busy || watching || p.watchAt === null}
            onClick={() => void choose(i)}
          >
            <strong>{i + 1}</strong>
            <span>{COLOR_NAMES[i]}</span>
          </button>
        ))}
      </div>
      {p.watchAt === null ? (
        <button
          className="btn btn-primary"
          disabled={busy}
          onClick={() => send({ type: "watch", level: p.level })}
        >
          Show this sequence
        </button>
      ) : (
        !watching && (
          <button
            className="btn btn-ghost"
            disabled={busy || !input.length}
            onClick={() => setInput([])}
          >
            Clear my input
          </button>
        )
      )}
      <p className="text-sm text-muted">
        The pattern grows by one light each time. Two mistakes end your round.
        Numbers make the pattern playable without relying on color.
      </p>
    </>
  );
}
const TAP_BATCH_SIZE = 3;
const TAP_FLUSH_MIN_MS = 2800;
const TAP_FLUSH_JITTER_MS = 1200;
const TAP_RETRY_MS = 1200;

interface LocalTap {
  index: number;
  cell: number;
  at: number;
  correct: boolean;
  delta: number;
}

function TapTarget({ g, send }: { g: ArcadeView; send: SendFn }) {
  const index = useTapIndex(g),
    frame = g.tapDeck[index],
    [localTaps, setLocalTaps] = useState<Record<string, LocalTap>>({}),
    pendingRef = useRef<LocalTap[]>([]),
    flushingRef = useRef(false),
    flushTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null),
    sendRef = useRef(send),
    pausedRef = useRef(g.meta.pausedMs !== null),
    serverAttemptsRef = useRef<Record<string, boolean>>(g.me?.tapAttempts ?? {}),
    earlyLeadRef = useRef<number | null>(null),
    clockRef = useRef({ base: g.now, at: 0, paused: g.meta.pausedMs !== null });

  useEffect(() => {
    sendRef.current = send;
    pausedRef.current = g.meta.pausedMs !== null;
    serverAttemptsRef.current = g.me?.tapAttempts ?? {};
  }, [send, g.meta.pausedMs, g.me?.tapAttempts]);

  useEffect(() => {
    clockRef.current = { base: g.now, at: performance.now(), paused: g.meta.pausedMs !== null };
  }, [g.now, g.meta.pausedMs]);

  const flushTaps = useCallback(async function flushPending(): Promise<void> {
    if (flushingRef.current || pausedRef.current) return;
    if (flushTimerRef.current !== null) {
      clearTimeout(flushTimerRef.current);
      flushTimerRef.current = null;
    }
    const confirmed = serverAttemptsRef.current;
    pendingRef.current = pendingRef.current.filter((t) => !(String(t.index) in confirmed));
    if (pendingRef.current.length === 0) return;
    const batch = pendingRef.current.slice(0, 32);
    flushingRef.current = true;
    let ok = false;
    try {
      ok = await sendRef.current({
        type: "taps",
        taps: batch.map(({ index: idx, cell, at }) => ({ index: idx, cell, at })),
      });
    } finally {
      flushingRef.current = false;
    }
    if (ok) {
      const sentIndices = new Set(batch.map((t) => t.index));
      pendingRef.current = pendingRef.current.filter((t) => !sentIndices.has(t.index));
      if (pendingRef.current.length >= TAP_BATCH_SIZE) {
        void flushPending();
      } else if (pendingRef.current.length > 0 && flushTimerRef.current === null) {
        flushTimerRef.current = setTimeout(() => {
          flushTimerRef.current = null;
          void flushPending();
        }, TAP_FLUSH_MIN_MS + Math.random() * TAP_FLUSH_JITTER_MS);
      }
    } else if (pendingRef.current.length > 0 && flushTimerRef.current === null) {
      flushTimerRef.current = setTimeout(() => {
        flushTimerRef.current = null;
        void flushPending();
      }, TAP_RETRY_MS);
    }
  }, []);

  useEffect(() => {
    if (!frame && pendingRef.current.length > 0) void flushTaps();
  }, [frame, flushTaps]);

  useEffect(() => {
    if (
      g.meta.pausedMs === null &&
      pendingRef.current.length > 0 &&
      flushTimerRef.current === null
    ) {
      flushTimerRef.current = setTimeout(() => {
        flushTimerRef.current = null;
        void flushTaps();
      }, TAP_FLUSH_MIN_MS + Math.random() * TAP_FLUSH_JITTER_MS);
    }
  }, [g.meta.pausedMs, flushTaps]);

  useEffect(() => {
    if (g.meta.pausedMs !== null || g.meta.endsAt === null) return;
    const remaining = Math.max(0, g.meta.endsAt - g.now);
    earlyLeadRef.current ??= 1000 + Math.random() * 500;
    const earlyWait = Math.max(0, remaining - earlyLeadRef.current);
    const finalWait = Math.max(0, remaining - 150);
    const t1 = setTimeout(() => {
      if (pendingRef.current.length > 0) void flushTaps();
    }, earlyWait);
    const t2 = setTimeout(() => {
      if (pendingRef.current.length > 0) void flushTaps();
    }, finalWait);
    return () => {
      clearTimeout(t1);
      clearTimeout(t2);
    };
  }, [g.meta.endsAt, g.meta.pausedMs, g.now, flushTaps]);

  useEffect(
    () => () => {
      if (flushTimerRef.current !== null) {
        clearTimeout(flushTimerRef.current);
        flushTimerRef.current = null;
      }
    },
    [],
  );

  const serverAttempts = g.me?.tapAttempts ?? {};
  const attempt =
    serverAttempts[String(index)] ?? localTaps[String(index)]?.correct;
  const unconfirmedDelta = Object.values(localTaps).reduce(
    (sum, t) => (String(t.index) in serverAttempts ? sum : sum + t.delta),
    0,
  );
  const shownPoints = Math.max(0, (g.me?.tapPoints ?? 0) + unconfirmedDelta);

  if (!frame)
    return (
      <Status
        emoji="⏱️"
        title="That's the last target"
        body="The reveal is coming."
      />
    );
  return (
    <>
      <p className="text-center font-bold uppercase tracking-wide text-muted">
        Find the {label(frame.target)}
      </p>
      <div
        className="target-heading"
        style={{ color: COLORS[Math.floor(frame.target / 4)] }}
      >
        {SHAPES[frame.target % 4]}
      </div>
      <div className="target-grid">
        {frame.cells.map((n, i) => (
          <button
            key={i}
            className="target-cell"
            style={{ color: COLORS[Math.floor(n / 4)] }}
            aria-label={label(n)}
            disabled={attempt !== undefined || g.meta.pausedMs !== null}
            onClick={() => {
              if (attempt !== undefined || g.meta.pausedMs !== null) return;
              const clk = clockRef.current;
              const tapAt = clk.paused
                ? clk.base
                : clk.base + (performance.now() - clk.at);
              const correct = frame.cells[i] === frame.target;
              const speedBonus = correct
                ? Math.round(
                    10 *
                      Math.max(
                        0,
                        Math.min(
                          1,
                          1 - (tapAt - g.startedAt - index * g.tapWindow) / g.tapWindow,
                        ),
                      ),
                  )
                : 0;
              const entry: LocalTap = {
                index,
                cell: i,
                at: tapAt,
                correct,
                delta: correct ? 100 + speedBonus : -25,
              };
              setLocalTaps((prev) =>
                String(index) in prev ? prev : { ...prev, [String(index)]: entry },
              );
              if (!pendingRef.current.some((t) => t.index === index)) {
                pendingRef.current.push(entry);
              }
              if (
                index >= g.tapDeck.length - 1 ||
                pendingRef.current.length >= TAP_BATCH_SIZE
              ) {
                void flushTaps();
              } else if (flushTimerRef.current === null) {
                flushTimerRef.current = setTimeout(() => {
                  flushTimerRef.current = null;
                  void flushTaps();
                }, TAP_FLUSH_MIN_MS + Math.random() * TAP_FLUSH_JITTER_MS);
              }
            }}
          >
            {SHAPES[n % 4]}
          </button>
        ))}
      </div>
      <p aria-live="polite" className="text-center font-bold">
        {attempt === true
          ? "✓ Correct"
          : attempt === false
            ? "Miss! Wait for the next target."
            : "One tap. Make it count."}
      </p>
      <p className="text-center text-sm text-muted">
        {shownPoints} points · correct +100 with a small speed bonus · miss
        −25
      </p>
    </>
  );
}
function RiskIt({ g, send }: { g: ArcadeView; send: SendFn }) {
  const p = g.me!,
    [busy, setBusy] = useState(false);
  const act = async (a: object) => {
    setBusy(true);
    await send({ ...a, question: p.riskIndex });
    setBusy(false);
  };
  return (
    <>
      <div className="flex justify-between border-b border-line pb-4">
        <span className="text-muted">Your unbanked pot</span>
        <strong className="text-3xl text-accent">{p.pot}</strong>
      </div>
      {p.riskDecision ? (
        <>
          <Status
            emoji="✓"
            title="Correct!"
            body={`Bank ${p.pot}, or risk it for ${p.pot * 2}. A wrong answer loses this round's pot.`}
          />
          <button
            className="btn btn-primary"
            disabled={busy}
            onClick={() => void act({ type: "bank" })}
          >
            Bank {p.pot} points
          </button>
          <button
            className="btn"
            disabled={busy}
            onClick={() => void act({ type: "risk" })}
          >
            Risk it for {p.pot * 2}
          </button>
        </>
      ) : (
        <>
          <p className="text-sm text-muted">Question {p.riskIndex + 1} of 6</p>
          <h2 className="text-2xl font-bold">{p.riskQuestion?.prompt}</h2>
          {p.riskQuestion?.options.map((answer, i) => (
            <button
              key={i}
              className="btn min-h-16 text-left"
              disabled={busy}
              onClick={() => void act({ type: "riskVote", choice: i })}
            >
              {String.fromCharCode(65 + i)}. {answer}
            </button>
          ))}
        </>
      )}
      <p className="text-sm text-muted">
        Bank before the round timer ends. A wrong answer or unbanked pot at the
        deadline scores zero for this round.
      </p>
    </>
  );
}
function CategoryReview({ g, send }: { g: ArcadeView; send: SendFn }) {
  return (
    <>
      <p className="text-muted">
        Check that each answer fits {g.category} and begins with {g.letter}. Tap
        an answer to reject or restore it. Accepted answers score once; unique
        answers score double.
      </p>
      <div className="flex flex-col gap-2">
        {g.review?.map((answer) => (
          <button
            key={answer.key}
            className={`btn flex items-center justify-between gap-3 ${answer.accepted ? "border-good/50" : "opacity-60"}`}
            aria-pressed={answer.accepted}
            onClick={() =>
              send({
                type: "judge",
                key: answer.key,
                accepted: !answer.accepted,
              })
            }
          >
            <strong className="min-w-0 break-words text-left">
              {answer.text}
            </strong>
            <span className="shrink-0 text-sm">
              {answer.accepted ? "✓ Accepted" : "✕ Rejected"} ·{" "}
              {answer.players.length}
            </span>
          </button>
        ))}
      </div>
    </>
  );
}
export function ArcadeSettings({
  hub,
  settings,
  sendHub,
}: {
  hub: HubView;
  settings: unknown;
  sendHub: SendFn;
}) {
  const s = settings as Settings,
    id = hub.selectedGame;
  const patch = (p: Partial<Settings>) =>
    sendHub({ type: "gameSettings", patch: p });
  return (
    <div className="flex flex-col gap-5">
      <Choice
        label="Rounds"
        value={s.rounds}
        options={[3, 5].map((value) => ({ value, label: String(value) }))}
        onChange={(rounds) => patch({ rounds })}
      />
      <Choice
        label="Round time"
        value={s.seconds}
        options={[30, 45, 60, 90, 120, 180].map((value) => ({
          value,
          label: value < 60 ? `${value}s` : `${value / 60} min`,
        }))}
        onChange={(seconds) => patch({ seconds })}
      />
      {["memorydash", "codebreak", "taptarget"].includes(id) && (
        <Choice
          label={id === "taptarget" ? "Target speed" : "Difficulty"}
          value={s.difficulty}
          options={[
            {
              value: "easy",
              label: id === "taptarget" ? "Comfortable" : "Easy",
            },
            { value: "standard", label: "Standard" },
            { value: "hard", label: id === "taptarget" ? "Fast" : "Hard" },
          ]}
          onChange={(difficulty) =>
            patch({ difficulty: difficulty as Settings["difficulty"] })
          }
        />
      )}
      <Choice
        label="After each reveal"
        value={s.autoNext}
        options={[
          { value: false, label: "Host starts next round" },
          { value: true, label: "Automatic countdown" },
        ]}
        onChange={(autoNext) => patch({ autoNext })}
      />
      {id === "wordrush" && (
        <Choice
          label="Words that score"
          value={s.uniqueWords}
          options={[
            { value: false, label: "Every word you find" },
            { value: true, label: "Only unique-to-you words" },
          ]}
          onChange={(uniqueWords) => patch({ uniqueWords })}
        />
      )}{" "}
      {id === "riskit" && (
        <fieldset>
          <legend className="mb-2 text-sm font-bold uppercase text-muted">
            Question packs
          </legend>
          <div className="flex flex-wrap gap-2">
            {PACKS.map((p) => (
              <button
                key={p.id}
                className="chip"
                aria-pressed={s.packs.includes(p.id)}
                onClick={() =>
                  patch({
                    packs: s.packs.includes(p.id)
                      ? s.packs.filter((x) => x !== p.id)
                      : [...s.packs, p.id],
                  })
                }
              >
                {p.icon} {p.name}
              </button>
            ))}
          </div>
        </fieldset>
      )}
    </div>
  );
}
export const arcadeSummary = (s: Settings) => [
  `${s.rounds} rounds`,
  `${s.seconds}s per round`,
  s.autoNext ? "Automatic next round" : "Host controls reveals",
];
