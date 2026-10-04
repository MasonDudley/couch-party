// The hub: one room, many games. Owns players, host, presence, sound, and
// trophies, and forwards game actions to whichever game is running.

import { GAME_INFO } from "@/games/catalog";
import { MODULES } from "@/games/modules";
import { clampText, GameError, num, obj, str } from "./kit";
import type { GameCtx, GameModule } from "./module";
import type { Actor, GameId, HouseSaveCard, HubState, Presence, SoundLevels } from "./types";

export const MAX_PLAYERS = 12;
export const CONNECTED_MS = 15_000;
export const HOST_GRACE_MS = 30_000;
export const NAME_MAX = 16;
export const DEFAULT_SOUND: SoundLevels = { music: 0.45, sfx: 0.7, muted: false };

export function isConnected(presence: Presence, id: string, now: number) {
  const seen = presence[id];
  return seen !== undefined && now - seen < CONNECTED_MS;
}

export function moduleFor(id: GameId): GameModule {
  const m = MODULES[id];
  if (!m || !GAME_INFO[id]?.ready) throw new GameError("That game isn't available yet.");
  return m;
}

export function createHubState(input: {
  code: string;
  displayTokenHash: string;
  houseKeyHash: string | null;
  houseCount: number;
  now: number;
  carryOver?: Pick<HubState, "selectedGame" | "gameSettings" | "sound" | "allowLateJoin" | "noTv">;
  noTv?: boolean;
}): HubState {
  return {
    hubVersion: 2,
    code: input.code,
    createdAt: input.now,
    displayTokenHash: input.displayTokenHash,
    houseKeyHash: input.houseKeyHash,
    houseCount: input.houseCount,
    players: [],
    hostId: null,
    hostAwaySince: null,
    sound: input.carryOver?.sound ?? { ...DEFAULT_SOUND },
    allowLateJoin: input.carryOver?.allowLateJoin ?? true,
    noTv: input.noTv ?? input.carryOver?.noTv ?? false,
    selectedGame: input.carryOver?.selectedGame ?? "sway",
    gameSettings: structuredClone(input.carryOver?.gameSettings ?? {}),
    game: null,
    gameNumber: 0,
    pendingHouseSaves: [],
  };
}

export function addPlayer(
  hub: HubState,
  input: { id: string; name: string; avatar: string; color: string; tokenHash: string },
  now: number,
) {
  const name = clampText(input.name, NAME_MAX);
  if (!name) throw new GameError("Enter a display name.");
  if (hub.players.length >= MAX_PLAYERS) throw new GameError("This room is full.", 409);
  const midGame = hub.game && !moduleFor(hub.game.id).finished(hub.game.state);
  if (midGame && !hub.allowLateJoin) throw new GameError("A game is in progress and the host has locked the room.", 409);
  let unique = name;
  for (let n = 2; hub.players.some((p) => p.name.toLowerCase() === unique.toLowerCase()); n++) {
    unique = `${name.slice(0, NAME_MAX - 2)} ${n}`;
  }
  hub.players.push({
    id: input.id,
    name: unique,
    avatar: input.avatar.slice(0, 8) || "🙂",
    color: /^#[0-9a-f]{6}$/i.test(input.color) ? input.color : "#f4b740",
    tokenHash: input.tokenHash,
    joinedAt: now,
    trophies: 0,
  });
  if (!hub.hostId) hub.hostId = input.id;
}

export function makeCtx(hub: HubState, presence: Presence, now: number, houseCards: HouseSaveCard[] = []): GameCtx {
  return {
    now,
    players: hub.players,
    hostId: hub.hostId,
    connected: (id) => isConnected(presence, id, now),
    isHost: (actor) => actor.kind === "player" && actor.id === hub.hostId,
    rand: Math.random,
    houseCards,
    saveHouse: (cards) => {
      if (hub.houseKeyHash) hub.pendingHouseSaves.push(...cards);
    },
  };
}

/** Current settings for a game (stored values are re-validated every time). */
export function settingsFor(hub: HubState, id: GameId): unknown {
  const m = MODULES[id];
  if (!m) return null;
  return m.patchSettings(m.defaultSettings, hub.gameSettings[id] ?? {});
}

function requireHost(hub: HubState, actor: Actor) {
  if (actor.kind !== "player" || actor.id !== hub.hostId) throw new GameError("Only the host can do that.", 403);
}

function awardTrophies(hub: HubState) {
  const g = hub.game;
  if (!g || g.awarded) return;
  const m = moduleFor(g.id);
  if (!m.finished(g.state)) return;
  g.awarded = true;
  for (const id of m.winners(g.state)) {
    const p = hub.players.find((x) => x.id === id);
    if (p) p.trophies += 1;
  }
}

export interface HubActionContext {
  now: number;
  presence: Presence;
  houseCards?: HouseSaveCard[];
}

