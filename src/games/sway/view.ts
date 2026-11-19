// Sway's per-viewer snapshot. This is its privacy boundary: nothing here may
// leak another player's vote, a hidden author, or moderation detail.

import type { GameCtx, GameMeta } from "@/lib/hub/module";
import type { Mood } from "@/lib/client/music";
import { DECKS } from "@/content/meta";
import { skipThreshold } from "./engine";
import type { Card, Phase, RoundResult, Settings, Side, Submission, SwayState } from "./types";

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

export interface SwayPlayer {
  id: string;
  score: number;
  persuasion: number;
  openness: number;
  /** Joined mid-round; votes from the next card. */
  spectator: boolean;
  /** Has finished the current input step. */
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

export interface SwayView {
  meta: GameMeta;
  phase: Phase;
  phaseId: number;
  settings: Settings;
  stats: SwayPlayer[];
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
  const out: PublicCard = { id: card.id, deck: card.deck, format: card.format, heat: card.heat, source: card.source };
  if (card.text) out.text = card.text;
  if (card.sideA) out.sideA = card.sideA;
  if (card.sideB) out.sideB = card.sideB;
  if (card.context) out.context = card.context;
  if (author) out.author = author;
  return out;
}

const VOTE_PHASES_WITH_SPLIT: Phase[] = ["split", "discussion", "final_vote", "result", "keep"];

const MOODS: Record<Phase, Mood> = {
  submit: "lobby",
  review: "lobby",
  opening_vote: "vote",
  split: "vote",
  final_vote: "vote",
  discussion: "debate",
  result: "reveal",
  keep: "reveal",
  recap: "recap",
};

export function buildSwayView(state: SwayState, viewerId: string | null, ctx: GameCtx): SwayView {
  const round = state.round;
  const nameOf = (id?: string) => ctx.players.find((p) => p.id === id)?.name ?? "A former player";
  const isHost = viewerId !== null && viewerId === ctx.hostId;
  const stat = (id: string) => state.stats[id] ?? { score: 0, persuasion: 0, openness: 0 };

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

  const stats: SwayPlayer[] = ctx.players.map((p) => ({
    id: p.id,
    ...stat(p.id),
    spectator: Boolean(round) && !round!.participants.includes(p.id),
    done: doneFor(p.id),
  }));

  let roundView: SwayView["round"] = null;
  if (round) {
    const showAuthor =
      round.card.source === "custom" && state.settings.authorReveal === "each" && (state.phase === "result" || state.phase === "keep");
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
      awards: round.result ? Object.entries(round.result.awards).map(([id, a]) => ({ id, ...a })) : [],
      skipThreshold: skipThreshold(state, ctx),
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

  let submitProgress: SwayView["submitProgress"] = null;
  if (state.phase === "submit" || state.phase === "review") {
    submitProgress = {
      done: ctx.players.filter((p) => doneFor(p.id) || state.phase === "review").length,
      total: ctx.players.length,
      perPlayer: state.settings.crowd.cardsPerPlayer,
      submitted: state.submissions.length,
    };
  }

  let me: SwayView["me"] = null;
  if (viewerId && ctx.players.some((p) => p.id === viewerId)) {
    const participant = Boolean(round?.participants.includes(viewerId));
    me = {
      spectator: Boolean(round) && !participant,
      score: stat(viewerId).score,
      openingVote: round?.openingVotes[viewerId] ?? null,
      finalVote: round?.finalVotes[viewerId] ?? null,
      canVote: participant,
      skipRequested: Boolean(round?.skipRequests.includes(viewerId)),
      reported: Boolean(round?.reports.includes(viewerId)),
      keepVote: round?.keep && viewerId in round.keep.votes ? round.keep.votes[viewerId] : null,
      canKeepVote: Boolean(round?.keep?.eligible.includes(viewerId)) && state.settings.keepThreshold !== "host",
      isAuthor: state.settings.authorReveal !== "never" && round?.card.authorId === viewerId,
      submissions: state.submissions.filter((s) => s.authorId === viewerId).map((s) => ({ id: s.id, card: publicCard(s.card) })),
    };
  }

  let host: SwayView["host"] = null;
  if (isHost) {
    host = {
      review:
        state.phase === "review" || state.phase === "submit"
          ? state.submissions.map((s) => ({ id: s.id, status: s.status, author: nameOf(s.authorId), card: publicCard(s.card) }))
          : [],
      nextCard: state.queue[0] ? publicCard(state.queue[0]) : null,
      skipRequests: round?.skipRequests.length ?? 0,
      reports: round?.reports.length ?? 0,
    };
  }

  const timed = ["opening_vote", "discussion", "final_vote"].includes(state.phase);
  const progressPhase =
    ["submit", "opening_vote", "final_vote"].includes(state.phase) ||
    (state.phase === "keep" && state.settings.authorReveal !== "never");
  const result = round?.result;
  const meta: GameMeta = {
    // Keep-vote resolution changes the screen too, so include it.
    stageKey: `${state.phase}:${round?.card.id ?? ""}:${round?.keep?.resolved ? "kept" : ""}`,
    mood: MOODS[state.phase],
    cue:
      state.phase === "opening_vote"
        ? "card"
        : state.phase === "split"
          ? "reveal"
          : state.phase === "result"
            ? result && result.movedToA + result.movedToB > 0
              ? "sting"
              : "thud"
            : state.phase === "keep" && round?.keep?.resolved
              ? round.keep.kept
                ? "sting"
                : "thud"
              : state.phase === "recap"
                ? "fanfare"
                : null,
    endsAt: state.timer.endsAt,
    pausedMs: state.timer.pausedMs,
    timerTotal: timed || state.phase === "split" || state.phase === "keep" ? state.timer.total : null,
    doneIds: progressPhase ? stats.filter((s) => s.done).map((s) => s.id) : null,
    scores: state.phase === "submit" ? null : Object.fromEntries(stats.map((s) => [s.id, s.score])),
    intense: state.phase === "discussion",
    hideStrip: state.phase === "result" || state.phase === "recap",
    badge: roundView ? `Card ${roundView.number} of ${roundView.total}` : undefined,
    accent: round
      ? round.card.source === "custom"
        ? "#ff5fa2"
        : round.card.source === "house"
          ? "#3ee0a1"
          : DECKS.find((d) => d.id === round.card.deck)?.accent
      : undefined,
  };

  return {
    meta,
    phase: state.phase,
    phaseId: state.phaseId,
    settings: state.settings,
    stats,
    submitProgress,
    reviewCount: state.submissions.length,
    round: roundView,
    recap: state.phase === "recap" ? buildRecap(state, ctx, nameOf) : null,
    me,
    host,
  };
}

function buildRecap(state: SwayState, ctx: GameCtx, nameOf: (id?: string) => string): RecapView {
  const played = state.history.filter((h) => !h.skipped && h.result);
  const stat = (id: string) => state.stats[id] ?? { score: 0, persuasion: 0, openness: 0 };
  const leaders = (key: "persuasion" | "openness") => {
    const best = Math.max(0, ...ctx.players.map((p) => stat(p.id)[key]));
    return best === 0 ? [] : ctx.players.filter((p) => stat(p.id)[key] === best).map((p) => ({ name: p.name, points: best }));
  };

  let biggestSwing: RecapView["biggestSwing"] = null;
  let closestSplit: RecapView["closestSplit"] = null;
  let bestKept: RecapView["bestKept"] = null;
  for (const h of played) {
    const r = h.result!;
    const moved = r.movedToA + r.movedToB;
    if (moved > 0 && (!biggestSwing || moved > biggestSwing.moved)) biggestSwing = { card: publicCard(h.card), moved };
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

  const authors =
    state.settings.authorReveal !== "never"
      ? played.filter((h) => h.card.source === "custom").map((h) => ({ card: publicCard(h.card), author: nameOf(h.card.authorId) }))
      : [];

  return {
    scores: [...ctx.players]
      .sort((a, b) => stat(b.id).score - stat(a.id).score)
      .map((p) => ({ id: p.id, name: p.name, avatar: p.avatar, color: p.color, ...stat(p.id) })),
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
