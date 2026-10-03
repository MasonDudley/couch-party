// Authoritative game rules. Every function here is pure apart from mutating the
// RoomState draft it is given, so the API layer can clone → apply → compare-and-set.

import { BUILTIN_CARDS } from "@/content";
import type {
  Action,
  Actor,
  Card,
  Heat,
  KeepState,
  Phase,
  Player,
  Presence,
  RoomState,
  RoundResult,
  Settings,
  Side,
  SoundLevels,
} from "./types";

export const MAX_PLAYERS = 12;
export const CONNECTED_MS = 15_000;
export const HOST_GRACE_MS = 30_000;
export const SPLIT_MS = 7_000;
export const KEEP_MS = 20_000;
export const MAX_ADD_SECONDS = 60;
export const MAX_PHASE_SECONDS = 600;

export const TIMER_PRESETS = {
  quick: { opening: 10, discussion: 60, final: 10 },
  standard: { opening: 15, discussion: 90, final: 15 },
  long: { opening: 20, discussion: 150, final: 20 },
} as const;

export const LIMITS = {
  name: 16,
  statement: 140,
  side: 60,
  context: 160,
  topic: 60,
};

export class GameError extends Error {
  constructor(
    message: string,
    public status = 400,
  ) {
    super(message);
  }
}

export const DEFAULT_SOUND: SoundLevels = { music: 0.45, sfx: 0.7, muted: false };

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
  allowLateJoin: true,
};

// ---------------------------------------------------------------------------
// Helpers

export function isConnected(presence: Presence, id: string, now: number) {
  const seen = presence[id];
  return seen !== undefined && now - seen < CONNECTED_MS;
}

function player(state: RoomState, id: string): Player | undefined {
  return state.players.find((p) => p.id === id);
}

