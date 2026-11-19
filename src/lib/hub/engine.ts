// Room & hub state transitions: lobby, game picker, host succession, sound,
// trophies, and dispatching into the active game module.

import { MODULES } from "@/games/modules";
import { GameError, obj, str } from "./kit";
import type { GameCtx, GameModule } from "./module";
import type { Actor, GameId, HouseSaveCard, HubState, Presence, SoundLevels } from "./types";

export const MAX_PLAYERS = 12;
export const CONNECTED_MS = 15_000;
/** How long an offline host keeps host while the room is waiting on them. */
export const HOST_GRACE_MS = 30_000;
/** …and while a game runs on its own clock (phones lock during long debates). */
export const HOST_GRACE_PLAYING_MS = 120_000;
export const NAME_MAX = 16;
export const DEFAULT_SOUND: SoundLevels = { music: 0.45, sfx: 0.7, muted: false };

export function moduleFor(id: GameId): GameModule {
  const m = MODULES[id];
  if (!m) throw new GameError("That game isn't available yet.");
  return m;
}

/** Normalize saved settings, including partial settings from older rooms. */
export function settingsFor(hub: HubState, id: GameId) {
  const m = moduleFor(id);
  return m.patchSettings(structuredClone(m.defaultSettings), hub.gameSettings[id]);
}

export function isConnected(presence: Presence, id: string, now: number): boolean {
  const last = presence[id];
  return typeof last === "number" && now - last <= CONNECTED_MS;
}

export function createHubState(input: {
  code: string;
  displayTokenHash: string;
  spectatorToken?: string;
  houseKeyHash: string | null;
  houseCount: number;
  now: number;
  noTv?: boolean;
  carryOver?: Pick<HubState, "selectedGame" | "gameSettings" | "sound" | "noTv">;
}): HubState {
  const settings: Partial<Record<GameId, unknown>> = {};
  for (const [id, m] of Object.entries(MODULES)) {
    if (m) settings[id as GameId] = structuredClone(m.defaultSettings);
  }
  if (input.carryOver) {
    for (const [id, s] of Object.entries(input.carryOver.gameSettings)) {
      const m = MODULES[id as GameId];
      if (m && s) settings[id as GameId] = m.patchSettings(structuredClone(m.defaultSettings), s);
    }
  }
  return {
    hubVersion: 2,
    code: input.code,
    createdAt: input.now,
    displayTokenHash: input.displayTokenHash,
    ...(input.spectatorToken ? { spectatorToken: input.spectatorToken } : {}),
    houseKeyHash: input.houseKeyHash,
    houseCount: input.houseCount,
    noTv: input.noTv ?? input.carryOver?.noTv ?? false,
    players: [],
    hostId: null,
    hostAwaySince: null,
    awayHostId: null,
    allowLateJoin: true,
    sound: input.carryOver ? { ...input.carryOver.sound } : { ...DEFAULT_SOUND },
    selectedGame: input.carryOver?.selectedGame ?? "sway",
    gameSettings: settings,
    gameNumber: 0,
    game: null,
    pendingHouseSaves: [],
  };
}

function uniqueName(hub: HubState, name: string, selfId?: string) {
  let unique = name;
  for (let n = 2; hub.players.some((p) => p.id !== selfId && p.name.toLowerCase() === unique.toLowerCase()); n++) {
    const suffix = ` ${n}`;
    unique = `${name.slice(0, NAME_MAX - suffix.length).trimEnd()}${suffix}`;
  }
  return unique;
}

export function addPlayer(
  hub: HubState,
  input: { id: string; name: string; avatar: string; color: string; tokenHash: string; clientHashes?: string[] },
  now: number,
) {
  const clientHashes = [...new Set((input.clientHashes ?? []).filter(Boolean))];
  if (
    hub.removedTokenHashes?.includes(input.tokenHash) ||
    clientHashes.some((h) => hub.removedClientHashes?.includes(h))
  ) {
    throw new GameError("You were removed from this room.", 403, "removed");
  }
  const name = input.name.trim().replace(/\s+/g, " ").slice(0, NAME_MAX);
  if (!name) throw new GameError("Enter your name to join.");
  if (hub.players.length >= MAX_PLAYERS) throw new GameError("This room is full.", 409);
  if (!hub.allowLateJoin) throw new GameError("The host has locked the room.", 409);
  hub.players.push({
    id: input.id,
    name: uniqueName(hub, name),
    avatar: input.avatar.slice(0, 8) || "🙂",
    color: /^#[0-9a-f]{6}$/i.test(input.color) ? input.color : "#f4b740",
    tokenHash: input.tokenHash,
    ...(clientHashes.length > 0 ? { clientHashes } : {}),
    joinedAt: now,
    trophies: 0,
  });
  if (!hub.hostId) hub.hostId = input.id;
}

