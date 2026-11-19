import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
vi.mock("next/server", () => ({ after: (fn: () => unknown) => fn() }));
import { act, createRoom, getDoodleChain, getView, hashSecret, joinRoom, startFreshRoom, submitFeedback } from "@/lib/server/rooms";
import { getStore, resetMemoryStore } from "@/lib/server/store";
import { createHubState } from "@/lib/hub/engine";
import { GET as getChainRoute } from "@/app/api/rooms/[code]/chain/route";
import type { DoodleView, State as DoodleState } from "@/games/doodle/module";

const env = { ...process.env };
beforeEach(() => {
  for (const k of ["SUPABASE_URL", "NEXT_PUBLIC_SUPABASE_URL", "SUPABASE_SERVICE_ROLE_KEY"]) delete process.env[k];
  resetMemoryStore();
});
afterEach(() => { process.env = { ...env }; vi.restoreAllMocks(); vi.useRealTimers(); });
async function room() {
  const created = await createRoom({ ip: "argon-test", houseKey: "test-house", noTv: true });
  const host = await joinRoom(created.code, { name: "Host", avatar: "", color: "" });
  return { ...created, host };
}
describe("Argon persistence regressions", () => {
  it("1.3 concurrent host/TV moves create exactly one destination and use one quota slot", async () => {
    const r = await room();
    await act(r.code, r.host.token, { type: "gameSettings", game: "trivia", patch: { seconds: 45 } });
    process.env.COUCH_PARTY_STORE_DELAY_MS = "5"; resetMemoryStore();
    // Seed the delayed store with the actual authenticated room state.
    const state = createHubState({ code: r.code, displayTokenHash: hashSecret(r.displayToken), houseKeyHash: "h", houseCount: 3, now: Date.now(), noTv: true });
    state.gameSettings.trivia = { seconds: 45 };
    await getStore().createRoom(state, hashSecret("ip:argon-test"));
    const host = await joinRoom(r.code, { name: "Host", avatar: "", color: "" });
    const moves = await Promise.all(Array.from({ length: 6 }, (_, i) => startFreshRoom(r.code, i % 2 ? host.token : r.displayToken, "argon-test")));
    expect(new Set(moves.map((m) => m.code)).size).toBe(1);
    expect(await getStore().roomsCreatedSince(hashSecret("ip:argon-test"), 0)).toBe(2);
    const old = await getStore().getRoom(r.code), next = await getStore().getRoom(moves[0].code);
    expect(old!.state.movedTo).toBe(next!.state.code);
    expect(next!.state).toMatchObject({ noTv: true, houseCount: 3, players: [], hostId: null });
    expect(next!.state.gameSettings.trivia).toMatchObject({ seconds: 45 });
  });
  it("1.3 collision, stale version and quota rejection create neither half of a move", async () => {
    const r = await room(), store = getStore(), old = (await store.getRoom(r.code))!;
    const next = createHubState({ code: "NEXT", displayTokenHash: "d", houseKeyHash: null, houseCount: 0, now: Date.now() });
    await store.createRoom(next, "other");
    const ip = hashSecret("ip:argon-test");
    expect(await store.createFreshRoom(r.code, old.version, next, ip, 0, 30)).toBe("collision");
    const available = { ...next, code: "FREE" };
    expect(await store.createFreshRoom(r.code, old.version + 1, available, ip, 0, 30)).toBe("conflict");
    expect(await store.createFreshRoom(r.code, old.version, available, ip, 0, 1)).toBe("limited");
    expect(await store.getRoom("FREE")).toBeNull(); expect(await store.getRoom(r.code)).toEqual(old);
  });
  it("1.4 keeps feedback quotas across renames and a same-name replacement seat", async () => {
    const r = await room();
    const guest = await joinRoom(r.code, { name: "Guest", avatar: "", color: "" });
    for (let i = 0; i < 10; i++) {
      await act(r.code, guest.token, { type: "rename", name: `Guest ${i}` });
      await submitFeedback(r.code, guest.token, { game: "trivia", category: "bug" });
    }
    await act(r.code, guest.token, { type: "rename", name: "Fresh name" });
    await expect(submitFeedback(r.code, guest.token, { game: "trivia", category: "bug" })).rejects.toMatchObject({ status: 429 });
    await act(r.code, r.host.token, { type: "removePlayer", playerId: guest.playerId });
    const replacement = await joinRoom(r.code, { name: "Guest 9", avatar: "", color: "" });
    await expect(submitFeedback(r.code, replacement.token, { game: "trivia", category: "bug" })).resolves.toEqual({ ok: true });
  });
  it("2.2 unchanged polling neither serializes the room for comparison nor rewrites its version", async () => {
    const r = await room(), store = getStore();
    const before = await store.getRoom(r.code), stringify = vi.spyOn(JSON, "stringify"), update = vi.spyOn(store, "updateRoom");
    await getView(r.code, r.host.token);
    expect(update).not.toHaveBeenCalled(); expect(stringify).not.toHaveBeenCalled();
    expect(await store.getRoom(r.code)).toEqual(before);
  });
  it("2.2 persists real upkeep changes, including Doodle's nested chain passes", async () => {
    const r = await room();
    await joinRoom(r.code, { name: "B", avatar: "", color: "" });
    await joinRoom(r.code, { name: "C", avatar: "", color: "" });
    await act(r.code, r.host.token, { type: "startGame", game: "doodle" });
    vi.spyOn(Date, "now").mockReturnValue(Date.now() + 100_000);
    const view = await getView(r.code, r.host.token), g = view.game!.view as DoodleView;
    expect(g.phase).toBe("guess");
    const saved = (await getStore().getRoom(r.code))!;
    expect(saved.version).toBe(view.version);
    expect((saved.state.game!.state as { chains: { entries: unknown[] }[] }).chains.every((c) => c.entries.length === 2)).toBe(true);
  });
  it("1.6 generates only alphabet letters and distinct room codes", async () => {
    const rooms = await Promise.all(Array.from({ length: 12 }, () => createRoom({ ip: "alphabet", houseKey: null })));
    expect(new Set(rooms.map((r) => r.code)).size).toBe(12);
    for (const r of rooms) expect(r.code).toMatch(/^[BCDFGHJKLMNPQRSTVWXZ]{4}$/);
  });
  it.each(["conflict", "collision"] as const)("cross-review 6: backs off before retrying a fresh-room %s", async (failure) => {
    const r = await room(), store = getStore();
    vi.useFakeTimers(); vi.spyOn(Math, "random").mockReturnValue(0.5);
    const create = vi.spyOn(store, "createFreshRoom").mockResolvedValueOnce(failure);
    const move = startFreshRoom(r.code, r.host.token, "argon-test");
    await vi.advanceTimersByTimeAsync(0);
    expect(create).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(19); expect(create).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(1); expect(create).toHaveBeenCalledTimes(2);
    const next = await move;
    expect((await store.getRoom(r.code))!.state.movedTo).toBe(next.code);
    expect(await store.roomsCreatedSince(hashSecret("ip:argon-test"), 0)).toBe(2);
  });
  it("cross-review 6: bounds growing jitter and stops after 20 attempts without an extra wait", async () => {
    const r = await room();
    vi.useFakeTimers(); vi.spyOn(Math, "random").mockReturnValue(0.5);
    const create = vi.spyOn(getStore(), "createFreshRoom").mockResolvedValue("conflict");
    const clock = Date.now(), rejected = expect(startFreshRoom(r.code, r.host.token, "argon-test")).rejects.toMatchObject({ status: 503 });
    await vi.runAllTimersAsync(); await rejected;
    expect(create).toHaveBeenCalledTimes(20); expect(vi.getTimerCount()).toBe(0);
    // Nineteen waits: 20, 30, 50, 90, 170, then fourteen capped 210ms waits.
    expect(Date.now() - clock).toBe(20 + 30 + 50 + 90 + 170 + 14 * 210);
  });
  it("reads a Doodle recap chain without mutating room state, bumping version, or notifying", async () => {
    const created = await createRoom({ ip: "doodle-chain", houseKey: null, noTv: false });
    const p0 = await joinRoom(created.code, { name: "A", avatar: "", color: "" });
    const p1 = await joinRoom(created.code, { name: "B", avatar: "", color: "" });
    await joinRoom(created.code, { name: "C", avatar: "", color: "" });

    // Non-doodle / lobby rejected.
    await expect(getDoodleChain(created.code, p1.token, 0)).rejects.toMatchObject({ status: 409 });

    await act(created.code, p0.token, { type: "startGame", game: "doodle" });
    // Non-recap Doodle phase (draw) rejected.
    await expect(getDoodleChain(created.code, p1.token, 0)).rejects.toMatchObject({ status: 409 });

    // End game into recap.
    await act(created.code, p0.token, { type: "endGame" });

    const store = getStore();
    const before = structuredClone((await store.getRoom(created.code))!);
    const doodleState = before.state.game!.state as DoodleState;
    expect(doodleState.phase).toBe("recap");
    expect(doodleState.chains).toHaveLength(3);

    process.env.SUPABASE_URL = "https://example.supabase.co";
    process.env.SUPABASE_SERVICE_ROLE_KEY = "sb_secret_test";
    const update = vi.spyOn(store, "updateRoom");
    const fetchSpy = vi.spyOn(globalThis, "fetch").mockResolvedValue(new Response(null, { status: 200 }));

    // Fetch each chain via the HTTP route as a seated player.
    for (let i = 0; i < doodleState.chains.length; i++) {
      const req = new Request(`http://localhost/api/rooms/${created.code}/chain?i=${i}`, {
        headers: { Authorization: `Bearer ${p1.token}` },
      });
      const res = await getChainRoute(req, { params: Promise.resolve({ code: created.code }) });
      expect(res.status).toBe(200);
      const body = (await res.json()) as { chain: DoodleState["chains"][number] };
      expect(body.chain).toEqual(doodleState.chains[i]);
    }

    // Selecting/fetching chains must never write, bump version, or notify.
    expect(update).not.toHaveBeenCalled();
    expect(fetchSpy).not.toHaveBeenCalled();
    const afterRoom = await store.getRoom(created.code);
    expect(afterRoom).toEqual(before);
    expect(afterRoom!.version).toBe(before.version);

    // Auth and index validation.
    await expect(getDoodleChain(created.code, null, 0)).rejects.toMatchObject({ status: 401 });
    await expect(getDoodleChain(created.code, created.displayToken, 0)).rejects.toMatchObject({ status: 401 });
    for (const bad of [null, "", "-1", "1.5", "abc", "99", 99]) {
      await expect(getDoodleChain(created.code, p1.token, bad)).rejects.toMatchObject({ status: 400 });
    }
  });
});
