import "server-only";
import { createHash, randomBytes, randomInt } from "node:crypto";
import { after } from "next/server";
import { trackChanges } from "@/lib/hub/changes";
import { GameError } from "@/lib/hub/kit";
import { addPlayer, applyHubAction, createHubState, isConnected, maintainHub, moduleFor } from "@/lib/hub/engine";
import { buildHubView, type HubView } from "@/lib/hub/view";
import type { Actor, GameId, HouseSaveCard, HubState, Presence, Viewer } from "@/lib/hub/types";
import { GAME_INFO } from "@/games/catalog";
import { ARCADE_IDS, type State as ArcadeState } from "@/games/arcade/module";
import type { Chain as DoodleChain, State as DoodleState } from "@/games/doodle/module";
import { secretsEqual } from "./http";
import { FEEDBACK_CATEGORIES, getStore, type FeedbackCategory, type Store } from "./store";

const CODE_ALPHABET = "BCDFGHJKLMNPQRSTVWXZ";
export const ROOM_TTL_MS = 6 * 60 * 60 * 1000;
const ROOM_CREATE_LIMIT = 30;
const WRITE_ATTEMPTS = 20;
const PRESENCE_REFRESH_MS = 5_000;

// Per-IP sliding-window rate limits on the spectator GET path.
const SPECTATOR_WINDOW_MS = 60_000;
export const SPECTATOR_GET_LIMIT = 180;
export const SPECTATOR_FAIL_LIMIT = 30;
const MAX_RATE_TRACKED_IPS = 5_000;
const ARCADE_ID_SET = new Set<string>(ARCADE_IDS);
export const DISPLAY_NOTIFY_THROTTLE_MS = 1_500;
const MAX_NOTIFY_TRACKED_ROOMS = 5_000;

interface SpectatorRateState {
  gets: Map<string, number[]>;
  fails: Map<string, number[]>;
}

const globalForRateLimit = globalThis as unknown as {
  __cpSpectatorLimits?: SpectatorRateState;
  __cpRoomLocks?: Map<string, Promise<void>>;
  __cpDisplayNotifyAt?: Map<string, number>;
};

function roomLocks(): Map<string, Promise<void>> {
  return (globalForRateLimit.__cpRoomLocks ??= new Map());
}

function displayNotifyAt(): Map<string, number> {
  return (globalForRateLimit.__cpDisplayNotifyAt ??= new Map());
}

/**
 * Serialize in-process mutations for a given room code so concurrent requests
 * hitting the same Node instance execute cleanly without CAS retry storms.
 * Cross-instance safety still relies on the store's versioned CAS write.
 */
async function withRoomLock<T>(code: string, fn: () => Promise<T>): Promise<T> {
  const locks = roomLocks();
  const prev = locks.get(code) ?? Promise.resolve();
  let release!: () => void;
  const next = new Promise<void>((r) => {
    release = r;
  });
  const chained = prev.then(() => next);
  locks.set(code, chained);
  await prev;
  try {
    return await fn();
  } finally {
    release();
    if (locks.get(code) === chained) locks.delete(code);
  }
}

function spectatorRateState(): SpectatorRateState {
  return (globalForRateLimit.__cpSpectatorLimits ??= { gets: new Map(), fails: new Map() });
}

function pruneTimestamps(list: number[] | undefined, cutoff: number): number[] {
  if (!list || list.length === 0) return [];
  let i = 0;
  while (i < list.length && list[i] <= cutoff) i++;
  return i === 0 ? list : list.slice(i);
}

function isRateLimited(map: Map<string, number[]>, key: string, limit: number, now: number): boolean {
  const fresh = pruneTimestamps(map.get(key), now - SPECTATOR_WINDOW_MS);
  if (fresh.length === 0) {
    map.delete(key);
    return false;
  }
  map.set(key, fresh);
  return fresh.length >= limit;
}

