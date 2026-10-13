// Persistence. Two interchangeable backends:
//  - Supabase (production): rooms are one JSONB row with an integer version for
//    compare-and-set; presence and house cards live in their own tables.
//  - Memory (local dev and tests): used whenever Supabase env vars are missing.

import "server-only";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import type { Card } from "@/games/sway/types";
import type { HouseSaveCard, HubState as RoomState, Presence } from "@/lib/hub/types";

export interface StoredRoom {
  state: RoomState;
  version: number;
}

export interface HouseCard extends Card {
  houseCardId: string;
  createdAt: number;
}

export const FEEDBACK_CATEGORIES = ["bug", "error", "improvement", "game_request"] as const;
export type FeedbackCategory = (typeof FEEDBACK_CATEGORIES)[number];

export interface Feedback {
  id: string;
  gameName: string;
  roomCode: string;
  playerName: string;
  category: FeedbackCategory;
  message: string;
  createdAt: string;
}

export type NewFeedback = Omit<Feedback, "id" | "createdAt"> & { playerId?: string };
export type FreshRoomResult = "created" | "conflict" | "collision" | "limited";

export interface Store {
  kind: "memory" | "supabase";
  createRoom(state: RoomState, ipHash: string): Promise<boolean>;
  getRoom(code: string): Promise<StoredRoom | null>;
  /** Writes only if the stored version still equals `version`. */
  updateRoom(code: string, version: number, state: RoomState): Promise<boolean>;
  /** Atomically create the destination and link the old room, or do neither. */
  createFreshRoom(code: string, version: number, next: RoomState, ipHash: string, since: number, limit: number): Promise<FreshRoomResult>;
  roomsCreatedSince(ipHash: string, since: number): Promise<number>;
  cleanup(olderThan: number): Promise<number>;
  touchPresence(code: string, playerId: string, now: number): Promise<void>;
  getPresence(code: string): Promise<Presence>;
  listHouse(keyHash: string): Promise<HouseCard[]>;
  countHouse(keyHash: string): Promise<number>;
  addHouse(keyHash: string, cards: HouseSaveCard[], roomCode: string): Promise<void>;
  updateHouse(keyHash: string, id: string, card: Partial<Card>): Promise<boolean>;
  deleteHouse(keyHash: string, id: string): Promise<boolean>;
  addFeedback(entry: NewFeedback): Promise<void>;
  /** How many notes this player sent from this room since `since` (ms). */
  feedbackCountSince(roomCode: string, playerName: string, since: number, playerId?: string): Promise<number>;
  /** Newest first. */
  listFeedback(filter: { gameName?: string; category?: string; limit?: number }): Promise<Feedback[]>;
}

// ---------------------------------------------------------------------------
// Memory

interface MemoryData {
  rooms: Map<string, StoredRoom & { updatedAt: number; createdAt: number; ipHash: string }>;
  presence: Map<string, Presence>;
  house: Map<string, HouseCard[]>;
  feedback: (Feedback & { playerId?: string })[];
}

const globalForStore = globalThis as unknown as { __cpMemory?: MemoryData };

