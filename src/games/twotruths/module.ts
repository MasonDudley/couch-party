// Two Truths & a Lie: everyone writes three statements about themselves, one a
// lie. One at a time, the room votes on which is the lie.

import {
  addPoints,
  clampText,
  GameError,
  leaders,
  noTimer,
  obj,
  pick,
  shuffle,
  startTimer,
  str,
  timerAction,
  timerExpired,
  type Scores,
  type Timer,
} from "@/lib/hub/kit";
import type { GameCtx, GameMeta, GameModule } from "@/lib/hub/module";
import type { Actor } from "@/lib/hub/types";

export interface Settings {
  writeSeconds: number;
  voteSeconds: number;
}

type Phase = "write" | "guess" | "reveal" | "recap";

interface Entry {
  statements: [string, string, string];
  lie: 0 | 1 | 2;
}

export interface State {
  settings: Settings;
  phase: Phase;
  phaseId: number;
  timer: Timer;
  entries: Record<string, Entry>;
  order: string[];
  turn: number;
  /** Display order for the current author: shown[i] = index into their statements. */
  shown: number[];
  /** Guesses for the current author, as display indexes. */
  votes: Record<string, number>;
  scores: Scores;
  history: {
    author: string;
    fooled: number;
    caught: number;
    lie: string;
    bestTruth: { text: string; votes: number } | null;
  }[];
}

export const DEFAULTS: Settings = { writeSeconds: 180, voteSeconds: 20 };
const MAX_STATEMENT = 100;

/**
 * Phones auto-submit completed statements as the clock runs out, so writing
 * stays open briefly past zero for last-second sends.
 */
export const WRITE_GRACE_MS = 3000;

function setPhase(s: State, phase: Phase, ms: number | null, now: number) {
  s.phase = phase;
  s.phaseId++;
  s.timer = ms === null ? noTimer() : startTimer(ms, now);
}

function requireHost(ctx: GameCtx, actor: Actor) {
  if (!ctx.isHost(actor))
    throw new GameError("Only the host can do that.", 403);
}

const author = (s: State) => s.order[s.turn];
const voters = (s: State, ctx: GameCtx) =>
  ctx.players.map((p) => p.id).filter((id) => id !== author(s));

function beginGuessing(s: State, ctx: GameCtx) {
  s.order = shuffle(
    Object.keys(s.entries).filter((id) => ctx.players.some((p) => p.id === id)),
    ctx.rand,
  );
  if (s.order.length === 0)
    throw new GameError("Nobody has finished writing yet.");
  s.turn = -1;
  nextTurn(s, ctx);
}

function nextTurn(s: State, ctx: GameCtx) {
  s.turn++;
  if (s.turn >= s.order.length) return setPhase(s, "recap", null, ctx.now);
  s.shown = shuffle([0, 1, 2], ctx.rand);
  s.votes = {};
  setPhase(s, "guess", s.settings.voteSeconds * 1000, ctx.now);
}

function revealTurn(s: State, ctx: GameCtx) {
  const a = author(s);
  const entry = s.entries[a];
  const lieShown = s.shown.indexOf(entry.lie);
  let fooled = 0;
  let caught = 0;
  for (const [id, guess] of Object.entries(s.votes)) {
    if (guess === lieShown) {
      caught++;
      addPoints(s.scores, id, 1);
    } else fooled++;
  }
  addPoints(s.scores, a, fooled);
  // The truth the most people mistook for the lie.
  const counts = [0, 1, 2].map(
    (i) => Object.values(s.votes).filter((v) => v === i).length,
  );
  const truthIdx = [0, 1, 2]
    .filter((i) => i !== lieShown)
    .sort((x, y) => counts[y] - counts[x])[0];
  s.history.push({
    author: a,
    fooled,
    caught,
    lie: entry.statements[entry.lie],
    bestTruth:
      counts[truthIdx] > 0
        ? { text: entry.statements[s.shown[truthIdx]], votes: counts[truthIdx] }
        : null,
  });
  setPhase(s, "reveal", null, ctx.now);
}

