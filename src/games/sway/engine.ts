// Sway's rules. Pure apart from mutating the state draft it is given.

import { BUILTIN_CARDS } from "@/content";
import { clampText, GameError, noTimer, num, obj, pick, shuffle, startTimer, str, timerAction, timerExpired } from "@/lib/hub/kit";
import type { GameCtx } from "@/lib/hub/module";
import type { Actor } from "@/lib/hub/types";
import type { Card, Heat, KeepState, Phase, RoundResult, Settings, Side, Stats, Submission, SwayAction, SwayState } from "./types";

export const SPLIT_MS = 7_000;
export const KEEP_MS = 20_000;

export const TIMER_PRESETS = {
  quick: { opening: 10, discussion: 60, final: 10 },
  standard: { opening: 15, discussion: 90, final: 15 },
  long: { opening: 20, discussion: 150, final: 20 },
} as const;

export const LIMITS = { statement: 140, side: 60, context: 160, topic: 60 };

export const DEFAULT_SETTINGS: Settings = {
  mode: "classic",
  decks: ["hottakes"],
  maxHeat: 2,
  rounds: 5,
  timerPreset: "standard",
  crowd: { cardsPerPlayer: 2, format: "any", pool: "mixed", topic: "" },
  useHouseDeck: false,
  keepThreshold: "sixty",
  authorReveal: "end",
  skipThreshold: 0,
};

// ---------------------------------------------------------------------------
// Helpers

function interleave<T>(first: T[], second: T[]): T[] {
  const out: T[] = [];
  for (let i = 0; i < Math.max(first.length, second.length); i++) {
    if (i < first.length) out.push(first[i]);
    if (i < second.length) out.push(second[i]);
  }
  return out;
}

function clampHeat(value: unknown, fallback: Heat = 1): Heat {
  const n = Number(value);
  return n === 1 || n === 2 || n === 3 ? n : fallback;
}

function setPhase(state: SwayState, phase: Phase, now: number, durationMs: number | null) {
  state.phase = phase;
  state.phaseId += 1;
  state.timer = startTimer(durationMs, now);
}

function timers(state: SwayState) {
  return TIMER_PRESETS[state.settings.timerPreset] ?? TIMER_PRESETS.standard;
}

export function statsFor(state: SwayState, id: string): Stats {
  return (state.stats[id] ??= { score: 0, persuasion: 0, openness: 0 });
}

function voters(state: SwayState, ctx: GameCtx): string[] {
  return (state.round?.participants ?? []).filter((id) => ctx.connected(id));
}

export function skipThreshold(state: SwayState, ctx: GameCtx) {
  if (state.settings.skipThreshold > 0) return state.settings.skipThreshold;
  const active = voters(state, ctx).length || state.round?.participants.length || 0;
  return active <= 3 ? 1 : 2;
}

function requireHost(ctx: GameCtx, actor: Actor) {
  if (!ctx.isHost(actor)) throw new GameError("Only the host can do that.", 403);
}

function requirePlayer(actor: Actor): string {
  if (actor.kind !== "player") throw new GameError("Players only.", 403);
  return actor.id;
}

// ---------------------------------------------------------------------------
// Start and deck building

export function startSway(settings: Settings, ctx: GameCtx): SwayState {
  const state: SwayState = {
    settings,
    phase: "submit",
    phaseId: 1,
    timer: noTimer(),
    stats: {},
    submissions: [],
    queue: [],
    totalRounds: 0,
    round: null,
    history: [],
    keptCards: [],
  };
  if (settings.mode !== "crowd") beginGame(state, ctx);
  return state;
}

export function buildQueue(state: SwayState, houseCards: Card[], rand: () => number = Math.random): Card[] {
  const s = state.settings;
  const heatOk = (c: Card) => c.heat <= s.maxHeat;
  const builtin = shuffle(BUILTIN_CARDS.filter((c) => s.decks.includes(c.deck) && heatOk(c)), rand);
  // Approved crowd submissions were already vetted by the host during review,
  // so don't drop them if their heat tag exceeds the built-in deck filter.
  const custom = state.submissions
    .filter((sub) => sub.status === "approved")
    .map((sub) => sub.card);
  const house = s.mode === "house" || s.useHouseDeck ? houseCards.filter(heatOk) : [];

  if (s.mode === "crowd") {
    const own = shuffle([...custom, ...house], rand);
    return s.crowd.pool === "custom" ? own : interleave(own, builtin);
  }
  if (s.mode === "house") return interleave(shuffle(house, rand), builtin);
  return house.length ? interleave(shuffle(house, rand), builtin) : builtin;
}

