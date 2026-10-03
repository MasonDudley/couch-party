// Builds the per-viewer snapshot sent to clients. This is the privacy boundary:
// nothing here may leak another player's vote, a hidden author, or moderation detail.

import { DEFAULT_SOUND, isConnected, skipThreshold } from "./engine";
import type { Actor, Card, Phase, Presence, RoomState, RoundResult, Settings, Side, SoundLevels, Submission } from "./types";

export interface PublicCard {
  id: string;
  deck: string;
  format: Card["format"];
  text?: string;
  sideA?: string;
  sideB?: string;
  context?: string;
  heat: Card["heat"];
  source: Card["source"];
  author?: string;
}

export interface PublicPlayer {
  id: string;
  name: string;
  avatar: string;
  color: string;
  score: number;
  persuasion: number;
  openness: number;
  connected: boolean;
  isHost: boolean;
  spectator: boolean;
  /** Has finished the current input step (vote, submissions, keep vote). */
  done: boolean;
}

export interface RecapView {
  scores: { id: string; name: string; avatar: string; color: string; score: number; persuasion: number; openness: number }[];
  mostPersuasive: { name: string; points: number }[];
  mostOpen: { name: string; points: number }[];
  biggestSwing: { card: PublicCard; moved: number } | null;
  closestSplit: { card: PublicCard; a: number; b: number } | null;
  bestKept: { card: PublicCard; percent: number } | null;
  kept: PublicCard[];
  authors: { card: PublicCard; author: string }[];
  roundsPlayed: number;
}

export interface RoomView {
  code: string;
  now: number;
  version: number;
  viewer: "display" | "player";
  phase: Phase;
  phaseId: number;
  phaseEndsAt: number | null;
  pausedRemainingMs: number | null;
  settings: Settings;
  players: PublicPlayer[];
  hostId: string | null;
  houseCount: number;
  gameNumber: number;
  sound: SoundLevels;
  movedTo: string | null;
  submitProgress: { done: number; total: number; perPlayer: number; submitted: number } | null;
  reviewCount: number;
  round: null | {
    number: number;
    total: number;
    card: PublicCard;
    voted: number;
    voters: number;
    split: { a: number; b: number } | null;
    result: Omit<RoundResult, "awards"> | null;
    awards: { id: string; persuasion: number; openness: number }[];
    skipThreshold: number;
    keep: null | {
      eligible: number;
      voted: number;
      resolved: boolean;
      kept: boolean | null;
      yes: number;
      no: number;
      hostDecides: boolean;
    };
  };
  recap: RecapView | null;
  me: null | {
    id: string;
    name: string;
    avatar: string;
    color: string;
    isHost: boolean;
    spectator: boolean;
    score: number;
    openingVote: Side | null;
    finalVote: Side | null;
    canVote: boolean;
    skipRequested: boolean;
    reported: boolean;
    keepVote: boolean | null;
    canKeepVote: boolean;
    isAuthor: boolean;
    submissions: { id: string; card: PublicCard }[];
  };
  host: null | {
    review: { id: string; status: Submission["status"]; author: string; card: PublicCard }[];
    nextCard: PublicCard | null;
    skipRequests: number;
    reports: number;
  };
}

export function publicCard(card: Card, author?: string): PublicCard {
  const out: PublicCard = {
    id: card.id,
    deck: card.deck,
    format: card.format,
    heat: card.heat,
    source: card.source,
  };
  if (card.text) out.text = card.text;
  if (card.sideA) out.sideA = card.sideA;
  if (card.sideB) out.sideB = card.sideB;
  if (card.context) out.context = card.context;
  if (author) out.author = author;
  return out;
}

const VOTE_PHASES_WITH_SPLIT: Phase[] = ["split", "discussion", "final_vote", "result", "keep"];

