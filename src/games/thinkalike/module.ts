// Think Alike: everyone answers the same question; matching the most popular
// answer scores. The lone odd answer gets the black sheep (you can't win holding it).

import {
  addPoints,
  clampText,
  GameError,
  leaders,
  noTimer,
  normalizeAnswer,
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
import { PROMPTS } from "./prompts";

export interface Settings {
  rounds: number;
  seconds: number;
  /** First to this many points wins (0 = play every round). */
  target: number;
  sheep: boolean;
}

export interface Group {
  key: string;
  label: string;
  members: string[];
}

type Phase = "answer" | "group" | "reveal" | "recap";

export interface State {
  settings: Settings;
  phase: Phase;
  phaseId: number;
  timer: Timer;
  round: number;
  prompts: string[];
  prompt: string;
  participants: string[];
  answers: Record<string, string>;
  groups: Group[];
  result: null | {
    herd: string | null;
    gains: Record<string, number>;
    sheepTo: string | null;
  };
  scores: Scores;
  sheep: string | null;
  history: { prompt: string; herdSize: number; groups: number }[];
}

export const DEFAULTS: Settings = {
  rounds: 8,
  seconds: 45,
  target: 8,
  sheep: true,
};
const MAX_ANSWER = 40;

/**
 * Phones auto-submit whatever is typed as the clock runs out, so the answer
 * phase stays open briefly past zero for last-second sends.
 */
export const ANSWER_GRACE_MS = 3000;

function setPhase(s: State, phase: Phase, ms: number | null, now: number) {
  s.phase = phase;
  s.phaseId++;
  s.timer = ms === null ? noTimer() : startTimer(ms, now);
}

function requireHost(ctx: GameCtx, actor: Actor) {
  if (!ctx.isHost(actor))
    throw new GameError("Only the host can do that.", 403);
}

function startRound(s: State, ctx: GameCtx) {
  s.round++;
  s.prompt = s.prompts.shift() ?? "Name something that's fun";
  s.participants = ctx.players.map((p) => p.id);
  s.answers = {};
  s.groups = [];
  s.result = null;
  for (const id of s.participants) s.scores[id] ??= 0;
  setPhase(s, "answer", s.settings.seconds * 1000, ctx.now);
}

/** Group answers that normalize to the same text. Label = the most common spelling. */
export function groupAnswers(answers: Record<string, string>): Group[] {
  const map = new Map<string, Group & { spellings: Record<string, number> }>();
  for (const [id, raw] of Object.entries(answers)) {
    const key = normalizeAnswer(raw) || raw.toLowerCase();
    const g = map.get(key) ?? { key, label: raw, members: [], spellings: {} };
    g.members.push(id);
    g.spellings[raw] = (g.spellings[raw] ?? 0) + 1;
    map.set(key, g);
  }
  return [...map.values()]
    .map(({ spellings, ...g }) => ({
      ...g,
      label: Object.entries(spellings).sort((a, b) => b[1] - a[1])[0][0],
    }))
    .sort((a, b) => b.members.length - a.members.length);
}

/** The herd is the single biggest group with 2+ people; ties mean no herd. */
export function score(groups: Group[], sheepOn: boolean) {
  const sorted = [...groups].sort(
    (a, b) => b.members.length - a.members.length,
  );
  const top = sorted[0];
  const herd =
    top &&
    top.members.length >= 2 &&
    (sorted[1]?.members.length ?? 0) < top.members.length
      ? top
      : null;
  const gains: Record<string, number> = {};
  if (herd) for (const id of herd.members) gains[id] = 1;
  const singles = groups.filter((g) => g.members.length === 1);
  const sheepTo =
    sheepOn && singles.length === 1 ? singles[0].members[0] : null;
  return { herd: herd?.key ?? null, gains, sheepTo };
}

function closeAnswers(s: State, ctx: GameCtx) {
  s.groups = groupAnswers(s.answers);
  // Nothing to merge with fewer than two answers.
  if (s.groups.length <= 1) return reveal(s, ctx);
  setPhase(s, "group", null, ctx.now);
}

function reveal(s: State, ctx: GameCtx) {
  s.result = score(s.groups, s.settings.sheep);
  for (const [id, n] of Object.entries(s.result.gains))
    addPoints(s.scores, id, n);
  if (s.result.sheepTo) s.sheep = s.result.sheepTo;
  const herd = s.groups.find((g) => g.key === s.result!.herd);
  s.history.push({
    prompt: s.prompt,
    herdSize: herd?.members.length ?? 0,
    groups: s.groups.length,
  });
  setPhase(s, "reveal", null, ctx.now);
}

function someoneWon(s: State) {
  if (!s.settings.target) return false;
  return Object.entries(s.scores).some(
    ([id, n]) => n >= s.settings.target && id !== s.sheep,
  );
}

function next(s: State, ctx: GameCtx) {
  if (someoneWon(s) || s.round >= s.settings.rounds || s.prompts.length === 0)
    return setPhase(s, "recap", null, ctx.now);
  startRound(s, ctx);
}

function buildView(s: State, viewerId: string | null, ctx: GameCtx) {
  const isHost = viewerId !== null && viewerId === ctx.hostId;
  const showGroups =
    s.phase === "reveal" ||
    s.phase === "recap" ||
    (s.phase === "group" && isHost);
  const herd = s.result?.herd ?? null;
  const meta: GameMeta = {
    stageKey: `${s.phase}:${s.round}`,
    mood:
      s.phase === "reveal" ? "reveal" : s.phase === "recap" ? "recap" : "vote",
    cue:
      s.phase === "answer"
        ? "herd"
        : s.phase === "reveal"
          ? herd
            ? "sting"
            : "thud"
          : s.phase === "recap"
            ? "fanfare"
            : null,
    endsAt: s.timer.endsAt,
    pausedMs: s.timer.pausedMs,
    timerTotal: s.phase === "answer" ? s.timer.total : null,
    doneIds: s.phase === "answer" ? Object.keys(s.answers) : null,
    scores: s.scores,
    badge:
      s.phase === "recap"
        ? undefined
        : `Round ${s.round} of ${s.settings.rounds}`,
    hideStrip: s.phase === "reveal" || s.phase === "answer",
    hostCue: s.phase === "group" ? "reveal the herd" : undefined,
  };
  return {
    meta,
    phase: s.phase,
    phaseId: s.phaseId,
    round: s.round,
    settings: s.settings,
    prompt: s.prompt,
    answered: Object.keys(s.answers).length,
    total: s.participants.length,
    groups: showGroups
      ? s.groups.map((g) => ({ ...g, herd: g.key === herd }))
      : null,
    gains: s.result?.gains ?? null,
    sheepTo: s.result?.sheepTo ?? null,
    sheep: s.settings.sheep ? s.sheep : null,
    scores: s.scores,
    winnerIds:
      s.phase === "recap"
        ? leaders(
            Object.fromEntries(
              Object.entries(s.scores).filter(
                ([id]) => !(s.settings.sheep && id === s.sheep),
              ),
            ),
          )
        : undefined,
    history: s.phase === "recap" ? s.history : null,
    me: viewerId
      ? {
          answer: s.answers[viewerId] ?? null,
          canAnswer: s.participants.includes(viewerId),
          gained: s.result?.gains[viewerId] ?? 0,
          inHerd: Boolean(
            herd &&
              s.groups.find((g) => g.key === herd)?.members.includes(viewerId),
          ),
        }
      : null,
  };
}

export const thinkAlike: GameModule<State, Settings> = {
  id: "thinkalike",
  minPlayers: 3,
  defaultSettings: DEFAULTS,
  patchSettings(current, patch) {
    const p = { ...current, ...obj(patch) };
    return {
      rounds: pick(Number(p.rounds), [5, 8, 10, 15] as const, DEFAULTS.rounds),
      seconds: pick(Number(p.seconds), [30, 45, 60] as const, DEFAULTS.seconds),
      target: pick(Number(p.target), [0, 5, 8, 10] as const, DEFAULTS.target),
      sheep: p.sheep === undefined ? DEFAULTS.sheep : Boolean(p.sheep),
    };
  },
  start(settings, ctx) {
    const s: State = {
      settings,
      phase: "answer",
      phaseId: 0,
      timer: noTimer(),
      round: 0,
      prompts: shuffle(PROMPTS, ctx.rand),
      prompt: "",
      participants: [],
      answers: {},
      groups: [],
      result: null,
      scores: Object.fromEntries(ctx.players.map((p) => [p.id, 0])),
      sheep: null,
      history: [],
    };
    startRound(s, ctx);
    return s;
  },
  apply(s, actor, raw, ctx) {
    const a = obj(raw);
    if (a.phaseId !== undefined && Number(a.phaseId) !== s.phaseId)
      throw new GameError("That round has moved on.", 409);
    if (["pause", "resume", "addTime"].includes(str(a.type))) {
      requireHost(ctx, actor);
      timerAction(s.timer, a, ctx.now);
      return;
    }
    switch (a.type) {
      case "answer": {
        if (actor.kind !== "player") throw new GameError("Players only.", 403);
        if (s.phase !== "answer")
          throw new GameError("Answers are closed.", 409);
        if (
          Object.keys(s.answers).length > 0 &&
          timerExpired(s.timer, (ctx.receivedAt ?? ctx.now) - ANSWER_GRACE_MS)
        )
          throw new GameError("Answers are closed.", 409);
        if (!s.participants.includes(actor.id))
          throw new GameError("You'll join in next round.", 409);
        const text = clampText(a.text, MAX_ANSWER);
        if (!text) throw new GameError("Type an answer.");
        s.answers[actor.id] = text;
        return;
      }
      case "merge": {
        requireHost(ctx, actor);
        if (s.phase !== "group") return;
        const from = s.groups.find((g) => g.key === str(a.from));
        const to = s.groups.find((g) => g.key === str(a.to));
        if (!from || !to || from === to) return;
        to.members.push(...from.members);
        s.groups = s.groups
          .filter((g) => g !== from)
          .sort((x, y) => y.members.length - x.members.length);
        return;
      }
      case "split": {
        // Undo a merge: everyone in the group goes back to their own spelling.
        requireHost(ctx, actor);
        if (s.phase !== "group") return;
        const g = s.groups.find((x) => x.key === str(a.key));
        if (!g || g.members.length < 2) return;
        const regrouped = groupAnswers(
          Object.fromEntries(g.members.map((id) => [id, s.answers[id]])),
        );
        s.groups = [...s.groups.filter((x) => x !== g), ...regrouped].sort(
          (x, y) => y.members.length - x.members.length,
        );
        return;
      }
      case "advance": {
        requireHost(ctx, actor);
        if (Number(a.phaseId) !== s.phaseId) return; // stale double-tap
        if (s.phase === "answer") {
          if (Object.keys(s.answers).length === 0)
            throw new GameError("Nobody has answered yet.");
          return closeAnswers(s, ctx);
        }
        if (s.phase === "group") return reveal(s, ctx);
        if (s.phase === "reveal") return next(s, ctx);
        return;
      }
      default:
        throw new GameError("Unknown action.");
    }
  },
  maintain(s, ctx) {
    if (s.phase !== "answer" || s.timer.pausedMs !== null) return;
    const active = s.participants.filter((id) => ctx.connected(id));
    const answered = Object.keys(s.answers).length;
    if (
      timerExpired(s.timer, ctx.now - ANSWER_GRACE_MS) ||
      (answered > 0 && active.every((id) => s.answers[id]))
    ) {
      if (answered === 0) {
        // Nobody answered: try again, but not in an empty room (that would
        // rewrite the room every round forever and it would never expire).
        if (!ctx.players.some((p) => ctx.connected(p.id))) return;
        return setPhase(s, "answer", s.settings.seconds * 1000, ctx.now);
      }
      closeAnswers(s, ctx);
    }
  },
  end(s, ctx) {
    setPhase(s, "recap", null, ctx.now);
  },
  finished: (s) => s.phase === "recap",
  winners(s) {
    // You can't win while holding the black sheep.
    const eligible = Object.fromEntries(
      Object.entries(s.scores).filter(
        ([id]) => !(s.settings.sheep && id === s.sheep),
      ),
    );
    return leaders(eligible);
  },
  onPlayerRemoved(s, id, ctx) {
    s.participants = s.participants.filter((p) => p !== id);
    delete s.answers[id];
    delete s.scores[id];
    for (const g of s.groups) g.members = g.members.filter((m) => m !== id);
    s.groups = s.groups.filter((g) => g.members.length > 0);
    if (s.sheep === id) s.sheep = null;
    if (s.phase === "group" && s.groups.length <= 1) reveal(s, ctx);
  },
  view: buildView,
};

export type ThinkView = ReturnType<typeof buildView>;