function beginGame(state: SwayState, ctx: GameCtx) {
  const house = ctx.houseCards.map((c) => ({ ...c, source: "house" as const }));
  const queue = buildQueue(state, house, ctx.rand);
  if (queue.length === 0) {
    throw new GameError("No cards match these settings. Add decks, raise the heat, or approve more cards.");
  }
  // Drop rejected and duplicate submissions now that review is over.
  state.submissions = state.submissions.filter((s) => s.status === "approved");
  state.queue = queue;
  // "Every card" in a mixed Crowd game means every room-made card, alternated
  // with an equal number of built-ins, rather than the entire built-in library.
  const own = queue.filter((c) => c.source !== "builtin").length;
  const all = state.settings.mode === "crowd" && state.settings.crowd.pool === "mixed" ? Math.min(queue.length, own * 2) : queue.length;
  state.totalRounds = state.settings.rounds === 0 ? all : Math.min(state.settings.rounds, queue.length);
  // Keep only what a set-length game can reach (skipped cards are replaced from
  // the spares); the room row is rewritten on every vote.
  if (state.settings.rounds > 0) state.queue = queue.slice(0, state.totalRounds + 20);
  state.history = [];
  startNextCard(state, ctx);
}

function playedRounds(state: SwayState) {
  return state.history.filter((h) => !h.skipped).length;
}

function startNextCard(state: SwayState, ctx: GameCtx) {
  const card = state.queue.shift();
  if (!card || playedRounds(state) >= state.totalRounds) {
    finishSway(state, ctx);
    return;
  }
  state.round = {
    number: playedRounds(state) + 1,
    card,
    openingVotes: {},
    finalVotes: {},
    participants: ctx.players.map((p) => p.id),
    skipRequests: [],
    reports: [],
    result: null,
    keep: null,
  };
  for (const p of ctx.players) statsFor(state, p.id);
  setPhase(state, "opening_vote", ctx.now, timers(state).opening * 1000);
}

export function finishSway(state: SwayState, ctx: GameCtx) {
  flushKeep(state, ctx);
  state.round = null;
  state.queue = [];
  setPhase(state, "recap", ctx.now, null);
}

// ---------------------------------------------------------------------------
// Round flow

export function computeResult(opening: Record<string, Side>, final: Record<string, Side>): RoundResult {
  const awards: RoundResult["awards"] = {};
  let movedToA = 0;
  let movedToB = 0;
  const finalSides: Record<string, Side> = {};
  for (const [id, side] of Object.entries(opening)) {
    const to = final[id] ?? side; // no final vote means they stayed put
    finalSides[id] = to;
    if (to !== side) {
      if (to === "A") movedToA++;
      else movedToB++;
    }
  }
  for (const [id, side] of Object.entries(opening)) {
    const to = finalSides[id];
    if (to !== side) {
      awards[id] = { persuasion: 0, openness: 1 };
    } else {
      const gained = side === "A" ? movedToA : movedToB;
      if (gained > 0) awards[id] = { persuasion: gained, openness: 0 };
    }
  }
  const count = (votes: Record<string, Side>, s: Side) => Object.values(votes).filter((v) => v === s).length;
  // Final totals include anyone who only voted in the final round.
  const allFinal: Record<string, Side> = { ...final, ...finalSides };
  return {
    openingA: count(opening, "A"),
    openingB: count(opening, "B"),
    finalA: count(allFinal, "A"),
    finalB: count(allFinal, "B"),
    movedToA,
    movedToB,
    awards,
  };
}

