import "server-only";
import { createHash, randomBytes, randomInt } from "node:crypto";
import { after } from "next/server";
import { isDeepStrictEqual } from "node:util";
import { trackChanges } from "@/lib/hub/changes";
import { GameError } from "@/lib/hub/kit";
import { addPlayer, applyHubAction, createHubState, maintainHub, moduleFor } from "@/lib/hub/engine";
import { buildHubView, type HubView } from "@/lib/hub/view";
import type { Actor, GameId, HouseSaveCard, HubState, Presence } from "@/lib/hub/types";
import { GAME_INFO } from "@/games/catalog";
import { FEEDBACK_CATEGORIES, getStore, type FeedbackCategory, type Store } from "./store";

const CODE_ALPHABET = "BCDFGHJKLMNPQRSTVWXZ";
export const ROOM_TTL_MS = 6 * 60 * 60 * 1000;
const ROOM_CREATE_LIMIT = 30;
const WRITE_ATTEMPTS = 20;
const PRESENCE_REFRESH_MS = 5_000;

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

async function notify(code: string, version: number) {
  const url = process.env.SUPABASE_URL ?? process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) return;
  try {
    await fetch(`${url}/realtime/v1/api/broadcast`, {
      method: "POST",
      headers: {
        apikey: key,
        ...(key.startsWith("eyJ") ? { Authorization: `Bearer ${key}` } : {}),
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ messages: [{ topic: `room-${code}`, event: "changed", payload: { version } }] }),
      signal: AbortSignal.timeout(2000),
    });
  } catch {
  }
}

function authenticate(state: HubState, token: string | null): Actor | null {
  if (!token) return null;
  const hash = hashSecret(token);
  if (hash === state.displayTokenHash) return { kind: "display" };
  const p = state.players.find((x) => x.tokenHash === hash);
  return p ? { kind: "player", id: p.id } : null;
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
  const store = getStore();
  for (let attempt = 0; attempt < WRITE_ATTEMPTS; attempt++) {
    const room = await loadOrThrow(store, code);
    const draft = structuredClone(room.state);
    const now = Date.now();
    const value = await fn(draft, now);
    const saves = draft.pendingHouseSaves;
    if (saves.length && draft.houseKeyHash) {
      await store.addHouse(draft.houseKeyHash, saves, code);
      draft.houseCount = await store.countHouse(draft.houseKeyHash);
      draft.pendingHouseSaves = [];
    }
    if (isDeepStrictEqual(draft, room.state)) {
      return { state: room.state, version: room.version, value };
    }
    if (await store.updateRoom(code, room.version, draft)) {
      after(() => notify(code, room.version + 1));
      return { state: draft, version: room.version + 1, value };
    }
    if (attempt + 1 < WRITE_ATTEMPTS) await writeBackoff(attempt);
  }
  throw new GameError("The room is busy. Try again.", 503);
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
  for (let i = 0; i < 10; i++) {
    const code = newCode();
    const state = createHubState({
      code,
      displayTokenHash: hashSecret(displayToken),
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
}

export async function joinRoom(
  code: string,
  input: { name: string; avatar: string; color: string },
): Promise<{ playerId: string; token: string }> {
  const token = newToken();
  const playerId = randomBytes(6).toString("base64url");
  await mutate(code, (state, now) => addPlayer(state, { ...input, id: playerId, tokenHash: hashSecret(token) }, now));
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

export async function getView(code: string, token: string | null): Promise<HubView> {
  const store = getStore();
  const presenceRead = store.getPresence(code);
  presenceRead.catch(() => {});
  const room = await loadOrThrow(store, code);
  const actor = authenticate(room.state, token);
  if (!actor) throw new GameError("You're not in this room.", 401);
  const presence = await presenceRead;
  const now = Date.now();
  markSeen(store, code, actor, presence, now);

  let { state, version } = room;
  const probe = trackChanges(state);
  maintainHub(probe.state, presence, now);
  if (probe.changed()) {
    ({ state, version } = await mutate(code, (draft, t) => maintainHub(draft, presence, t)));
  }
  return buildHubView(state, actor, presence, Date.now(), version);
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

export async function act(code: string, token: string | null, action: unknown): Promise<HubView> {
  const store = getStore();
  const receivedAt = Date.now();
  const presenceRead = store.getPresence(code);
  presenceRead.catch(() => {});
  let stored: Presence | null = null;
  const { state, version } = await mutate(code, async (draft, now) => {
    const actor = authenticate(draft, token);
    if (!actor) throw new GameError("You're not in this room.", 401);
    stored ??= await presenceRead;
    const presence = { ...stored };
    if (actor.kind === "player") presence[actor.id] = now;
    let houseCards: HouseSaveCard[] = [];
    if (draft.houseKeyHash && needsHouse(draft, action)) {
      houseCards = await store.listHouse(draft.houseKeyHash);
    }
    applyHubAction(draft, actor, action, { now, presence, houseCards, receivedAt });
    maintainHub(draft, presence, now);
  });
  const actor = authenticate(state, token);
  if (!actor) throw new GameError("You're not in this room.", 401);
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
  if (actor?.kind !== "player") throw new GameError("You're not in this room.", 401);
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