function recordRateHit(map: Map<string, number[]>, key: string, now: number) {
  const cutoff = now - SPECTATOR_WINDOW_MS;
  const fresh = pruneTimestamps(map.get(key), cutoff);
  fresh.push(now);
  map.set(key, fresh);
  if (map.size > MAX_RATE_TRACKED_IPS) {
    for (const [k, v] of map) {
      const kept = pruneTimestamps(v, cutoff);
      if (kept.length === 0) map.delete(k);
      else map.set(k, kept);
      if (map.size <= MAX_RATE_TRACKED_IPS) break;
    }
    while (map.size > MAX_RATE_TRACKED_IPS) {
      const oldestKey = map.keys().next().value;
      if (oldestKey === undefined) break;
      map.delete(oldestKey);
    }
  }
}

/** Tests only. */
export function resetSpectatorRateLimits() {
  globalForRateLimit.__cpSpectatorLimits = undefined;
}

/** Tests only. */
export function resetNotifyThrottle() {
  globalForRateLimit.__cpDisplayNotifyAt = undefined;
}

export function hashSecret(value: string) {
  return createHash("sha256").update(value).digest("hex");
}

export function newToken() {
  return randomBytes(24).toString("base64url");
}

function newCode() {
  return Array.from({ length: 4 }, () => CODE_ALPHABET[randomInt(CODE_ALPHABET.length)]).join("");
}

export function normalizeCode(code: string) {
  return code.toUpperCase().replace(/[^A-Z]/g, "").slice(0, 4);
}

/** Lightweight existence check used by /join before sending a player to /play/[code]. */
export async function roomExists(code: string): Promise<boolean> {
  if (code.length !== 4) return false;
  const room = await getStore().getRoom(code);
  return Boolean(room && room.state.hubVersion === 2);
}

// ---------------------------------------------------------------------------
// Realtime ping: tells subscribed clients to refetch. Carries no game data.

async function notify(code: string, version: number, options?: { displayOnly?: boolean }) {
  const url = process.env.SUPABASE_URL ?? process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) return;
  const displayOnly = options?.displayOnly === true;
  const stamps = displayNotifyAt();
  const now = Date.now();
  if (displayOnly) {
    const last = stamps.get(code);
    if (last !== undefined && now - last < DISPLAY_NOTIFY_THROTTLE_MS) return;
  }
  stamps.set(code, now);
  if (stamps.size > MAX_NOTIFY_TRACKED_ROOMS) {
    const cutoff = now - DISPLAY_NOTIFY_THROTTLE_MS;
    for (const [k, t] of stamps) {
      if (t <= cutoff) stamps.delete(k);
      if (stamps.size <= MAX_NOTIFY_TRACKED_ROOMS) break;
    }
    while (stamps.size > MAX_NOTIFY_TRACKED_ROOMS) {
      const oldest = stamps.keys().next().value;
      if (oldest === undefined) break;
      stamps.delete(oldest);
    }
  }
  const payload = displayOnly ? { version, displayOnly: true } : { version };
  try {
    await fetch(`${url}/realtime/v1/api/broadcast`, {
      method: "POST",
      headers: {
        apikey: key,
        ...(key.startsWith("eyJ") ? { Authorization: `Bearer ${key}` } : {}),
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ messages: [{ topic: `room-${code}`, event: "changed", payload }] }),
      signal: AbortSignal.timeout(2000),
    });
  } catch {
  }
}

/**
 * Compact snapshot of non-private hub & Arcade play fields captured before
 * mutating `room.state` in place, avoiding both a full `structuredClone` and
 * an `isDeepStrictEqual` tree walk on every write.
 */
interface ProgressSnapshot {
  arcadeId: string | null;
  gameNumber: number;
  awarded: boolean;
  hostId: string | null;
  awayHostId: string | null | undefined;
  hostAwaySince: number | null;
  movedTo: string | undefined;
  allowLateJoin: boolean;
  noTv: boolean | undefined;
  houseCount: number;
  soundKey: string;
  playersKey: string;
  phase: string | null;
  phaseId: number;
  round: number;
  startedAt: number;
  pausedAt: number | null;
  timerKey: string;
  participantsLen: number;
  doneKey: string;
}

function playersSignature(state: HubState): string {
  let out = `${state.players.length}|`;
  for (const p of state.players) {
    out += `${p.id}:${p.name}:${p.avatar}:${p.color}:${p.trophies};`;
  }
  return out;
}