const closeOpening = (state: SwayState, now: number) => setPhase(state, "split", now, SPLIT_MS);
const startDiscussion = (state: SwayState, now: number) => setPhase(state, "discussion", now, timers(state).discussion * 1000);
const startFinalVote = (state: SwayState, now: number) => setPhase(state, "final_vote", now, timers(state).final * 1000);

function closeFinal(state: SwayState, now: number) {
  const round = state.round!;
  const result = computeResult(round.openingVotes, round.finalVotes);
  round.result = result;
  for (const [id, award] of Object.entries(result.awards)) {
    const s = statsFor(state, id);
    s.persuasion += award.persuasion;
    s.openness += award.openness;
    s.score += award.persuasion + award.openness;
  }
  state.history.push({ number: round.number, card: round.card, result, skipped: false, keep: null });
  setPhase(state, "result", now, null);
}

function leaveResult(state: SwayState, ctx: GameCtx) {
  const round = state.round!;
  if (round.card.source === "custom") {
    const eligible = round.participants.filter(
      (id) => (state.settings.authorReveal === "never" || id !== round.card.authorId) && ctx.players.some((p) => p.id === id),
    );
    if (eligible.some((id) => ctx.connected(id)) || state.settings.keepThreshold === "host") {
      round.keep = { votes: {}, eligible, resolved: false, kept: null, yes: 0, no: 0 };
      setPhase(state, "keep", ctx.now, state.settings.keepThreshold === "host" ? null : KEEP_MS);
      return;
    }
  }
  startNextCard(state, ctx);
}

export function keepPasses(keep: Pick<KeepState, "yes" | "no">, threshold: Settings["keepThreshold"]) {
  const total = keep.yes + keep.no;
  if (total === 0) return false;
  if (threshold === "majority") return keep.yes / total > 0.5;
  if (threshold === "unanimous") return keep.no === 0;
  return keep.yes / total >= 0.6;
}

function resolveKeep(state: SwayState, hostDecision?: boolean) {
  const keep = state.round!.keep!;
  keep.yes = Object.values(keep.votes).filter(Boolean).length;
  keep.no = Object.values(keep.votes).filter((v) => !v).length;
  keep.kept = hostDecision ?? keepPasses(keep, state.settings.keepThreshold);
  keep.resolved = true;
  const last = state.history[state.history.length - 1];
  if (last && last.card.id === state.round!.card.id) last.keep = { yes: keep.yes, no: keep.no, kept: keep.kept };
  state.timer = noTimer();
  state.phaseId += 1;
}

/** Commit a kept card to the house deck (once the host has had a chance to veto). */
function flushKeep(state: SwayState, ctx: GameCtx) {
  const round = state.round;
  if (!round?.keep?.resolved || !round.keep.kept) return;
  if (state.keptCards.some((c) => c.id === round.card.id)) return;
  const card: Card = { ...round.card };
  state.keptCards.push(card);
  ctx.saveHouse([
    {
      id: card.id,
      deck: card.deck,
      format: card.format,
      text: card.text,
      sideA: card.sideA,
      sideB: card.sideB,
      context: card.context,
      heat: card.heat,
    },
  ]);
}

function skipCard(state: SwayState, ctx: GameCtx) {
  const round = state.round;
  if (!round) return;
  state.history.push({ number: round.number, card: round.card, result: null, skipped: true, keep: null });
  startNextCard(state, ctx);
}

function advanceOnTimeout(state: SwayState, ctx: GameCtx) {
  switch (state.phase) {
    case "opening_vote":
      return closeOpening(state, ctx.now);
    case "split":
      return startDiscussion(state, ctx.now);
    case "discussion":
      return startFinalVote(state, ctx.now);
    case "final_vote":
      return closeFinal(state, ctx.now);
    case "keep":
      if (!state.round?.keep?.resolved) return resolveKeep(state);
      return;
  }
}

export function maintainSway(state: SwayState, ctx: GameCtx) {
  if (timerExpired(state.timer, ctx.now)) advanceOnTimeout(state, ctx);
  else checkComplete(state, ctx);
}

