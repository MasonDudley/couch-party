// The hub-level snapshot every screen receives; the running game adds its own
// per-viewer view underneath (`game.view`).

import { DEFAULT_SOUND, isConnected, makeCtx, moduleFor, settingsFor } from "./engine";
import type { GameView } from "./module";
import type { GameId, HubState, Presence, SoundLevels, Viewer } from "./types";

export interface HubPlayerView {
  id: string;
  name: string;
  avatar: string;
  color: string;
  connected: boolean;
  isHost: boolean;
  trophies: number;
}

export interface HubView {
  code: string;
  now: number;
  version: number;
  viewer: "display" | "player" | "spectator";
  /** Room-scoped read-only spectator token, exposed only to seated players. */
  spectatorToken: string | null;
  players: HubPlayerView[];
  hostId: string | null;
  hasHouseDeck: boolean;
  houseCount: number;
  sound: SoundLevels;
  movedTo: string | null;
  allowLateJoin: boolean;
  /** No shared TV: phones show the room screen themselves. */
  noTv: boolean;
  selectedGame: GameId;
  /** Settings of the selected (or running) game. */
  settings: unknown;
  gameNumber: number;
  game: null | {
    id: GameId;
    finished: boolean;
    view: GameView;
  };
  me: null | { id: string; name: string; avatar: string; color: string; isHost: boolean; trophies: number };
}

export function buildHubView(hub: HubState, actor: Viewer, presence: Presence, now: number, version: number): HubView {
  const viewerId = actor.kind === "player" ? actor.id : null;
  const players = hub.players.map((p) => ({
    id: p.id,
    name: p.name,
    avatar: p.avatar,
    color: p.color,
    connected: isConnected(presence, p.id, now),
    isHost: p.id === hub.hostId,
    trophies: p.trophies,
  }));
  const meP = viewerId ? players.find((p) => p.id === viewerId) : null;

  let game: HubView["game"] = null;
  if (hub.game) {
    const m = moduleFor(hub.game.id);
    game = {
      id: hub.game.id,
      finished: m.finished(hub.game.state),
      view: m.view(hub.game.state, viewerId, makeCtx(hub, presence, now)),
    };
  }

  return {
    code: hub.code,
    now,
    version,
    viewer: actor.kind,
    spectatorToken: actor.kind === "player" ? (hub.spectatorToken ?? null) : null,
    players,
    hostId: hub.hostId,
    hasHouseDeck: Boolean(hub.houseKeyHash),
    houseCount: hub.houseCount,
    sound: hub.sound ?? DEFAULT_SOUND,
    movedTo: hub.movedTo ?? null,
    allowLateJoin: hub.allowLateJoin,
    noTv: hub.noTv ?? false,
    selectedGame: hub.selectedGame,
    settings: settingsFor(hub, hub.game?.id ?? hub.selectedGame),
    gameNumber: hub.gameNumber,
    game,
    me: meP
      ? { id: meP.id, name: meP.name, avatar: meP.avatar, color: meP.color, isHost: meP.isHost, trophies: meP.trophies }
      : null,
  };
}