function shuffle<T>(items: T[], rand = Math.random): T[] {
  const a = [...items];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

function interleave<T>(first: T[], second: T[]): T[] {
  const out: T[] = [];
  for (let i = 0; i < Math.max(first.length, second.length); i++) {
    if (i < first.length) out.push(first[i]);
    if (i < second.length) out.push(second[i]);
  }
  return out;
}

function clampText(value: unknown, max: number): string {
  return typeof value === "string" ? value.replace(/\s+/g, " ").trim().slice(0, max) : "";
}

function clampHeat(value: unknown, fallback: Heat = 1): Heat {
  const n = Number(value);
  return n === 1 || n === 2 || n === 3 ? n : fallback;
}

function setPhase(state: RoomState, phase: Phase, now: number, durationMs: number | null) {
  state.phase = phase;
  state.phaseId += 1;
  state.phaseEndsAt = durationMs === null ? null : now + durationMs;
  state.pausedRemainingMs = null;
}

function timers(state: RoomState) {
  return TIMER_PRESETS[state.settings.timerPreset] ?? TIMER_PRESETS.standard;
}

function voters(state: RoomState, presence: Presence, now: number): string[] {
  const participants = state.round?.participants ?? [];
  return participants.filter((id) => isConnected(presence, id, now));
}

export function skipThreshold(state: RoomState, presence: Presence, now: number) {
  if (state.settings.skipThreshold > 0) return state.settings.skipThreshold;
  const active = voters(state, presence, now).length || state.round?.participants.length || 0;
  return active <= 3 ? 1 : 2;
}

function requireHost(state: RoomState, actor: Actor) {
  if (actor.kind !== "player" || actor.id !== state.hostId) {
    throw new GameError("Only the host can do that.", 403);
  }
}

function requirePlayer(actor: Actor): string {
  if (actor.kind !== "player") throw new GameError("Players only.", 403);
  return actor.id;
}

// ---------------------------------------------------------------------------
// Room lifecycle

export function createRoomState(input: {
  code: string;
  displayTokenHash: string;
  houseKeyHash: string | null;
  houseCount: number;
  now: number;
}): RoomState {
  return {
    code: input.code,
    createdAt: input.now,
    displayTokenHash: input.displayTokenHash,
    houseKeyHash: input.houseKeyHash,
    houseCount: input.houseCount,
    settings: structuredClone(DEFAULT_SETTINGS),
    players: [],
    hostId: null,
    phase: "lobby",
    phaseId: 1,
    phaseEndsAt: null,
    pausedRemainingMs: null,
    hostAwaySince: null,
    submissions: [],
    queue: [],
    totalRounds: 0,
    round: null,
    history: [],
    keptCards: [],
    pendingHouseSaves: [],
    gameNumber: 1,
    sound: { ...DEFAULT_SOUND },
  };
}

export function addPlayer(
  state: RoomState,
  input: { id: string; name: string; avatar: string; color: string; tokenHash: string },
  now: number,
) {
  const name = clampText(input.name, LIMITS.name);
  if (!name) throw new GameError("Enter a display name.");
  if (state.players.length >= MAX_PLAYERS) throw new GameError("This room is full.", 409);
  const preGame = state.phase === "lobby" || state.phase === "recap";
  if (!preGame && !state.settings.allowLateJoin) {
    throw new GameError("This game is in progress and isn't accepting new players.", 409);
  }
  let unique = name;
  for (let n = 2; state.players.some((p) => p.name.toLowerCase() === unique.toLowerCase()); n++) {
    unique = `${name.slice(0, LIMITS.name - 2)} ${n}`;
  }
  // Players who join during submission or review can still write cards and play;
  // anyone joining mid-round watches until the next card.
  const spectator = !(preGame || state.phase === "submit" || state.phase === "review");
  state.players.push({
    id: input.id,
    name: unique,
    avatar: input.avatar.slice(0, 8) || "🙂",
    color: /^#[0-9a-f]{6}$/i.test(input.color) ? input.color : "#f4b740",
    tokenHash: input.tokenHash,
    joinedAt: now,
    spectator,
    score: 0,
    persuasion: 0,
    openness: 0,
  });
  if (!state.hostId) state.hostId = input.id;
}

// ---------------------------------------------------------------------------
// Deck building

export function buildQueue(state: RoomState, houseCards: Card[]): Card[] {
  const s = state.settings;
  const heatOk = (c: Card) => c.heat <= s.maxHeat;
  const builtin = shuffle(BUILTIN_CARDS.filter((c) => s.decks.includes(c.deck) && heatOk(c)));
  const custom = state.submissions
    .filter((sub) => sub.status === "approved")
    .map((sub) => sub.card)
    .filter(heatOk);
  const house = s.mode === "house" || s.useHouseDeck ? houseCards.filter(heatOk) : [];

  if (s.mode === "crowd") {
    const own = shuffle([...custom, ...house]);
    return s.crowd.pool === "custom" ? own : interleave(own, builtin);
  }
  if (s.mode === "house") return interleave(shuffle(house), builtin);
  return house.length ? interleave(shuffle(house), builtin) : builtin;
}

function beginGame(state: RoomState, now: number, houseCards: Card[]) {
  const queue = buildQueue(state, houseCards);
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
  state.history = [];
  startNextCard(state, now);
}

function playedRounds(state: RoomState) {
  return state.history.filter((h) => !h.skipped).length;
}

function startNextCard(state: RoomState, now: number) {
  const card = state.queue.shift();
  if (!card || playedRounds(state) >= state.totalRounds) {
    finishGame(state, now);
    return;
  }
  for (const p of state.players) p.spectator = false;
  state.round = {
    number: playedRounds(state) + 1,
    card,
    openingVotes: {},
    finalVotes: {},
    participants: state.players.map((p) => p.id),
    skipRequests: [],
    reports: [],
    result: null,
    keep: null,
  };
  setPhase(state, "opening_vote", now, timers(state).opening * 1000);
}

function finishGame(state: RoomState, now: number) {
  flushKeep(state);
  state.round = null;
  state.queue = [];
  setPhase(state, "recap", now, null);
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

function closeOpening(state: RoomState, now: number) {
  setPhase(state, "split", now, SPLIT_MS);
}

function startDiscussion(state: RoomState, now: number) {
  setPhase(state, "discussion", now, timers(state).discussion * 1000);
}

function startFinalVote(state: RoomState, now: number) {
  setPhase(state, "final_vote", now, timers(state).final * 1000);
}

function closeFinal(state: RoomState, now: number) {
  const round = state.round!;
  const result = computeResult(round.openingVotes, round.finalVotes);
  round.result = result;
  for (const [id, award] of Object.entries(result.awards)) {
    const p = player(state, id);
    if (!p) continue;
    p.persuasion += award.persuasion;
    p.openness += award.openness;
    p.score += award.persuasion + award.openness;
  }
  state.history.push({ number: round.number, card: round.card, result, skipped: false, keep: null });
  setPhase(state, "result", now, null);
}

function leaveResult(state: RoomState, now: number) {
  const round = state.round!;
  if (round.card.source === "custom") {
    const eligible = round.participants.filter((id) => id !== round.card.authorId);
    if (eligible.length > 0 || state.settings.keepThreshold === "host") {
      round.keep = { votes: {}, eligible, resolved: false, kept: null, yes: 0, no: 0 };
      setPhase(state, "keep", now, state.settings.keepThreshold === "host" ? null : KEEP_MS);
      return;
    }
  }
  startNextCard(state, now);
}

export function keepPasses(keep: Pick<KeepState, "yes" | "no">, threshold: Settings["keepThreshold"]) {
  const total = keep.yes + keep.no;
  if (total === 0) return false;
  if (threshold === "majority") return keep.yes / total > 0.5;
  if (threshold === "unanimous") return keep.no === 0;
  return keep.yes / total >= 0.6;
}

function resolveKeep(state: RoomState, now: number, hostDecision?: boolean) {
  const keep = state.round!.keep!;
  keep.yes = Object.values(keep.votes).filter(Boolean).length;
  keep.no = Object.values(keep.votes).filter((v) => !v).length;
  keep.kept = hostDecision ?? keepPasses(keep, state.settings.keepThreshold);
  keep.resolved = true;
  const last = state.history[state.history.length - 1];
  if (last && last.card.id === state.round!.card.id) last.keep = { yes: keep.yes, no: keep.no, kept: keep.kept };
  state.phaseEndsAt = null;
  state.pausedRemainingMs = null;
  state.phaseId += 1;
  void now;
}

/** Commit a kept card to the house-deck save queue (once the host has had a chance to veto). */
function flushKeep(state: RoomState) {
  const round = state.round;
  if (!round?.keep?.resolved || !round.keep.kept) return;
  if (state.keptCards.some((c) => c.id === round.card.id)) return;
  const card: Card = { ...round.card };
  state.keptCards.push(card);
  if (state.houseKeyHash) state.pendingHouseSaves.push(card);
}

function skipCard(state: RoomState, now: number) {
  const round = state.round;
  if (!round) return;
  state.history.push({ number: round.number, card: round.card, result: null, skipped: true, keep: null });
  startNextCard(state, now);
}

function advanceOnTimeout(state: RoomState, now: number) {
  switch (state.phase) {
    case "opening_vote":
      return closeOpening(state, now);
    case "split":
      return startDiscussion(state, now);
    case "discussion":
      return startFinalVote(state, now);
    case "final_vote":
      return closeFinal(state, now);
    case "keep":
      if (!state.round?.keep?.resolved) return resolveKeep(state, now);
      return;
  }
}

/** Run time- and presence-driven transitions. Returns true when state changed. */
export function maintain(state: RoomState, presence: Presence, now: number): boolean {
  const before = JSON.stringify(state);

  // Host succession.
  if (state.players.length > 0) {
    if (!state.hostId || !player(state, state.hostId)) {
      state.hostId = [...state.players].sort((a, b) => a.joinedAt - b.joinedAt)[0].id;
      state.hostAwaySince = null;
    } else if (isConnected(presence, state.hostId, now)) {
      state.hostAwaySince = null;
    } else if (state.hostAwaySince === null) {
      state.hostAwaySince = now;
    } else if (now - state.hostAwaySince >= HOST_GRACE_MS) {
      const next = state.players
        .filter((p) => p.id !== state.hostId && isConnected(presence, p.id, now))
        .sort((a, b) => a.joinedAt - b.joinedAt)[0];
      if (next) {
        state.hostId = next.id;
        state.hostAwaySince = null;
      }
    }
  }

  // Deadlines.
  if (state.phaseEndsAt !== null && now >= state.phaseEndsAt) {
    advanceOnTimeout(state, now);
  } else {
    checkComplete(state, presence, now);
  }

  return JSON.stringify(state) !== before;
}

function checkComplete(state: RoomState, presence: Presence, now: number) {
  const round = state.round;
  if (!round) return;
  const active = voters(state, presence, now);
  if (state.phase === "opening_vote" || state.phase === "final_vote") {
    const votes = state.phase === "opening_vote" ? round.openingVotes : round.finalVotes;
    const voted = round.participants.filter((id) => votes[id]);
    if (voted.length > 0 && active.every((id) => votes[id])) {
      if (state.phase === "opening_vote") closeOpening(state, now);
      else closeFinal(state, now);
    }
  } else if (state.phase === "keep" && round.keep && !round.keep.resolved && state.settings.keepThreshold !== "host") {
    const eligible = round.keep.eligible.filter((id) => active.includes(id));
    if (Object.keys(round.keep.votes).length > 0 && eligible.every((id) => id in round.keep!.votes)) {
      resolveKeep(state, now);
    }
  }
}

// ---------------------------------------------------------------------------
// Actions

export interface ActionContext {
  now: number;
  presence: Presence;
  /** Loaded by the server when an action needs the room's house deck. */
  houseCards?: Card[];
}

export function applyAction(state: RoomState, actor: Actor, action: Action, ctx: ActionContext) {
  const { now, presence } = ctx;
  const round = state.round;

  switch (action.type) {
    case "settings": {
      requireHost(state, actor);
      if (state.phase !== "lobby") throw new GameError("Settings can only change in the lobby.");
      state.settings = sanitizeSettings({
        ...state.settings,
        ...action.patch,
        crowd: { ...state.settings.crowd, ...action.patch.crowd },
      });
      return;
    }

    case "start": {
      requireHost(state, actor);
      if (state.phase !== "lobby") return; // already started; idempotent
      for (const p of state.players) {
        p.score = p.persuasion = p.openness = 0;
        p.spectator = false;
      }
      state.keptCards = [];
      state.history = [];
      if (state.settings.mode === "crowd") {
        state.submissions = [];
        setPhase(state, "submit", now, null);
        return;
      }
      beginGame(state, now, ctx.houseCards ?? []);
      return;
    }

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
      requireHost(state, actor);
      if (state.phase !== "submit" || action.phaseId !== state.phaseId) return;
      if (state.submissions.length === 0) throw new GameError("No cards have been submitted yet.");
      setPhase(state, "review", now, null);
      return;
    }

    case "review": {
      requireHost(state, actor);
      if (state.phase !== "review") throw new GameError("Review isn't open.");
      const sub = state.submissions.find((s) => s.id === action.id);
      if (!sub) throw new GameError("That card no longer exists.", 404);
      if (!["pending", "approved", "rejected", "duplicate"].includes(action.status)) throw new GameError("Unknown status.");
      sub.status = action.status;
      if (action.edits) {
        const merged = { ...sub.card, ...action.edits };
        sub.card = cleanCard(merged, {
          id: sub.card.id,
          deck: "custom",
          source: "custom",
          authorId: sub.authorId,
        });
      }
      return;
    }

    case "finishReview": {
      requireHost(state, actor);
      if (state.phase !== "review" || action.phaseId !== state.phaseId) return;
      if (state.submissions.some((s) => s.status === "pending")) {
        throw new GameError("Approve or reject every card before starting.");
      }
      beginGame(state, now, ctx.houseCards ?? []);
      return;
    }

    case "vote": {
      const id = requirePlayer(actor);
      if (!round || action.phaseId !== state.phaseId) throw new GameError("Voting for that phase has closed.", 409);
      if (action.side !== "A" && action.side !== "B") throw new GameError("Pick a side.");
      if (!round.participants.includes(id)) throw new GameError("You'll join in on the next card.", 409);
      if (state.phase === "opening_vote") round.openingVotes[id] = action.side;
      else if (state.phase === "final_vote") round.finalVotes[id] = action.side;
      else throw new GameError("Voting is closed.", 409);
      checkComplete(state, { ...presence, [id]: now }, now);
      return;
    }

    case "advance": {
      requireHost(state, actor);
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
          return leaveResult(state, now);
        case "keep":
          if (!round?.keep?.resolved) {
            if (state.settings.keepThreshold === "host") throw new GameError("Choose Keep or Toss first.");
            return resolveKeep(state, now);
          }
          flushKeep(state);
          return startNextCard(state, now);
      }
      return;
    }

    case "pause": {
      requireHost(state, actor);
      if (state.phaseEndsAt === null) return;
      state.pausedRemainingMs = Math.max(0, state.phaseEndsAt - now);
      state.phaseEndsAt = null;
      return;
    }

    case "resume": {
      requireHost(state, actor);
      if (state.pausedRemainingMs === null) return;
      state.phaseEndsAt = now + state.pausedRemainingMs;
      state.pausedRemainingMs = null;
      return;
    }

    case "addTime": {
      requireHost(state, actor);
      if (!["opening_vote", "discussion", "final_vote"].includes(state.phase)) return;
      const ms = Math.min(MAX_ADD_SECONDS, Math.max(5, Math.round(action.seconds))) * 1000;
      const cap = MAX_PHASE_SECONDS * 1000;
      if (state.pausedRemainingMs !== null) state.pausedRemainingMs = Math.min(cap, state.pausedRemainingMs + ms);
      else if (state.phaseEndsAt !== null) state.phaseEndsAt = Math.min(now + cap, state.phaseEndsAt + ms);
      return;
    }

    case "skip": {
      requireHost(state, actor);
      if (action.phaseId !== state.phaseId || !round) return;
      if (!["opening_vote", "split", "discussion", "final_vote"].includes(state.phase)) return;
      return skipCard(state, now);
    }

    case "requestSkip": {
      const id = requirePlayer(actor);
      if (!round || !["opening_vote", "split", "discussion"].includes(state.phase)) return;
      if (!round.skipRequests.includes(id)) round.skipRequests.push(id);
      if (round.skipRequests.length >= skipThreshold(state, presence, now)) skipCard(state, now);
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
      checkComplete(state, { ...presence, [id]: now }, now);
      return;
    }

    case "hostKeep": {
      requireHost(state, actor);
      const keep = round?.keep;
      if (state.phase !== "keep" || !keep) return;
      if (!keep.resolved) return resolveKeep(state, now, Boolean(action.keep));
      // After a vote, the host may only veto a card, not force one in.
      if (!action.keep) {
        keep.kept = false;
        const last = state.history[state.history.length - 1];
        if (last?.keep) last.keep.kept = false;
      }
      return;
    }

    case "passHost": {
      requireHost(state, actor);
      if (!player(state, action.playerId)) throw new GameError("That player isn't in the room.", 404);
      state.hostId = action.playerId;
      state.hostAwaySince = null;
      return;
    }

    case "removePlayer": {
      // For people who left (or bots). Their phone falls back to the join screen.
      requireHost(state, actor);
      const id = action.playerId;
      if (id === state.hostId) throw new GameError("Pass host to someone else before leaving.");
      if (!player(state, id)) return; // already gone
      state.players = state.players.filter((p) => p.id !== id);
      if (state.phase === "submit" || state.phase === "review") {
        state.submissions = state.submissions.filter((s) => s.authorId !== id);
      }
      if (round) {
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
      return;
    }

    case "endGame": {
      requireHost(state, actor);
      if (state.phase === "lobby" || state.phase === "recap") return;
      return finishGame(state, now);
    }

    case "playAgain": {
      requireHost(state, actor);
      if (state.phase !== "recap") return;
      for (const p of state.players) {
        p.score = p.persuasion = p.openness = 0;
        p.spectator = false;
      }
      state.history = [];
      state.keptCards = [];
      state.submissions = [];
      state.round = null;
      state.gameNumber += 1;
      setPhase(state, "lobby", now, null);
      return;
    }

    case "sound": {
      // Allowed in every phase: it only affects the TV's speakers.
      requireHost(state, actor);
      const level = (v: unknown, fallback: number) => {
        const n = Number(v);
        return Number.isFinite(n) ? Math.min(1, Math.max(0, n)) : fallback;
      };
      const current = state.sound ?? DEFAULT_SOUND;
      state.sound = {
        music: action.patch.music === undefined ? current.music : level(action.patch.music, current.music),
        sfx: action.patch.sfx === undefined ? current.sfx : level(action.patch.sfx, current.sfx),
        muted: action.patch.muted === undefined ? current.muted : Boolean(action.patch.muted),
      };
      return;
    }

    case "rename": {
      const id = requirePlayer(actor);
      const p = player(state, id)!;
      const name = clampText(action.name, LIMITS.name);
      if (name) p.name = name;
      if (action.avatar) p.avatar = action.avatar.slice(0, 8);
      if (action.color && /^#[0-9a-f]{6}$/i.test(action.color)) p.color = action.color;
      return;
    }
  }
}

export function cleanCard(
  input: Partial<Card>,
  meta: Pick<Card, "id" | "deck" | "source"> & { authorId?: string },
): Card {
  const format = input.format === "versus" ? "versus" : "position";
  const card: Card = {
    ...meta,
    format,
    heat: clampHeat(input.heat, 1),
  };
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

export function sanitizeSettings(raw: Settings): Settings {
  const d = DEFAULT_SETTINGS;
  const pick = <T,>(value: unknown, options: readonly T[], fallback: T): T =>
    options.includes(value as T) ? (value as T) : fallback;
  const knownDecks = new Set(BUILTIN_CARDS.map((c) => c.deck));
  return {
    mode: pick(raw.mode, ["classic", "crowd", "house"] as const, d.mode),
    decks: Array.isArray(raw.decks) ? [...new Set(raw.decks.filter((x) => knownDecks.has(x)))] : d.decks,
    maxHeat: clampHeat(raw.maxHeat, d.maxHeat),
    rounds: pick(Number(raw.rounds), [0, 3, 5, 8, 10, 15] as const, d.rounds),
    timerPreset: pick(raw.timerPreset, ["quick", "standard", "long"] as const, d.timerPreset),
    crowd: {
      cardsPerPlayer: pick(Number(raw.crowd?.cardsPerPlayer), [1, 2, 3] as const, d.crowd.cardsPerPlayer),
      format: pick(raw.crowd?.format, ["position", "versus", "any"] as const, d.crowd.format),
      pool: pick(raw.crowd?.pool, ["mixed", "custom"] as const, d.crowd.pool),
      topic: clampText(raw.crowd?.topic, LIMITS.topic),
    },
    useHouseDeck: Boolean(raw.useHouseDeck),
    keepThreshold: pick(raw.keepThreshold, ["majority", "sixty", "unanimous", "host"] as const, d.keepThreshold),
    authorReveal: pick(raw.authorReveal, ["each", "end", "never"] as const, d.authorReveal),
    skipThreshold: pick(Number(raw.skipThreshold), [0, 1, 2, 3, 4] as const, d.skipThreshold),
    allowLateJoin: raw.allowLateJoin === undefined ? d.allowLateJoin : Boolean(raw.allowLateJoin),
  };
}