function captureProgressSnapshot(state: HubState): ProgressSnapshot | null {
  if (!state.game || !ARCADE_ID_SET.has(state.game.id)) return null;
  const g = state.game.state as ArcadeState;
  if (g.phase !== "play") return null;
  let doneKey = "";
  for (const id of g.participants) doneKey += g.players[id]?.done ? "1" : "0";
  const s = state.sound;
  return {
    arcadeId: state.game.id,
    gameNumber: state.gameNumber,
    awarded: state.game.awarded,
    hostId: state.hostId,
    awayHostId: state.awayHostId,
    hostAwaySince: state.hostAwaySince,
    movedTo: state.movedTo,
    allowLateJoin: state.allowLateJoin,
    noTv: state.noTv,
    houseCount: state.houseCount,
    soundKey: `${s.music}:${s.sfx}:${s.muted ? 1 : 0}`,
    playersKey: playersSignature(state),
    phase: g.phase,
    phaseId: g.phaseId,
    round: g.round,
    startedAt: g.startedAt,
    pausedAt: g.pausedAt,
    timerKey: `${g.timer.endsAt ?? ""}:${g.timer.pausedMs ?? ""}:${g.timer.total ?? ""}`,
    participantsLen: g.participants.length,
    doneKey,
  };
}

/**
 * True when a mutation only updated private in-progress Arcade play state
 * (words, drafts, guesses, taps, etc.) without changing the phase, timer,
 * finished count, roster, or host controls. Other phones in a TV room do not
 * display this state, so only the display/room screen needs a throttled ping.
 */
function isPrivateArcadeProgress(before: ProgressSnapshot | null, after: HubState): boolean {
  if (!before || !after.game || after.game.id !== before.arcadeId) return false;
  if (
    before.gameNumber !== after.gameNumber ||
    before.awarded !== after.game.awarded ||
    before.hostId !== after.hostId ||
    before.awayHostId !== after.awayHostId ||
    before.hostAwaySince !== after.hostAwaySince ||
    before.movedTo !== after.movedTo ||
    before.allowLateJoin !== after.allowLateJoin ||
    before.noTv !== after.noTv ||
    before.houseCount !== after.houseCount
  ) {
    return false;
  }
  const s = after.sound;
  if (before.soundKey !== `${s.music}:${s.sfx}:${s.muted ? 1 : 0}`) return false;
  if (before.playersKey !== playersSignature(after)) return false;
  const a = after.game.state as ArcadeState;
  if (
    a.phase !== "play" ||
    before.phaseId !== a.phaseId ||
    before.round !== a.round ||
    before.startedAt !== a.startedAt ||
    before.pausedAt !== a.pausedAt ||
    before.participantsLen !== a.participants.length ||
    before.timerKey !== `${a.timer.endsAt ?? ""}:${a.timer.pausedMs ?? ""}:${a.timer.total ?? ""}`
  ) {
    return false;
  }
  let doneKey = "";
  for (const id of a.participants) doneKey += a.players[id]?.done ? "1" : "0";
  return before.doneKey === doneKey;
}

// ---------------------------------------------------------------------------

function authenticate(state: HubState, token: string | null): Actor | null {
  if (!token) return null;
  const hash = hashSecret(token);
  let matched: Actor | null = null;
  if (secretsEqual(hash, state.displayTokenHash)) matched = { kind: "display" };
  for (const p of state.players) {
    if (secretsEqual(hash, p.tokenHash) && !matched) matched = { kind: "player", id: p.id };
  }
  return matched;
}

/** Strictly for read-only getView() checks — NEVER used in authenticate() or write endpoints. */
function isSpectatorToken(state: HubState, token: string | null): boolean {
  return secretsEqual(token, state.spectatorToken);
}

function unauthenticatedError(state: HubState, token: string | null): GameError {
  if (token && state.removedTokenHashes?.length) {
    const hash = hashSecret(token);
    let removed = false;
    for (const h of state.removedTokenHashes) {
      if (secretsEqual(hash, h)) removed = true;
    }
    if (removed) return new GameError("You were removed from this room.", 403, "removed");
  }
  return new GameError("You're not in this room.", 401);
}