export function applyHubAction(hub: HubState, actor: Actor, raw: unknown, c: HubActionContext) {
  const a = obj(raw);
  const ctx = makeCtx(hub, c.presence, c.now, c.houseCards);
  const running = hub.game && !moduleFor(hub.game.id).finished(hub.game.state);

  switch (a.type) {
    case "selectGame": {
      requireHost(hub, actor);
      if (running) throw new GameError("Finish or end the current game first.");
      const id = str(a.game) as GameId;
      moduleFor(id);
      hub.selectedGame = id;
      hub.game = null;
      return;
    }

    case "gameSettings": {
      requireHost(hub, actor);
      if (running) throw new GameError("Settings can only change between games.");
      const m = moduleFor(hub.selectedGame);
      hub.gameSettings[hub.selectedGame] = m.patchSettings(settingsFor(hub, hub.selectedGame), a.patch);
      return;
    }

    case "startGame": {
      requireHost(hub, actor);
      if (running) return; // already started; idempotent
      const m = moduleFor(hub.selectedGame);
      if (hub.players.length < m.minPlayers) {
        throw new GameError(`${GAME_INFO[m.id].name} needs at least ${m.minPlayers} players.`);
      }
      hub.game = { id: m.id, state: m.start(settingsFor(hub, m.id), ctx), awarded: false };
      hub.gameNumber += 1;
      awardTrophies(hub);
      return;
    }

    case "endGame": {
      requireHost(hub, actor);
      if (!hub.game || !running) return;
      moduleFor(hub.game.id).end(hub.game.state, ctx);
      awardTrophies(hub);
      return;
    }

    case "backToLobby": {
      requireHost(hub, actor);
      hub.game = null;
      return;
    }

    case "game": {
      if (!hub.game) throw new GameError("No game is running.", 409);
      moduleFor(hub.game.id).apply(hub.game.state, actor, a.action, ctx);
      awardTrophies(hub);
      return;
    }

    case "passHost": {
      requireHost(hub, actor);
      const id = str(a.playerId);
      if (!hub.players.some((p) => p.id === id)) throw new GameError("That player isn't in the room.", 404);
      hub.hostId = id;
      hub.hostAwaySince = null;
      return;
    }

    case "removePlayer": {
      // For people who left (or bots). Their phone falls back to the join screen.
      requireHost(hub, actor);
      const id = str(a.playerId);
      if (id === hub.hostId) throw new GameError("Pass host to someone else before leaving.");
      if (!hub.players.some((p) => p.id === id)) return; // already gone
      hub.players = hub.players.filter((p) => p.id !== id);
      if (hub.game) moduleFor(hub.game.id).onPlayerRemoved?.(hub.game.state, id, makeCtx(hub, c.presence, c.now));
      return;
    }

    case "sound": {
      // Allowed any time: it only affects the TV's speakers.
      requireHost(hub, actor);
      const p = obj(a.patch);
      const level = (v: unknown, fallback: number) => (typeof v === "number" && Number.isFinite(v) ? Math.min(1, Math.max(0, v)) : fallback);
      hub.sound = {
        music: level(p.music, hub.sound.music),
        sfx: level(p.sfx, hub.sound.sfx),
        muted: typeof p.muted === "boolean" ? p.muted : hub.sound.muted,
      };
      return;
    }

    case "lateJoin": {
      requireHost(hub, actor);
      hub.allowLateJoin = Boolean(a.allow);
      return;
    }

    case "rename": {
      if (actor.kind !== "player") throw new GameError("Players only.", 403);
      const p = hub.players.find((x) => x.id === actor.id);
      if (!p) return;
      const name = clampText(a.name, NAME_MAX);
      if (name) p.name = name;
      if (typeof a.avatar === "string" && a.avatar) p.avatar = a.avatar.slice(0, 8);
      if (typeof a.color === "string" && /^#[0-9a-f]{6}$/i.test(a.color)) p.color = a.color;
      return;
    }

    default:
      void num;
      throw new GameError("Unknown action.");
  }
}

/** Presence- and time-driven upkeep: host succession, game timers, trophies. */
export function maintainHub(hub: HubState, presence: Presence, now: number) {
  if (hub.players.length > 0) {
    if (!hub.hostId || !hub.players.some((p) => p.id === hub.hostId)) {
      hub.hostId = [...hub.players].sort((a, b) => a.joinedAt - b.joinedAt)[0].id;
      hub.hostAwaySince = null;
    } else if (isConnected(presence, hub.hostId, now)) {
      hub.hostAwaySince = null;
    } else if (hub.hostAwaySince === null) {
      hub.hostAwaySince = now;
    } else if (now - hub.hostAwaySince >= HOST_GRACE_MS) {
      const next = hub.players
        .filter((p) => p.id !== hub.hostId && isConnected(presence, p.id, now))
        .sort((a, b) => a.joinedAt - b.joinedAt)[0];
      if (next) {
        hub.hostId = next.id;
        hub.hostAwaySince = null;
      }
    }
  }
  if (hub.game) {
    const m = moduleFor(hub.game.id);
    if (!m.finished(hub.game.state)) m.maintain(hub.game.state, makeCtx(hub, presence, now));
    awardTrophies(hub);
  }
}
