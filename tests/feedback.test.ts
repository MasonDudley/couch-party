import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// rooms.ts schedules realtime pings with next/server's after(), which needs a request scope.
vi.mock("next/server", () => ({ after: () => {} }));

import { act, createRoom, getView, joinRoom, submitFeedback } from "@/lib/server/rooms";
import { getStore, resetMemoryStore } from "@/lib/server/store";
import { GET as listRoute } from "@/app/api/feedback/route";

const env = { ...process.env };

beforeEach(() => {
  for (const k of ["SUPABASE_URL", "NEXT_PUBLIC_SUPABASE_URL", "SUPABASE_SERVICE_ROLE_KEY", "CRON_SECRET", "FEEDBACK_ADMIN_KEY"]) delete process.env[k];
  resetMemoryStore();
});
afterEach(() => {
  process.env = { ...env };
});

async function room() {
  const { code } = await createRoom({ houseKey: null, ip: "test", noTv: true });
  const host = await joinRoom(code, { name: "Mason", avatar: "🦊", color: "#ffb020" });
  const guest = await joinRoom(code, { name: "Ava", avatar: "🐸", color: "#ff5fa2" });
  return { code, host, guest };
}

describe("post-game feedback", () => {
  it("persists a submission with the game's name, room and player", async () => {
    const { code, guest } = await room();
    await submitFeedback(code, guest.token, { game: "trivia", category: "bug", message: "  Timer froze on Q3  " });
    const [entry] = await getStore().listFeedback({});
    expect(entry).toMatchObject({
      gameName: "Trivia Night",
      roomCode: code,
      playerName: "Ava",
      category: "bug",
      message: "Timer froze on Q3",
    });
    expect(Date.parse(entry.createdAt)).not.toBeNaN();
  });

  it("falls back to the running game and bounds the message", async () => {
    const { code, host, guest } = await room();
    await act(code, host.token, { type: "selectGame", game: "wordrush" });
    await act(code, host.token, { type: "startGame" });
    await submitFeedback(code, guest.token, { game: "toString", category: "improvement", message: "x".repeat(900) });
    const [entry] = await getStore().listFeedback({});
    expect(entry.gameName).toBe("Word Rush");
    expect(entry.message).toHaveLength(500);
  });

  it("rejects strangers, unknown types, and rooms with no game", async () => {
    const { code, guest } = await room();
    await expect(submitFeedback(code, "nope", { game: "trivia", category: "bug" })).rejects.toMatchObject({ status: 401 });
    await expect(submitFeedback(code, guest.token, { game: "trivia", category: "rant" })).rejects.toMatchObject({ status: 400 });
    await expect(submitFeedback(code, guest.token, { category: "bug" })).rejects.toMatchObject({ status: 400 });
    expect(await getStore().listFeedback({})).toEqual([]);
  });

  it("never touches the room, so the game keeps flowing", async () => {
    const { code, host, guest } = await room();
    await act(code, host.token, { type: "selectGame", game: "trivia" });
    await act(code, host.token, { type: "startGame" });
    const before = await getStore().getRoom(code);
    await submitFeedback(code, guest.token, { category: "game_request", message: "Codenames please" });
    expect(await getStore().getRoom(code)).toEqual(before);
    // The host can still end and restart as normal.
    await act(code, host.token, { type: "endGame" });
    const view = await act(code, host.token, { type: "startGame" });
    expect(view?.game?.id).toBe("trivia");
    expect((await getView(code, guest.token)).game?.finished).toBe(false);
  });

  it("throttles a player who sends a flood of notes", async () => {
    const { code, guest, host } = await room();
    for (let i = 0; i < 10; i++) await submitFeedback(code, guest.token, { game: "trivia", category: "bug", message: String(i) });
    await expect(submitFeedback(code, guest.token, { game: "trivia", category: "bug" })).rejects.toMatchObject({ status: 429 });
    // Others in the room are unaffected.
    await submitFeedback(code, host.token, { game: "trivia", category: "bug" });
  });

  it("lists newest first with game and type filters, behind the admin key", async () => {
    const { code, guest } = await room();
    await submitFeedback(code, guest.token, { game: "trivia", category: "bug", message: "one" });
    await submitFeedback(code, guest.token, { game: "pool", category: "bug", message: "two" });
    await submitFeedback(code, guest.token, { game: "trivia", category: "improvement", message: "three" });

    process.env.CRON_SECRET = "secret";
    const get = (query: string, key?: string) =>
      listRoute(new Request(`https://test/api/feedback${query}`, { headers: key ? { Authorization: `Bearer ${key}` } : {} }));
    expect((await get("")).status).toBe(401);
    expect((await get("", "wrong")).status).toBe(401);

    const all = (await (await get("", "secret")).json()).feedback;
    expect(all.map((f: { message: string }) => f.message)).toEqual(["three", "two", "one"]);
    const trivia = (await (await get("?game=Trivia+Night", "secret")).json()).feedback;
    expect(trivia.map((f: { message: string }) => f.message)).toEqual(["three", "one"]);
    const bugs = (await (await get("?game=Trivia+Night&category=bug", "secret")).json()).feedback;
    expect(bugs.map((f: { message: string }) => f.message)).toEqual(["one"]);

    process.env.FEEDBACK_ADMIN_KEY = "admin";
    expect((await get("", "secret")).status).toBe(401);
    expect((await get("", "admin")).status).toBe(200);
  });
});