function memoryStore(): Store {
  const data: MemoryData = (globalForStore.__cpMemory ??= { rooms: new Map(), presence: new Map(), house: new Map(), feedback: [] });
  data.feedback ??= []; // a memory store created before feedback existed (dev hot reload)
  // Load testing: COUCH_PARTY_STORE_DELAY_MS=40 makes room reads and writes take
  // about as long as a Supabase round trip, so concurrent writes really collide.
  const delayMs = Number(process.env.COUCH_PARTY_STORE_DELAY_MS) || 0;
  const lag = () => (delayMs ? new Promise((r) => setTimeout(r, delayMs * (0.5 + Math.random()))) : Promise.resolve());
  return {
    kind: "memory",
    async createRoom(state, ipHash) {
      if (data.rooms.has(state.code)) return false;
      const now = Date.now();
      data.rooms.set(state.code, { state: structuredClone(state), version: 1, updatedAt: now, createdAt: now, ipHash });
      return true;
    },
    async getRoom(code) {
      await lag();
      const row = data.rooms.get(code);
      return row ? { state: structuredClone(row.state), version: row.version } : null;
    },
    async updateRoom(code, version, state) {
      await lag();
      const row = data.rooms.get(code);
      if (!row || row.version !== version) return false;
      row.state = structuredClone(state);
      row.version += 1;
      row.updatedAt = Date.now();
      return true;
    },
    async roomsCreatedSince(ipHash, since) {
      return [...data.rooms.values()].filter((r) => r.ipHash === ipHash && r.createdAt >= since).length;
    },
    async createFreshRoom(code, version, next, ipHash, since, limit) {
      await lag();
      // No await inside this transaction: concurrent memory requests cannot
      // observe either half of the move before both writes are complete.
      const old = data.rooms.get(code);
      if (!old || old.version !== version || old.state.movedTo) return "conflict";
      if ([...data.rooms.values()].filter((r) => r.ipHash === ipHash && r.createdAt >= since).length >= limit) return "limited";
      if (data.rooms.has(next.code)) return "collision";
      const now = Date.now();
      data.rooms.set(next.code, { state: structuredClone(next), version: 1, updatedAt: now, createdAt: now, ipHash });
      old.state.movedTo = next.code;
      old.version++;
      old.updatedAt = now;
      return "created";
    },
    async cleanup(olderThan) {
      let n = 0;
      for (const [code, row] of data.rooms) {
        if (row.updatedAt < olderThan) {
          data.rooms.delete(code);
          data.presence.delete(code);
          n++;
        }
      }
      return n;
    },
    async touchPresence(code, playerId, now) {
      await lag();
      const p = data.presence.get(code) ?? {};
      p[playerId] = now;
      data.presence.set(code, p);
    },
    async getPresence(code) {
      await lag();
      return { ...(data.presence.get(code) ?? {}) };
    },
    async listHouse(keyHash) {
      return structuredClone(data.house.get(keyHash) ?? []);
    },
    async countHouse(keyHash) {
      return data.house.get(keyHash)?.length ?? 0;
    },
    async addHouse(keyHash, cards) {
      const list: HouseCard[] = data.house.get(keyHash) ?? [];
      for (const c of cards) {
        if (list.some((h) => h.id === c.id)) continue;
        list.push({ ...c, source: "house", houseCardId: crypto.randomUUID(), createdAt: Date.now() });
      }
      data.house.set(keyHash, list);
    },
    async updateHouse(keyHash, id, card) {
      const list: HouseCard[] = data.house.get(keyHash) ?? [];
      const i = list.findIndex((h) => h.houseCardId === id);
      if (i < 0) return false;
      list[i] = { ...list[i], ...card, houseCardId: id };
      return true;
    },
    async deleteHouse(keyHash, id) {
      const list: HouseCard[] = data.house.get(keyHash) ?? [];
      const next = list.filter((h) => h.houseCardId !== id);
      data.house.set(keyHash, next);
      return next.length !== list.length;
    },
    async addFeedback(entry) {
      data.feedback.push({ ...entry, id: crypto.randomUUID(), createdAt: new Date().toISOString() });
    },
    async feedbackCountSince(roomCode, playerName, since, playerId) {
      return data.feedback.filter(
        (f) =>
          f.roomCode === roomCode &&
          (playerId === undefined ? f.playerName === playerName : f.playerId === playerId) &&
          Date.parse(f.createdAt) >= since,
      ).length;
    },
    async listFeedback({ gameName, category, limit = 500 }) {
      return data.feedback
        .filter((f) => (!gameName || f.gameName === gameName) && (!category || f.category === category))
        .reverse()
        .slice(0, limit)
        .map((f) => ({ id: f.id, gameName: f.gameName, roomCode: f.roomCode,
          playerName: f.playerName, category: f.category, message: f.message, createdAt: f.createdAt }));
    },
  };
}

// ---------------------------------------------------------------------------
// Supabase

interface HouseRow {
  id: string;
  card_id: string;
  deck: string;
  format: Card["format"];
  text: string | null;
  side_a: string | null;
  side_b: string | null;
  context: string | null;
  heat: number;
  created_at: string;
}

function rowToHouse(r: HouseRow): HouseCard {
  return {
    id: r.card_id,
    houseCardId: r.id,
    deck: r.deck,
    format: r.format,
    text: r.text ?? undefined,
    sideA: r.side_a ?? undefined,
    sideB: r.side_b ?? undefined,
    context: r.context ?? undefined,
    heat: (r.heat as Card["heat"]) ?? 1,
    source: "house",
    createdAt: Date.parse(r.created_at),
  };
}