async function loadOrThrow(store: Store, code: string) {
  const room = await store.getRoom(code);
  if (!room || room.state.hubVersion !== 2) throw new GameError("Room not found. Check the code, or it may have expired.", 404);
  return room;
}

function writeBackoff(attempt: number) {
  return new Promise((r) => setTimeout(r, 10 + Math.random() * Math.min(400, 20 * 2 ** attempt)));
}

async function mutate<T>(
  code: string,
  fn: (state: HubState, now: number) => Promise<T> | T,
): Promise<{ state: HubState; version: number; value: T }> {
  return withRoomLock(code, async () => {
    const store = getStore();
    for (let attempt = 0; attempt < WRITE_ATTEMPTS; attempt++) {
      const room = await loadOrThrow(store, code);
      // Both memoryStore and supabaseStore return a fresh unshared HubState on
      // every getRoom(), so mutating through trackChanges avoids an extra
      // full-room structuredClone and isDeepStrictEqual tree walk per write.
      const beforeSnap = captureProgressSnapshot(room.state);
      const tracked = trackChanges(room.state);
      const now = Date.now();
      const value = await fn(tracked.state, now);
      // Cards kept this step get written to the house deck before the state commits,
      // so a failed write leaves them queued for the next attempt.
      const saves = room.state.pendingHouseSaves;
      if (saves.length && room.state.houseKeyHash) {
        await store.addHouse(room.state.houseKeyHash, saves, code);
        tracked.state.houseCount = await store.countHouse(room.state.houseKeyHash);
        tracked.state.pendingHouseSaves = [];
      }
      if (!tracked.changed()) {
        return { state: room.state, version: room.version, value };
      }
      if (await store.updateRoom(code, room.version, room.state)) {
        const displayOnly = isPrivateArcadeProgress(beforeSnap, room.state);
        // after() keeps the ping alive on serverless once the response is sent.
        after(() => notify(code, room.version + 1, { displayOnly }));
        return { state: room.state, version: room.version + 1, value };
      }
      if (attempt + 1 < WRITE_ATTEMPTS) await writeBackoff(attempt);
    }
    throw new GameError("The room is busy. Try again.", 503);
  });
}

export async function createRoom(input: { houseKey: string | null; ip: string; noTv?: boolean }) {
  const store = getStore();
  const ipHash = hashSecret(`ip:${input.ip}`);
  const recent = await store.roomsCreatedSince(ipHash, Date.now() - 60 * 60 * 1000);
  if (recent >= ROOM_CREATE_LIMIT) throw new GameError("Too many rooms created. Try again later.", 429);

  after(() => store.cleanup(Date.now() - ROOM_TTL_MS).catch(() => {}));

  const houseKeyHash = input.houseKey ? hashSecret(`house:${input.houseKey}`) : null;
  const houseCount = houseKeyHash ? await store.countHouse(houseKeyHash) : 0;
  const displayToken = newToken();
  const spectatorToken = newToken();
  for (let i = 0; i < 10; i++) {
    const code = newCode();
    const state = createHubState({
      code,
      displayTokenHash: hashSecret(displayToken),
      spectatorToken,
      houseKeyHash,
      houseCount,
      now: Date.now(),
      noTv: input.noTv === true,
    });
    if (await store.createRoom(state, ipHash)) return { code, displayToken };
  }
  throw new GameError("Couldn't create a room. Try again.", 503);
}