export function makeCtx(
  hub: HubState,
  presence: Presence,
  now: number,
  houseCards: HouseSaveCard[] = [],
  receivedAt?: number,
): GameCtx {
  return {
    now,
    receivedAt: receivedAt === undefined ? undefined : Math.min(now, receivedAt),
    players: hub.players,
    hostId: hub.hostId,
    noTv: hub.noTv ?? false,
    connected: (id) => isConnected(presence, id, now),
    isHost: (actor) => actor.kind === "player" && actor.id === hub.hostId,
    rand: Math.random,
    houseCards,
    saveHouse: (cards) => {
      if (hub.houseKeyHash) hub.pendingHouseSaves.push(...cards);
    },
  };
}

function requireHost(hub: HubState, actor: Actor) {
  if (actor.kind !== "player" || actor.id !== hub.hostId) {
    throw new GameError("Only the host can do that.", 403);
  }
}

function awardTrophies(hub: HubState) {
  if (!hub.game || hub.game.awarded) return;
  const m = moduleFor(hub.game.id);
  if (!m.finished(hub.game.state)) return;
  for (const id of m.winners(hub.game.state)) {
    const p = hub.players.find((x) => x.id === id);
    if (p) p.trophies += 1;
  }
  hub.game.awarded = true;
}

export interface HubActionContext {
  now: number;
  presence: Presence;
  houseCards?: HouseSaveCard[];
  receivedAt?: number;
}