function checkComplete(state: SwayState, ctx: GameCtx) {
  const round = state.round;
  // A paused step waits for the host even once everyone has voted.
  if (!round || state.timer.pausedMs !== null) return;
  const active = voters(state, ctx);
  if (state.phase === "opening_vote" || state.phase === "final_vote") {
    const votes = state.phase === "opening_vote" ? round.openingVotes : round.finalVotes;
    const voted = round.participants.filter((id) => votes[id]);
    if (voted.length > 0 && active.every((id) => votes[id])) {
      if (state.phase === "opening_vote") closeOpening(state, ctx.now);
      else closeFinal(state, ctx.now);
    }
  } else if (state.phase === "keep" && round.keep && !round.keep.resolved && state.settings.keepThreshold !== "host") {
    const eligible = round.keep.eligible.filter((id) => active.includes(id));
    if (round.keep.eligible.length === 0 || (eligible.length > 0 && eligible.every((id) => id in round.keep!.votes))) {
      resolveKeep(state);
    }
  }
}

// ---------------------------------------------------------------------------
// Actions

/** Untrusted JSON → a well-formed Sway action. */
export function parseSwayAction(raw: unknown): SwayAction {
  const b = obj(raw);
  const phaseId = num(b.phaseId);
  switch (b.type) {
    case "submit": {
      const c = obj(b.card);
      const id = str(b.id).slice(0, 32);
      if (!id) throw new GameError("Missing submission id.");
      return {
        type: "submit",
        id,
        card: {
          format: c.format === "versus" ? "versus" : "position",
          text: str(c.text),
          sideA: str(c.sideA),
          sideB: str(c.sideB),
          context: str(c.context),
          heat: num(c.heat) as Heat,
        },
      };
    }
    case "unsubmit":
      return { type: "unsubmit", id: str(b.id) };
    case "beginReview":
    case "finishReview":
    case "vote":
    case "advance":
    case "skip":
      if (b.type === "vote") return { type: "vote", phaseId, side: b.side === "B" ? "B" : "A" };
      return { type: b.type, phaseId } as SwayAction;
    case "review": {
      const e = b.edits ? obj(b.edits) : null;
      let edits: Partial<Card> | undefined;
      if (e) {
        edits = {};
        if (e.format === "versus" || e.format === "position") edits.format = e.format;
        for (const k of ["text", "sideA", "sideB", "context"] as const) if (typeof e[k] === "string") edits[k] = e[k] as string;
        if ([1, 2, 3].includes(num(e.heat))) edits.heat = num(e.heat) as Heat;
      }
      return { type: "review", id: str(b.id), status: str(b.status) as Submission["status"], edits };
    }
    case "pause":
    case "resume":
    case "requestSkip":
    case "report":
      return { type: b.type } as SwayAction;
    case "addTime":
      return { type: "addTime", seconds: num(b.seconds) || 30 };
    case "keepVote":
      return { type: "keepVote", keep: b.keep === true };
    case "hostKeep":
      return { type: "hostKeep", keep: b.keep === true, phaseId: b.phaseId === undefined ? undefined : phaseId };
    default:
      throw new GameError("Unknown action.");
  }
}