function buildView(s: State, viewerId: string | null, ctx: GameCtx) {
  const a = s.phase === "guess" || s.phase === "reveal" ? author(s) : null;
  const entry = a ? s.entries[a] : null;
  const revealed = s.phase === "reveal";
  const lieShown = entry ? s.shown.indexOf(entry.lie) : -1;
  const statements = entry ? s.shown.map((i) => entry.statements[i]) : null;
  const tally = statements
    ? [0, 1, 2].map((i) => Object.values(s.votes).filter((v) => v === i).length)
    : null;
  const writers = Object.keys(s.entries);
  const meta: GameMeta = {
    stageKey: `${s.phase}:${s.turn}:${s.phaseId}`,
    mood:
      s.phase === "write"
        ? "lobby"
        : s.phase === "guess"
          ? "vote"
          : s.phase === "reveal"
            ? "reveal"
            : "recap",
    cue:
      s.phase === "guess"
        ? "truth"
        : s.phase === "reveal"
          ? "truth"
          : s.phase === "recap"
            ? "fanfare"
            : null,
    endsAt: s.timer.endsAt,
    pausedMs: s.timer.pausedMs,
    timerTotal:
      s.phase === "write" || s.phase === "guess" ? s.timer.total : null,
    doneIds:
      s.phase === "write"
        ? writers
        : s.phase === "guess"
          ? Object.keys(s.votes)
          : null,
    scores: s.phase === "write" ? null : s.scores,
    badge: a ? `Player ${s.turn + 1} of ${s.order.length}` : undefined,
    hideStrip: s.phase === "reveal" || s.phase === "write",
    hostCue:
      s.phase === "reveal"
        ? s.turn >= s.order.length - 1
          ? "show the final scores"
          : "show the next player"
        : undefined,
  };
  const mine = viewerId ? s.entries[viewerId] : undefined;
  return {
    meta,
    phase: s.phase,
    phaseId: s.phaseId,
    settings: s.settings,
    written: writers.length,
    total: ctx.players.length,
    turn: s.turn + 1,
    turns: s.order.length,
    author: a,
    statements,
    voted: Object.keys(s.votes).length,
    voters: a ? voters(s, ctx).length : 0,
    // Only after the reveal: which one was the lie and how people voted.
    lie: revealed ? lieShown : null,
    tally: revealed ? tally : null,
    votesBy: revealed ? s.votes : null,
    scores: s.scores,
    history: s.phase === "recap" ? s.history : null,
    me: viewerId
      ? {
          entry: mine ? { statements: mine.statements, lie: mine.lie } : null,
          isAuthor: viewerId === a,
          vote: s.votes[viewerId] ?? null,
          caught: revealed && s.votes[viewerId] === lieShown,
          gained: revealed
            ? viewerId === a
              ? Object.values(s.votes).filter((v) => v !== lieShown).length
              : s.votes[viewerId] === lieShown
                ? 1
                : 0
            : 0,
        }
      : null,
  };
}

export type TwoTruthsView = ReturnType<typeof buildView>;

