// Sway's screens were written against a single combined view; this rebuilds
// that shape from the hub view plus Sway's own view.

import type { HubView } from "@/lib/hub/view";
import type { Settings, Side } from "./types";
import type { PublicCard, RecapView, SwayView } from "./view";

export type { PublicCard, RecapView };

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
  done: boolean;
  trophies: number;
}

export interface RoomView extends Omit<SwayView, "meta" | "stats" | "me"> {
  code: string;
  now: number;
  version: number;
  viewer: "display" | "player";
  noTv: boolean;
  phaseEndsAt: number | null;
  pausedRemainingMs: number | null;
  timerTotal: number | null;
  settings: Settings;
  players: PublicPlayer[];
  hostId: string | null;
  houseCount: number;
  gameNumber: number;
  me: null | (NonNullable<SwayView["me"]> & {
    id: string;
    name: string;
    avatar: string;
    color: string;
    isHost: boolean;
    openingVote: Side | null;
  });
}

export function toRoomView(hub: HubView, g: SwayView): RoomView {
  const stat = Object.fromEntries(g.stats.map((s) => [s.id, s]));
  return {
    code: hub.code,
    now: hub.now,
    version: hub.version,
    viewer: hub.viewer,
    noTv: hub.noTv,
    phase: g.phase,
    phaseId: g.phaseId,
    phaseEndsAt: g.meta.endsAt,
    pausedRemainingMs: g.meta.pausedMs,
    timerTotal: g.meta.timerTotal,
    settings: g.settings,
    players: hub.players.map((p) => ({
      ...p,
      score: stat[p.id]?.score ?? 0,
      persuasion: stat[p.id]?.persuasion ?? 0,
      openness: stat[p.id]?.openness ?? 0,
      spectator: stat[p.id]?.spectator ?? false,
      done: stat[p.id]?.done ?? false,
    })),
    hostId: hub.hostId,
    houseCount: hub.houseCount,
    gameNumber: hub.gameNumber,
    submitProgress: g.submitProgress,
    reviewCount: g.reviewCount,
    round: g.round,
    recap: g.recap,
    host: g.host,
    me: hub.me && g.me ? { ...hub.me, ...g.me } : null,
  };
}

export function cardTitle(card: { format: string; text?: string; sideA?: string; sideB?: string }) {
  return card.format === "versus" ? `${card.sideA} vs ${card.sideB}` : `“${card.text}”`;
}

export function swayHighlights(r: RecapView): { icon: string; title: string; body: string }[] {
  const names = (list: { name: string }[]) =>
    list.length === r.scores.length && list.length > 2
      ? "Everyone"
      : list.length > 3
        ? `${list
            .slice(0, 3)
            .map((x) => x.name)
            .join(", ")} +${list.length - 3}`
        : list.map((x) => x.name).join(" & ");
  const tiles: { icon: string; title: string; body: string }[] = [];
  if (r.mostPersuasive.length)
    tiles.push({
      icon: "🗣️",
      title: "Most persuasive",
      body: `${names(r.mostPersuasive)} · ${r.mostPersuasive[0].points} pt${r.mostPersuasive[0].points === 1 ? "" : "s"}`,
    });
  if (r.mostOpen.length)
    tiles.push({
      icon: "🧠",
      title: "Most open-minded",
      body: `${names(r.mostOpen)} · changed sides ${r.mostOpen[0].points}×`,
    });
  if (r.biggestSwing)
    tiles.push({ icon: "🌪️", title: "Biggest swing", body: `${cardTitle(r.biggestSwing.card)} · ${r.biggestSwing.moved} moved` });
  if (r.closestSplit)
    tiles.push({ icon: "⚖️", title: "Most divided", body: `${cardTitle(r.closestSplit.card)} · ${r.closestSplit.a}–${r.closestSplit.b}` });
  if (r.bestKept) tiles.push({ icon: "💎", title: "Room favorite", body: `${cardTitle(r.bestKept.card)} · ${r.bestKept.percent}% keep` });
  if (r.kept.length) tiles.push({ icon: "🗃️", title: "New house cards", body: `${r.kept.length} added to your house deck` });
  return tiles;
}