export function buildView(
  state: RoomState,
  actor: Actor,
  presence: Presence,
  now: number,
  version: number,
): RoomView {
  const round = state.round;
  const nameOf = (id?: string) => state.players.find((p) => p.id === id)?.name ?? "A former player";
  const meId = actor.kind === "player" ? actor.id : null;
  const isHost = meId !== null && meId === state.hostId;

  const doneFor = (id: string): boolean => {
    switch (state.phase) {
      case "submit":
        return state.submissions.filter((s) => s.authorId === id).length >= state.settings.crowd.cardsPerPlayer;
      case "opening_vote":
        return Boolean(round?.openingVotes[id]);
      case "final_vote":
        return Boolean(round?.finalVotes[id]);
      case "keep":
        return Boolean(round?.keep && id in round.keep.votes);
      default:
        return false;
    }
  };

  const players: PublicPlayer[] = state.players.map((p) => ({
    id: p.id,
    name: p.name,
    avatar: p.avatar,
    color: p.color,
    score: p.score,
    persuasion: p.persuasion,
    openness: p.openness,
    connected: isConnected(presence, p.id, now),
    isHost: p.id === state.hostId,
    spectator: p.spectator,
    done: doneFor(p.id),
  }));

  const revealEach = state.settings.authorReveal === "each";
  let roundView: RoomView["round"] = null;
  if (round) {
    const showAuthor =
      round.card.source === "custom" && revealEach && (state.phase === "result" || state.phase === "keep");
    const votes = state.phase === "final_vote" ? round.finalVotes : round.openingVotes;
    const opening = Object.values(round.openingVotes);
    roundView = {
      number: round.number,
      total: state.totalRounds,
      card: publicCard(round.card, showAuthor ? nameOf(round.card.authorId) : undefined),
      voted: round.participants.filter((id) => votes[id]).length,
      voters: round.participants.length,
      split: VOTE_PHASES_WITH_SPLIT.includes(state.phase)
        ? { a: opening.filter((v) => v === "A").length, b: opening.filter((v) => v === "B").length }
        : null,
      result: round.result
        ? {
            openingA: round.result.openingA,
            openingB: round.result.openingB,
            finalA: round.result.finalA,
            finalB: round.result.finalB,
            movedToA: round.result.movedToA,
            movedToB: round.result.movedToB,
          }
        : null,
      awards: round.result
        ? Object.entries(round.result.awards).map(([id, a]) => ({ id, ...a }))
        : [],
      skipThreshold: skipThreshold(state, presence, now),
      keep: round.keep
        ? {
            eligible: round.keep.eligible.length,
            voted: Object.keys(round.keep.votes).length,
            resolved: round.keep.resolved,
            kept: round.keep.resolved ? round.keep.kept : null,
            yes: round.keep.resolved ? round.keep.yes : 0,
            no: round.keep.resolved ? round.keep.no : 0,
            hostDecides: state.settings.keepThreshold === "host",
          }
        : null,
    };
  }

  let submitProgress: RoomView["submitProgress"] = null;
  if (state.phase === "submit" || state.phase === "review") {
    const required = state.settings.crowd.cardsPerPlayer;
    submitProgress = {
      done: state.players.filter((p) => doneFor(p.id) || state.phase === "review").length,
      total: state.players.length,
      perPlayer: required,
      submitted: state.submissions.length,
    };
  }

  let me: RoomView["me"] = null;
  if (meId) {
    const p = state.players.find((x) => x.id === meId);
    if (p) {
      const participant = Boolean(round?.participants.includes(p.id));
      const isAuthor = round?.card.authorId === p.id;
      me = {
        id: p.id,
        name: p.name,
        avatar: p.avatar,
        color: p.color,
        isHost,
        spectator: p.spectator || (Boolean(round) && !participant),
        score: p.score,
        openingVote: round?.openingVotes[p.id] ?? null,
        finalVote: round?.finalVotes[p.id] ?? null,
        canVote: participant,
        skipRequested: Boolean(round?.skipRequests.includes(p.id)),
        reported: Boolean(round?.reports.includes(p.id)),
        keepVote: round?.keep && p.id in round.keep.votes ? round.keep.votes[p.id] : null,
        canKeepVote: Boolean(round?.keep?.eligible.includes(p.id)) && state.settings.keepThreshold !== "host",
        isAuthor: Boolean(isAuthor),
        submissions: state.submissions
          .filter((s) => s.authorId === p.id)
          .map((s) => ({ id: s.id, card: publicCard(s.card) })),
      };
    }
  }

  let host: RoomView["host"] = null;
  if (isHost) {
    host = {
      review:
        state.phase === "review" || state.phase === "submit"
          ? state.submissions.map((s) => ({
              id: s.id,
              status: s.status,
              author: nameOf(s.authorId),
              card: publicCard(s.card),
            }))
          : [],
      nextCard: state.queue[0] ? publicCard(state.queue[0]) : null,
      skipRequests: round?.skipRequests.length ?? 0,
      reports: round?.reports.length ?? 0,
    };
  }

  return {
    code: state.code,
    now,
    version,
    viewer: actor.kind,
    phase: state.phase,
    phaseId: state.phaseId,
    phaseEndsAt: state.phaseEndsAt,
    pausedRemainingMs: state.pausedRemainingMs,
    settings: state.settings,
    players,
    hostId: state.hostId,
    houseCount: state.houseCount,
    gameNumber: state.gameNumber,
    sound: state.sound ?? DEFAULT_SOUND,
    movedTo: state.movedTo ?? null,
    submitProgress,
    reviewCount: state.submissions.length,
    round: roundView,
    recap: state.phase === "recap" ? buildRecap(state, nameOf) : null,
    me,
    host,
  };
}