export async function startFreshRoom(code: string, token: string | null, ip: string) {
  return withRoomLock(code, async () => {
    const store = getStore();
    const ipHash = hashSecret(`ip:${ip}`);
    for (let attempt = 0; attempt < WRITE_ATTEMPTS; attempt++) {
      const old = await loadOrThrow(store, code);
      const actor = authenticate(old.state, token);
      const allowed = actor?.kind === "display" || (actor?.kind === "player" && actor.id === old.state.hostId);
      if (!allowed) throw new GameError("Only the host or the TV can start a fresh room.", 403);
      if (old.state.movedTo) return { code: old.state.movedTo };
      const now = Date.now();
      const next = createHubState({
        code: newCode(), displayTokenHash: old.state.displayTokenHash,
        spectatorToken: newToken(),
        houseKeyHash: old.state.houseKeyHash, houseCount: old.state.houseCount,
        now, carryOver: old.state,
      });
      const result = await store.createFreshRoom(code, old.version, next, ipHash, now - 60 * 60 * 1000, ROOM_CREATE_LIMIT);
      if (result === "created") {
        after(() => notify(code, old.version + 1));
        return { code: next.code };
      }
      if (result === "limited") throw new GameError("Too many rooms created. Try again later.", 429);
      if (attempt + 1 < WRITE_ATTEMPTS) await writeBackoff(attempt);
    }
    throw new GameError("The room is busy. Try again.", 503);
  });
}

export async function joinRoom(
  code: string,
  input: { name: string; avatar: string; color: string; clientId?: string; clientIds?: string[] },
): Promise<{ playerId: string; token: string }> {
  const token = newToken();
  const playerId = randomBytes(6).toString("base64url");
  const rawIds = [
    ...(input.clientIds ?? []),
    ...(input.clientId ? [input.clientId] : []),
  ]
    .map((id) => id.trim())
    .filter(Boolean);
  const clientHashes = [...new Set(rawIds.map((id) => hashSecret(`client:${code}:${id}`)))];
  await mutate(code, (state, now) =>
    addPlayer(
      state,
      {
        name: input.name,
        avatar: input.avatar,
        color: input.color,
        id: playerId,
        tokenHash: hashSecret(token),
        clientHashes,
      },
      now,
    ),
  );
  await getStore().touchPresence(code, playerId, Date.now());
  return { playerId, token };
}

function markSeen(store: Store, code: string, actor: Actor, presence: Presence, now: number) {
  if (actor.kind !== "player") return;
  const seen = presence[actor.id];
  presence[actor.id] = now;
  if (seen !== undefined && now - seen < PRESENCE_REFRESH_MS) return;
  after(() => store.touchPresence(code, actor.id, now).catch(() => {}));
}

export interface GetViewOptions {
  spectate?: boolean;
  ip?: string;
  ifNoneMatch?: string | null;
}

export type ConditionalViewResult =
  | { notModified: true; etag: string; now: number }
  | { notModified: false; etag: string; now: number; view: HubView };

const SPECTATOR_NOT_FOUND_MESSAGE = "Room not found. Check the link, or it may have expired.";

/**
 * Weak ETag capturing every input that can change a viewer's HubView snapshot
 * without bumping `version` (player connected flags and PatternPanic's live
 * watching window). Matching requests skip buildHubView() and JSON serialization.
 */
function computeViewEtag(
  state: HubState,
  actor: Viewer,
  presence: Presence,
  now: number,
  version: number,
): string {
  const actorTag = actor.kind === "player" ? `p:${actor.id}` : actor.kind;
  let conn = "";
  for (const p of state.players) {
    conn += isConnected(presence, p.id, now) ? "1" : "0";
  }
  let dyn = "";
  if (state.game?.id === "patternpanic" && actor.kind === "player") {
    const arcade = state.game.state as ArcadeState;
    const player = arcade.players?.[actor.id];
    if (player?.watchAt != null) {
      const watchEnd = player.watchAt + 800 + player.level * 650;
      const logical = arcade.pausedAt ?? now;
      dyn = logical < watchEnd ? ":w1" : ":w0";
    }
  }
  return `W/"${state.code}:${version}:${actorTag}:${conn}${dyn}"`;
}