function supabaseStore(db: SupabaseClient): Store {
  const fail = (error: { message: string } | null) => {
    if (error) throw new Error(`Database error: ${error.message}`);
  };
  return {
    kind: "supabase",
    async createRoom(state, ipHash) {
      const { error } = await db.from("rooms").insert({ code: state.code, state, version: 1, creator_ip_hash: ipHash });
      if (error?.code === "23505") return false; // code already taken
      fail(error);
      return true;
    },
    async getRoom(code) {
      const { data, error } = await db.from("rooms").select("state, version").eq("code", code).maybeSingle();
      fail(error);
      return data ? { state: data.state as RoomState, version: data.version as number } : null;
    },
    async updateRoom(code, version, state) {
      const { data, error } = await db
        .from("rooms")
        .update({ state, version: version + 1, updated_at: new Date().toISOString() })
        .eq("code", code)
        .eq("version", version)
        .select("version");
      fail(error);
      return (data?.length ?? 0) > 0;
    },
    async roomsCreatedSince(ipHash, since) {
      const { count, error } = await db
        .from("rooms")
        .select("code", { count: "exact", head: true })
        .eq("creator_ip_hash", ipHash)
        .gte("created_at", new Date(since).toISOString());
      fail(error);
      return count ?? 0;
    },
    async createFreshRoom(code, version, next, ipHash, since, limit) {
      const { data, error } = await db.rpc("create_fresh_room", {
        old_code: code, expected_version: version, next_state: next,
        ip_hash: ipHash, created_since: new Date(since).toISOString(), create_limit: limit,
      });
      fail(error);
      if (!["created", "conflict", "collision", "limited"].includes(data)) throw new Error("Invalid fresh-room result.");
      return data as FreshRoomResult;
    },
    async cleanup(olderThan) {
      const { data, error } = await db
        .from("rooms")
        .delete()
        .lt("updated_at", new Date(olderThan).toISOString())
        .select("code");
      fail(error);
      return data?.length ?? 0;
    },
    async touchPresence(code, playerId, now) {
      const { error } = await db
        .from("room_presence")
        .upsert({ room_code: code, player_id: playerId, last_seen: new Date(now).toISOString() });
      fail(error);
    },
    async getPresence(code) {
      const { data, error } = await db.from("room_presence").select("player_id, last_seen").eq("room_code", code);
      fail(error);
      return Object.fromEntries((data ?? []).map((r) => [r.player_id, Date.parse(r.last_seen)]));
    },
    async listHouse(keyHash) {
      const { data, error } = await db
        .from("house_cards")
        .select("*")
        .eq("deck_key_hash", keyHash)
        .order("created_at", { ascending: false });
      fail(error);
      return (data as HouseRow[]).map(rowToHouse);
    },
    async countHouse(keyHash) {
      const { count, error } = await db
        .from("house_cards")
        .select("id", { count: "exact", head: true })
        .eq("deck_key_hash", keyHash);
      fail(error);
      return count ?? 0;
    },
    async addHouse(keyHash, cards, roomCode) {
      if (cards.length === 0) return;
      const { error } = await db.from("house_cards").upsert(
        cards.map((c) => ({
          deck_key_hash: keyHash,
          card_id: c.id,
          deck: c.deck,
          format: c.format,
          text: c.text ?? null,
          side_a: c.sideA ?? null,
          side_b: c.sideB ?? null,
          context: c.context ?? null,
          heat: c.heat,
          origin_room: roomCode,
        })),
        { onConflict: "deck_key_hash,card_id", ignoreDuplicates: true },
      );
      fail(error);
    },
    async updateHouse(keyHash, id, card) {
      const patch: Record<string, unknown> = { updated_at: new Date().toISOString() };
      if (card.format) patch.format = card.format;
      if (card.text !== undefined) patch.text = card.text || null;
      if (card.sideA !== undefined) patch.side_a = card.sideA || null;
      if (card.sideB !== undefined) patch.side_b = card.sideB || null;
      if (card.context !== undefined) patch.context = card.context || null;
      if (card.heat) patch.heat = card.heat;
      if (card.deck) patch.deck = card.deck;
      const { data, error } = await db
        .from("house_cards")
        .update(patch)
        .eq("deck_key_hash", keyHash)
        .eq("id", id)
        .select("id");
      fail(error);
      return (data?.length ?? 0) > 0;
    },
    async deleteHouse(keyHash, id) {
      const { data, error } = await db
        .from("house_cards")
        .delete()
        .eq("deck_key_hash", keyHash)
        .eq("id", id)
        .select("id");
      fail(error);
      return (data?.length ?? 0) > 0;
    },
    async addFeedback(entry) {
      const { error } = await db.from("game_feedback").insert({
        game_name: entry.gameName,
        room_code: entry.roomCode,
        player_name: entry.playerName,
        player_id: entry.playerId ?? null,
        category: entry.category,
        message: entry.message,
      });
      fail(error);
    },
    async feedbackCountSince(roomCode, playerName, since, playerId) {
      const { count, error } = await db
        .from("game_feedback")
        .select("id", { count: "exact", head: true })
        .eq("room_code", roomCode)
        .eq(playerId === undefined ? "player_name" : "player_id", playerId ?? playerName)
        .gte("created_at", new Date(since).toISOString());
      fail(error);
      return count ?? 0;
    },
    async listFeedback({ gameName, category, limit = 500 }) {
      let q = db
        .from("game_feedback")
        .select("id, game_name, room_code, player_name, category, message, created_at")
        .order("created_at", { ascending: false })
        .limit(limit);
      if (gameName) q = q.eq("game_name", gameName);
      if (category) q = q.eq("category", category);
      const { data, error } = await q;
      fail(error);
      return (data ?? []).map((r) => ({
        id: String(r.id),
        gameName: r.game_name,
        roomCode: r.room_code,
        playerName: r.player_name,
        category: r.category,
        message: r.message,
        createdAt: r.created_at,
      }));
    },
  };
}

let cached: Store | null = null;

export function getStore(): Store {
  if (cached) return cached;
  const url = process.env.SUPABASE_URL ?? process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  cached =
    url && key
      ? supabaseStore(createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } }))
      : memoryStore();
  return cached;
}

/** Tests only. */
export function resetMemoryStore() {
  globalForStore.__cpMemory = undefined;
  cached = null;
}