export function applySway(state: SwayState, actor: Actor, action: SwayAction, ctx: GameCtx) {
  const now = ctx.now;
  const round = state.round;

  switch (action.type) {
    case "submit": {
      const id = requirePlayer(actor);
      if (state.phase !== "submit") throw new GameError("Card submissions are closed.");
      if (state.submissions.some((s) => s.id === action.id)) return; // duplicate request
      const mine = state.submissions.filter((s) => s.authorId === id);
      if (mine.length >= state.settings.crowd.cardsPerPlayer) throw new GameError("You've already submitted all your cards.");
      const allowed = state.settings.crowd.format;
      const format = allowed === "any" ? action.card.format : allowed;
      const card = cleanCard(
        { ...action.card, format, heat: clampHeat(action.card.heat, 1) },
        { id: `cus-${action.id}`, deck: "custom", source: "custom", authorId: id },
      );
      state.submissions.push({ id: action.id, authorId: id, card, status: "pending" });
      return;
    }

    case "unsubmit": {
      const id = requirePlayer(actor);
      if (state.phase !== "submit") throw new GameError("Card submissions are closed.");
      state.submissions = state.submissions.filter((s) => !(s.id === action.id && s.authorId === id));
      return;
    }

    case "beginReview": {
      requireHost(ctx, actor);
      if (state.phase !== "submit" || action.phaseId !== state.phaseId) return;
      if (state.submissions.length === 0) throw new GameError("No cards have been submitted yet.");
      setPhase(state, "review", now, null);
      return;
    }

    case "review": {
      requireHost(ctx, actor);
      if (state.phase !== "review") throw new GameError("Review isn't open.");
      const sub = state.submissions.find((s) => s.id === action.id);
      if (!sub) throw new GameError("That card no longer exists.", 404);
      if (!["pending", "approved", "rejected", "duplicate"].includes(action.status)) throw new GameError("Unknown status.");
      sub.status = action.status;
      if (action.edits) {
        sub.card = cleanCard({ ...sub.card, ...action.edits }, { id: sub.card.id, deck: "custom", source: "custom", authorId: sub.authorId });
      }
      return;
    }

    case "finishReview": {
      requireHost(ctx, actor);
      if (state.phase !== "review" || action.phaseId !== state.phaseId) return;
      if (state.submissions.some((s) => s.status === "pending")) throw new GameError("Approve or reject every card before starting.");
      beginGame(state, ctx);
      return;
    }

    case "vote": {
      const id = requirePlayer(actor);
      if (!round || action.phaseId !== state.phaseId) throw new GameError("Voting for that phase has closed.", 409);
      if (!round.participants.includes(id)) throw new GameError("You'll join in on the next card.", 409);
      if (state.phase === "opening_vote") round.openingVotes[id] = action.side;
      else if (state.phase === "final_vote") round.finalVotes[id] = action.side;
      else throw new GameError("Voting is closed.", 409);
      checkComplete(state, ctx);
      return;
    }

    case "advance": {
      requireHost(ctx, actor);
      if (action.phaseId !== state.phaseId) return; // stale double-tap
      switch (state.phase) {
        case "opening_vote":
          if (!round || Object.keys(round.openingVotes).length === 0) throw new GameError("Nobody has voted yet.");
          return closeOpening(state, now);
        case "split":
          return startDiscussion(state, now);
        case "discussion":
          return startFinalVote(state, now);
        case "final_vote":
          return closeFinal(state, now);
        case "result":
          return leaveResult(state, ctx);
        case "keep":
          if (!round?.keep?.resolved) {
            if (state.settings.keepThreshold === "host") throw new GameError("Choose Keep or Toss first.");
            return resolveKeep(state);
          }
          flushKeep(state, ctx);
          return startNextCard(state, ctx);
      }
      return;
    }

    case "pause":
    case "resume":
    case "addTime": {
      requireHost(ctx, actor);
      if (action.type === "addTime" && !["opening_vote", "discussion", "final_vote"].includes(state.phase)) return;
      timerAction(state.timer, action, now);
      return;
    }

    case "skip": {
      requireHost(ctx, actor);
      if (action.phaseId !== state.phaseId || !round) return;
      if (!["opening_vote", "split", "discussion", "final_vote"].includes(state.phase)) return;
      return skipCard(state, ctx);
    }

    case "requestSkip": {
      const id = requirePlayer(actor);
      if (!round || !["opening_vote", "split", "discussion"].includes(state.phase)) return;
      if (!round.skipRequests.includes(id)) round.skipRequests.push(id);
      if (round.skipRequests.length >= skipThreshold(state, ctx)) skipCard(state, ctx);
      return;
    }

    case "report": {
      const id = requirePlayer(actor);
      if (round && !round.reports.includes(id)) round.reports.push(id);
      return;
    }

    case "keepVote": {
      const id = requirePlayer(actor);
      const keep = round?.keep;
      if (state.phase !== "keep" || !keep || keep.resolved) throw new GameError("Keep voting is closed.", 409);
      if (!keep.eligible.includes(id)) throw new GameError("Authors don't vote on their own card.", 403);
      keep.votes[id] = Boolean(action.keep);
      checkComplete(state, ctx);
      return;
    }

    case "hostKeep": {
      requireHost(ctx, actor);
      const keep = round?.keep;
      if (state.phase !== "keep" || !keep) return;
      if (action.phaseId !== undefined && action.phaseId !== state.phaseId) return; // a tap meant for an earlier card
      if (!keep.resolved) return resolveKeep(state, Boolean(action.keep));
      // After a vote, the host may only veto a card, not force one in.
      if (!action.keep) {
        keep.kept = false;
        const last = state.history[state.history.length - 1];
        if (last?.keep) last.keep.kept = false;
      }
      return;
    }
  }
}