export const twoTruths: GameModule<State, Settings> = {
  id: "twotruths",
  minPlayers: 3,
  defaultSettings: DEFAULTS,
  patchSettings(current, patch) {
    const p = { ...current, ...obj(patch) };
    return {
      writeSeconds: pick(
        Number(p.writeSeconds),
        [120, 180, 300] as const,
        DEFAULTS.writeSeconds,
      ),
      voteSeconds: pick(
        Number(p.voteSeconds),
        [15, 20, 30] as const,
        DEFAULTS.voteSeconds,
      ),
    };
  },
  start(settings, ctx) {
    const s: State = {
      settings,
      phase: "write",
      phaseId: 0,
      timer: noTimer(),
      entries: {},
      order: [],
      turn: -1,
      shown: [0, 1, 2],
      votes: {},
      scores: Object.fromEntries(ctx.players.map((p) => [p.id, 0])),
      history: [],
    };
    setPhase(s, "write", settings.writeSeconds * 1000, ctx.now);
    return s;
  },
  apply(s, actor, raw, ctx) {
    const a = obj(raw);
    // Entries stay editable throughout the writing phase.
    if (a.type !== "write" && a.phaseId !== undefined && Number(a.phaseId) !== s.phaseId)
      throw new GameError("That turn has moved on.", 409);
    if (["pause", "resume", "addTime"].includes(str(a.type))) {
      requireHost(ctx, actor);
      timerAction(s.timer, a, ctx.now);
      return;
    }
    switch (a.type) {
      case "write": {
        if (actor.kind !== "player") throw new GameError("Players only.", 403);
        if (s.phase !== "write")
          throw new GameError("Writing time is over.", 409);
        if (
          Object.keys(s.entries).length > 0 &&
          timerExpired(s.timer, (ctx.receivedAt ?? ctx.now) - WRITE_GRACE_MS)
        )
          throw new GameError("Writing time is over.", 409);
        const list = Array.isArray(a.statements) ? a.statements : [];
        const statements = [0, 1, 2].map((i) =>
          clampText(list[i], MAX_STATEMENT),
        ) as [string, string, string];
        if (statements.some((t) => !t))
          throw new GameError("Write all three statements.");
        const lie = a.lie;
        if (lie !== 0 && lie !== 1 && lie !== 2)
          throw new GameError("Mark which one is the lie.");
        s.entries[actor.id] = { statements, lie };
        s.scores[actor.id] ??= 0;
        return;
      }
      case "vote": {
        if (actor.kind !== "player") throw new GameError("Players only.", 403);
        if (s.phase !== "guess" || Number(a.phaseId) !== s.phaseId)
          throw new GameError("Voting is closed.", 409);
        if (actor.id === author(s))
          throw new GameError("You can't vote on your own statements.", 403);
        const choice = a.choice;
        if (typeof choice !== "number" || ![0, 1, 2].includes(choice))
          throw new GameError("Pick one.");
        s.votes[actor.id] = choice;
        s.scores[actor.id] ??= 0;
        return;
      }
      case "advance": {
        requireHost(ctx, actor);
        if (Number(a.phaseId) !== s.phaseId) return;
        if (s.phase === "write") return beginGuessing(s, ctx);
        if (s.phase === "guess") return revealTurn(s, ctx);
        if (s.phase === "reveal") return nextTurn(s, ctx);
        return;
      }
      default:
        throw new GameError("Unknown action.");
    }
  },
  maintain(s, ctx) {
    if (s.timer.pausedMs !== null) return; // a paused step waits for the host
    if (s.phase === "write") {
      const active = ctx.players
        .filter((p) => ctx.connected(p.id))
        .map((p) => p.id);
      const allDone = active.length > 0 && active.every((id) => s.entries[id]);
      const expired = timerExpired(s.timer, ctx.now - WRITE_GRACE_MS);
      if ((expired || allDone) && Object.keys(s.entries).length > 0)
        beginGuessing(s, ctx);
      else if (expired && ctx.players.some((p) => ctx.connected(p.id)))
        s.timer = startTimer(60_000, ctx.now); // extend this same writing phase
    } else if (s.phase === "guess") {
      const eligible = voters(s, ctx);
      const active = eligible.filter((id) => ctx.connected(id));
      const allVoted =
        eligible.length === 0 || (active.length > 0 && active.every((id) => id in s.votes));
      if (timerExpired(s.timer, ctx.now) || allVoted) revealTurn(s, ctx);
    }
  },
  end(s, ctx) {
    setPhase(s, "recap", null, ctx.now);
  },
  finished: (s) => s.phase === "recap",
  winners: (s) => leaders(s.scores),
  onPlayerRemoved(s, id, ctx) {
    delete s.votes[id];
    delete s.scores[id];
    delete s.entries[id];
    // If the removed player was on the spot, move on.
    if ((s.phase === "guess" || s.phase === "reveal") && author(s) === id) {
      s.order.splice(s.turn, 1);
      s.turn--;
      nextTurn(s, ctx);
    } else {
      const idx = s.order.indexOf(id);
      if (idx >= 0) {
        s.order.splice(idx, 1);
        if (idx < s.turn) s.turn--;
      }
    }
  },
  view: buildView,
};
