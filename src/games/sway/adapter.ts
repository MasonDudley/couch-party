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