export function removeFromSway(state: SwayState, id: string) {
  // Their points leave with them, so they can't take the win from who's still here.
  delete state.stats[id];
  if (state.phase === "submit" || state.phase === "review") {
    state.submissions = state.submissions.filter((s) => s.authorId !== id);
  }
  const round = state.round;
  if (!round) return;
  round.participants = round.participants.filter((p) => p !== id);
  delete round.openingVotes[id];
  delete round.finalVotes[id];
  round.skipRequests = round.skipRequests.filter((p) => p !== id);
  round.reports = round.reports.filter((p) => p !== id);
  if (round.keep) {
    round.keep.eligible = round.keep.eligible.filter((p) => p !== id);
    delete round.keep.votes[id];
  }
}

export function cleanCard(input: Partial<Card>, meta: Pick<Card, "id" | "deck" | "source"> & { authorId?: string }): Card {
  const format = input.format === "versus" ? "versus" : "position";
  const card: Card = { ...meta, format, heat: clampHeat(input.heat, 1) };
  const context = clampText(input.context, LIMITS.context);
  if (context) card.context = context;
  if (format === "versus") {
    card.sideA = clampText(input.sideA, LIMITS.side);
    card.sideB = clampText(input.sideB, LIMITS.side);
    if (!card.sideA || !card.sideB) throw new GameError("Both sides need a name.");
  } else {
    card.text = clampText(input.text, LIMITS.statement);
    if (!card.text) throw new GameError("Write a statement for the room to debate.");
  }
  return card;
}

export function sanitizeSettings(raw: Partial<Settings>): Settings {
  const d = DEFAULT_SETTINGS;
  const knownDecks = new Set(BUILTIN_CARDS.map((c) => c.deck));
  const crowd = obj(raw.crowd);
  return {
    mode: pick(raw.mode, ["classic", "crowd", "house"] as const, d.mode),
    decks: Array.isArray(raw.decks) ? [...new Set(raw.decks.filter((x) => knownDecks.has(x)))] : d.decks,
    maxHeat: clampHeat(raw.maxHeat, d.maxHeat),
    rounds: pick(Number(raw.rounds), [0, 3, 5, 8, 10, 15] as const, d.rounds),
    timerPreset: pick(raw.timerPreset, ["quick", "standard", "long"] as const, d.timerPreset),
    crowd: {
      cardsPerPlayer: pick(Number(crowd.cardsPerPlayer), [1, 2, 3] as const, d.crowd.cardsPerPlayer),
      format: pick(crowd.format, ["position", "versus", "any"] as const, d.crowd.format),
      pool: pick(crowd.pool, ["mixed", "custom"] as const, d.crowd.pool),
      topic: clampText(crowd.topic, LIMITS.topic),
    },
    useHouseDeck: Boolean(raw.useHouseDeck),
    keepThreshold: pick(raw.keepThreshold, ["majority", "sixty", "unanimous", "host"] as const, d.keepThreshold),
    authorReveal: pick(raw.authorReveal, ["each", "end", "never"] as const, d.authorReveal),
    skipThreshold: pick(Number(raw.skipThreshold), [0, 1, 2, 3, 4] as const, d.skipThreshold),
  };
}

export function patchSettings(current: Settings, patch: unknown): Settings {
  const p = obj(patch) as Partial<Settings> & { crowd?: Partial<Settings["crowd"]> };
  return sanitizeSettings({ ...current, ...p, crowd: { ...current.crowd, ...obj(p.crowd) } as Settings["crowd"] });
}