function buildRecap(state: RoomState, nameOf: (id?: string) => string): RecapView {
  const played = state.history.filter((h) => !h.skipped && h.result);
  const leaders = (key: "persuasion" | "openness") => {
    const best = Math.max(0, ...state.players.map((p) => p[key]));
    return best === 0
      ? []
      : state.players.filter((p) => p[key] === best).map((p) => ({ name: p.name, points: best }));
  };

  let biggestSwing: RecapView["biggestSwing"] = null;
  let closestSplit: RecapView["closestSplit"] = null;
  let bestKept: RecapView["bestKept"] = null;
  for (const h of played) {
    const r = h.result!;
    const moved = r.movedToA + r.movedToB;
    if (moved > 0 && (!biggestSwing || moved > biggestSwing.moved)) {
      biggestSwing = { card: publicCard(h.card), moved };
    }
    const total = r.openingA + r.openingB;
    if (total >= 2) {
      const gap = Math.abs(r.openingA - r.openingB);
      const prevGap = closestSplit ? Math.abs(closestSplit.a - closestSplit.b) : Infinity;
      if (gap < prevGap) closestSplit = { card: publicCard(h.card), a: r.openingA, b: r.openingB };
    }
    if (h.keep && h.keep.yes + h.keep.no > 0) {
      const percent = Math.round((h.keep.yes / (h.keep.yes + h.keep.no)) * 100);
      if (!bestKept || percent > bestKept.percent) bestKept = { card: publicCard(h.card), percent };
    }
  }

  const revealAuthors = state.settings.authorReveal !== "never";
  const authors = revealAuthors
    ? played
        .filter((h) => h.card.source === "custom")
        .map((h) => ({ card: publicCard(h.card), author: nameOf(h.card.authorId) }))
    : [];

  return {
    scores: [...state.players]
      .sort((a, b) => b.score - a.score)
      .map((p) => ({
        id: p.id,
        name: p.name,
        avatar: p.avatar,
        color: p.color,
        score: p.score,
        persuasion: p.persuasion,
        openness: p.openness,
      })),
    mostPersuasive: leaders("persuasion"),
    mostOpen: leaders("openness"),
    biggestSwing,
    closestSplit,
    bestKept,
    kept: state.keptCards.map((c) => publicCard(c)),
    authors,
    roundsPlayed: played.length,
  };
}