/** Conditional snapshot fetch supporting 304 Not Modified without running buildHubView(). */
export async function getViewConditional(
  code: string,
  token: string | null,
  options?: GetViewOptions,
): Promise<ConditionalViewResult> {
  const store = getStore();

  // Explicit read-only spectator path: strictly token-gated, rate-limited per public IP,
  // zero state/presence writes, and uniform 404 for bad codes, missing tokens, or mismatched tokens.
  if (options?.spectate) {
    // When running without a reverse proxy (e.g. LAN hosting via `next dev -H 0.0.0.0`),
    // clientIp() falls back to "local" for every client; skip per-IP throttling so all LAN
    // screens do not share one global bucket.
    const rawIp = options.ip?.trim();
    const ipKey = rawIp && rawIp !== "local" ? hashSecret(`ip:${rawIp}`) : null;
    const limits = ipKey ? spectatorRateState() : null;
    const now = ipKey ? Date.now() : 0;
    if (
      ipKey &&
      limits &&
      (isRateLimited(limits.fails, ipKey, SPECTATOR_FAIL_LIMIT, now) ||
        isRateLimited(limits.gets, ipKey, SPECTATOR_GET_LIMIT, now))
    ) {
      throw new GameError("Too many requests. Try again in a moment.", 429);
    }
    if (ipKey && limits) recordRateHit(limits.gets, ipKey, now);
    if (!token) {
      if (ipKey && limits) recordRateHit(limits.fails, ipKey, now);
      throw new GameError(SPECTATOR_NOT_FOUND_MESSAGE, 404);
    }
    const presenceRead = store.getPresence(code);
    presenceRead.catch(() => {});
    const room = await store.getRoom(code);
    if (!room || room.state.hubVersion !== 2 || !isSpectatorToken(room.state, token)) {
      if (ipKey && limits) recordRateHit(limits.fails, ipKey, now);
      throw new GameError(SPECTATOR_NOT_FOUND_MESSAGE, 404);
    }
    const presence = await presenceRead;
    const viewNow = Date.now();
    const actor: Viewer = { kind: "spectator" };
    const etag = computeViewEtag(room.state, actor, presence, viewNow, room.version);
    if (options.ifNoneMatch && options.ifNoneMatch === etag) {
      return { notModified: true, etag, now: viewNow };
    }
    const view = buildHubView(room.state, actor, presence, viewNow, room.version);
    return { notModified: false, etag, now: view.now, view };
  }

  const presenceRead = store.getPresence(code);
  presenceRead.catch(() => {});
  const room = await loadOrThrow(store, code);
  const actor = authenticate(room.state, token);
  if (!actor) throw unauthenticatedError(room.state, token);

  const presence = await presenceRead;
  const now = Date.now();
  markSeen(store, code, actor, presence, now);

  let { state, version } = room;
  const probe = trackChanges(state);
  maintainHub(probe.state, presence, now);
  if (probe.changed()) {
    ({ state, version } = await mutate(code, (draft, t) => maintainHub(draft, presence, t)));
    if (actor.kind === "player" && !state.players.some((p) => p.id === actor.id)) {
      throw unauthenticatedError(state, token);
    }
  }
  const viewNow = Date.now();
  const etag = computeViewEtag(state, actor, presence, viewNow, version);
  if (options?.ifNoneMatch && options.ifNoneMatch === etag) {
    return { notModified: true, etag, now: viewNow };
  }
  const view = buildHubView(state, actor, presence, viewNow, version);
  return { notModified: false, etag, now: view.now, view };
}

/** Fetch a viewer's snapshot. Also records presence and runs timed transitions for authenticated players/displays. */
export async function getView(code: string, token: string | null, options?: GetViewOptions): Promise<HubView> {
  const result = await getViewConditional(code, token, { ...options, ifNoneMatch: null });
  if (result.notModified) throw new Error("Unreachable");
  return result.view;
}

function needsHouse(hub: HubState, action: unknown): boolean {
  const a = (action ?? {}) as { type?: string; action?: { type?: string } };
  const id = hub.game?.id ?? hub.selectedGame;
  try {
    if (!moduleFor(id).usesHouseDeck) return false;
  } catch {
    return false;
  }
  return a.type === "startGame" || (a.type === "game" && a.action?.type === "finishReview");
}