export function applyHubAction(hub: HubState, actor: Actor, raw: unknown, c: HubActionContext) {
  const a = obj(raw);
  const ctx = makeCtx(hub, c.presence, c.now, c.houseCards, c.receivedAt);
  const running = hub.game && !moduleFor(hub.game.id).finished(hub.game.state);

  switch (a.type) {
    case "selectGame": {
      requireHost(hub, actor);
      if (running) throw new GameError("Finish or end the current game first.");
      const id = str(a.game) as GameId;
      const m = moduleFor(id);
      hub.selectedGame = id;
      hub.game = null;
      hub.awayHostId = null;
      hub.gameSettings[id] ??= structuredClone(m.defaultSettings);
      return;
    }

    case "gameSettings": {
      requireHost(hub, actor);
      if (running) throw new GameError("Settings can only change between games.");
      const id = (str(a.game) || hub.selectedGame) as GameId;
      const m = moduleFor(id);
      const cur = settingsFor(hub, id);
      hub.gameSettings[id] = m.patchSettings(cur, a.patch);
      hub.awayHostId = null;
      return;
    }

    case "startGame": {
      requireHost(hub, actor);
      const id = (str(a.game) || hub.selectedGame) as GameId;
      const m = moduleFor(id);
      if (hub.players.length < m.minPlayers) {
        throw new GameError(`Need at least ${m.minPlayers} players to start.`);
      }
      hub.selectedGame = id;
      hub.awayHostId = null;
      const settings = settingsFor(hub, id);
      hub.gameSettings[id] = settings;
      hub.gameNumber = (hub.gameNumber ?? 0) + 1;
      hub.game = { id, state: m.start(structuredClone(settings), ctx), awarded: false };
      awardTrophies(hub);
      return;
    }

    case "endGame": {
      requireHost(hub, actor);
      if (!hub.game || !running) return;
      hub.awayHostId = null;
      // The host may end without crowning anyone (e.g. a game cut short).
      if (a.award === false) hub.game.awarded = true;
      moduleFor(hub.game.id).end(hub.game.state, ctx);
      awardTrophies(hub);
      return;
    }

    case "backToLobby": {
      requireHost(hub, actor);
      hub.awayHostId = null;
      hub.game = null;
      return;
    }

    case "game": {
      if (!hub.game) throw new GameError("No game is running.", 409);
      // Phones tag game actions with the game they were looking at, so a late or
      // retried request can't land in the next game once its phase ids line up.
      if (a.gameNumber !== undefined && a.gameNumber !== hub.gameNumber) {
        throw new GameError("That game has ended.", 409);
      }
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
      hub.awayHostId = null;
      return;
    }

    case "removePlayer": {
      requireHost(hub, actor);
      const id = str(a.playerId);
      if (id === hub.hostId) throw new GameError("Pass host to someone else before leaving.");
      const removed = hub.players.find((p) => p.id === id);
      if (!removed) return; // already gone
      hub.players = hub.players.filter((p) => p.id !== id);
      if (a.block === true) {
        hub.removedTokenHashes ??= [];
        if (!hub.removedTokenHashes.includes(removed.tokenHash)) {
          hub.removedTokenHashes.push(removed.tokenHash);
        }
        if (removed.clientHashes?.length) {
          hub.removedClientHashes ??= [];
          for (const h of removed.clientHashes) {
            if (!hub.removedClientHashes.includes(h)) hub.removedClientHashes.push(h);
          }
        }
      }
      hub.awayHostId = null;
      if (hub.game) moduleFor(hub.game.id).onPlayerRemoved?.(hub.game.state, id, makeCtx(hub, c.presence, c.now));
      maintainHub(hub, c.presence, c.now);
      return;
    }

    case "leave": {
      if (actor.kind !== "player") throw new GameError("Players only.", 403);
      const id = actor.id;
      if (!hub.players.some((p) => p.id === id)) return; // already gone
      hub.players = hub.players.filter((p) => p.id !== id);
      if (hub.awayHostId === id) hub.awayHostId = null;
      if (hub.hostId === id) {
        const next =
          hub.players
            .filter((p) => isConnected(c.presence, p.id, c.now))
            .sort((a, b) => a.joinedAt - b.joinedAt)[0] ??
          [...hub.players].sort((a, b) => a.joinedAt - b.joinedAt)[0];
        hub.hostId = next?.id ?? null;
        hub.hostAwaySince = null;
        if (!next || next.id === hub.awayHostId) hub.awayHostId = null;
      }
      if (hub.game) moduleFor(hub.game.id).onPlayerRemoved?.(hub.game.state, id, makeCtx(hub, c.presence, c.now));
      maintainHub(hub, c.presence, c.now);
      return;
    }

    case "lateJoin": {
      requireHost(hub, actor);
      hub.awayHostId = null;
      hub.allowLateJoin = Boolean(a.allow);
      return;
    }

    case "sound": {
      requireHost(hub, actor);
      hub.awayHostId = null;
      const s = obj(a.patch);
      const clamp01 = (v: unknown, cur: number) =>
        typeof v === "number" && Number.isFinite(v) ? Math.max(0, Math.min(1, v)) : cur;
      hub.sound = {
        music: clamp01(s.music, hub.sound.music),
        sfx: clamp01(s.sfx, hub.sound.sfx),
        muted: typeof s.muted === "boolean" ? s.muted : hub.sound.muted,
      };
      return;
    }

    case "rename": {
      if (actor.kind !== "player") throw new GameError("Players only.", 403);
      const p = hub.players.find((x) => x.id === actor.id);
      if (!p) return;
      const name = str(a.name).trim().replace(/\s+/g, " ").slice(0, NAME_MAX);
      if (name) p.name = uniqueName(hub, name, p.id);
      if (typeof a.avatar === "string" && a.avatar) p.avatar = a.avatar.slice(0, 8);
      if (typeof a.color === "string" && /^#[0-9a-f]{6}$/i.test(a.color)) p.color = a.color;
      return;
    }

    default:
      throw new GameError("Unknown room action.");
  }
}

/**
 * Whether the room is stuck until the host acts: the lobby, a finished game, a
 * paused timer, or a step with no clock (reveals the host advances).
 */
function waitingOnHost(hub: HubState, presence: Presence, now: number) {
  if (!hub.game) return true;
  const m = moduleFor(hub.game.id);
  if (m.finished(hub.game.state)) return true;
  const meta = m.view(hub.game.state, null, makeCtx(hub, presence, now)).meta;
  return Boolean(meta.hostCue) || meta.pausedMs !== null || meta.endsAt === null;
}

/** Presence- and time-driven upkeep: host succession, game timers, trophies. */
export function maintainHub(hub: HubState, presence: Presence, now: number) {
  if (hub.players.length > 0) {
    const away = hub.awayHostId ? hub.players.find((p) => p.id === hub.awayHostId) : undefined;
    if (hub.awayHostId && !away) hub.awayHostId = null;
    if (!hub.hostId || !hub.players.some((p) => p.id === hub.hostId)) {
      hub.hostId = [...hub.players].sort((a, b) => a.joinedAt - b.joinedAt)[0].id;
      hub.hostAwaySince = null;
    } else if (away && away.id !== hub.hostId && isConnected(presence, away.id, now)) {
      // The original host is back: hand host back to them.
      hub.hostId = away.id;
      hub.awayHostId = null;
      hub.hostAwaySince = null;
    } else if (isConnected(presence, hub.hostId, now)) {
      hub.hostAwaySince = null;
    } else if (hub.hostAwaySince === null) {
      hub.hostAwaySince = now;
    } else if (now - hub.hostAwaySince >= (waitingOnHost(hub, presence, now) ? HOST_GRACE_MS : HOST_GRACE_PLAYING_MS)) {
      const next = hub.players
        .filter((p) => p.id !== hub.hostId && isConnected(presence, p.id, now))
        .sort((a, b) => a.joinedAt - b.joinedAt)[0];
      if (next) {
        // Remember the first host who dropped, not a stand-in who also dropped.
        hub.awayHostId ??= hub.hostId;
        hub.hostId = next.id;
        hub.hostAwaySince = null;
      }
    }
  } else {
    hub.hostId = null;
    hub.hostAwaySince = null;
    hub.awayHostId = null;
    hub.allowLateJoin = true;
  }
  if (hub.game) {
    const m = moduleFor(hub.game.id);
    if (!m.finished(hub.game.state)) m.maintain(hub.game.state, makeCtx(hub, presence, now));
    awardTrophies(hub);
  }
}