export async function act(code: string, token: string | null, action: unknown): Promise<HubView | null> {
  const store = getStore();
  const receivedAt = Date.now();
  const presenceRead = store.getPresence(code);
  presenceRead.catch(() => {});
  let stored: Presence | null = null;
  let leftRoom = false;
  const { state, version } = await mutate(code, async (draft, now) => {
    const actor = authenticate(draft, token);
    if (!actor) throw unauthenticatedError(draft, token);
    stored ??= await presenceRead;
    const presence = { ...stored };
    if (actor.kind === "player") presence[actor.id] = now;
    let houseCards: HouseSaveCard[] = [];
    if (draft.houseKeyHash && needsHouse(draft, action)) {
      houseCards = await store.listHouse(draft.houseKeyHash);
    }
    applyHubAction(draft, actor, action, { now, presence, houseCards, receivedAt });
    maintainHub(draft, presence, now);
    leftRoom = actor.kind === "player" && !draft.players.some((p) => p.id === actor.id);
  });
  if (leftRoom) return null;
  const actor = authenticate(state, token);
  if (!actor) throw unauthenticatedError(state, token);
  const presence = { ...(stored ?? (await presenceRead)) };
  const now = Date.now();
  markSeen(store, code, actor, presence, now);
  return buildHubView(state, actor, presence, now, version);
}

export async function hostHouseDeck(code: string, token: string | null) {
  const store = getStore();
  const room = await loadOrThrow(store, code);
  const actor = authenticate(room.state, token);
  if (actor?.kind !== "player" || actor.id !== room.state.hostId) {
    throw new GameError("Only the host can manage the house deck.", 403);
  }
  if (!room.state.houseKeyHash) throw new GameError("This room has no house deck.", 404);
  return { store, keyHash: room.state.houseKeyHash };
}

export async function refreshHouseCount(code: string) {
  const store = getStore();
  await mutate(code, async (draft) => {
    if (draft.houseKeyHash) draft.houseCount = await store.countHouse(draft.houseKeyHash);
  });
}

export const FEEDBACK_MAX_LENGTH = 500;
const FEEDBACK_LIMIT = 10;

export async function submitFeedback(code: string, token: string | null, body: Record<string, unknown>) {
  const store = getStore();
  const room = await loadOrThrow(store, code);
  const actor = authenticate(room.state, token);
  if (actor?.kind !== "player") throw unauthenticatedError(room.state, token);
  const player = room.state.players.find((p) => p.id === actor.id)!;
  const category = String(body.category ?? "") as FeedbackCategory;
  if (!FEEDBACK_CATEGORIES.includes(category)) throw new GameError("Pick a feedback type.");
  const message = String(body.message ?? "").trim().slice(0, FEEDBACK_MAX_LENGTH);
  if ((await store.feedbackCountSince(code, player.name, Date.now() - 10 * 60 * 1000, player.id)) >= FEEDBACK_LIMIT) {
    throw new GameError("Thanks! That's plenty of feedback for now. Try again in a few minutes.", 429);
  }
  const sent = String(body.game ?? "") as GameId;
  const gameId = Object.hasOwn(GAME_INFO, sent) ? sent : room.state.game?.id;
  if (!gameId) throw new GameError("No game to give feedback on.");
  await store.addFeedback({
    gameName: GAME_INFO[gameId].name,
    roomCode: code,
    playerName: player.name,
    playerId: player.id,
    category,
    message,
  });
  return { ok: true };
}

// ---------------------------------------------------------------------------
// Read-only Doodle Telephone recap chain fetch. Never mutates or notifies.

export async function getDoodleChain(
  code: string,
  token: string | null,
  rawIndex: string | number | null,
): Promise<DoodleChain> {
  const store = getStore();
  const room = await loadOrThrow(store, code);
  const actor = authenticate(room.state, token);
  if (actor?.kind !== "player") throw unauthenticatedError(room.state, token);
  if (room.state.game?.id !== "doodle") {
    throw new GameError("Chains are only available for Doodle Telephone.", 409);
  }
  const doodleState = room.state.game.state as DoodleState;
  if (doodleState.phase !== "recap") {
    throw new GameError("Chains are only available during the recap.", 409);
  }
  const index =
    typeof rawIndex === "number"
      ? rawIndex
      : typeof rawIndex === "string" && /^\d+$/.test(rawIndex)
        ? Number(rawIndex)
        : NaN;
  if (!Number.isInteger(index) || index < 0 || index >= doodleState.chains.length) {
    throw new GameError("Choose a valid chain.", 400);
  }
  return doodleState.chains[index];
}
