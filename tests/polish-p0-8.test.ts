import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
vi.mock("next/server", () => ({ after: (fn: () => unknown) => fn() }));
import {
  act,
  createRoom,
  DISPLAY_NOTIFY_THROTTLE_MS,
  joinRoom,
  resetNotifyThrottle,
} from "@/lib/server/rooms";
import { getStore, resetMemoryStore } from "@/lib/server/store";
import type { ArcadeView, State as ArcadeState } from "@/games/arcade/module";
import { makeRoom, type TestRoom } from "./helpers";

const env = { ...process.env };

beforeEach(() => {
  for (const k of ["SUPABASE_URL", "NEXT_PUBLIC_SUPABASE_URL", "SUPABASE_SERVICE_ROLE_KEY"]) {
    delete process.env[k];
  }
  delete process.env.COUCH_PARTY_STORE_DELAY_MS;
  resetMemoryStore();
  resetNotifyThrottle();
});

afterEach(() => {
  process.env = { ...env };
  vi.restoreAllMocks();
  vi.useRealTimers();
});

const s = (r: TestRoom) => r.state<ArcadeState>();
const gameAct = (r: TestRoom, who: string, a: object) =>
  r.game(who, { ...a, phaseId: s(r).phaseId });

function tapRoom(settings = {}, count = 2) {
  const r = makeRoom(count, (h) => {
    h.selectedGame = "taptarget";
    h.gameSettings.taptarget = { rounds: 3, seconds: 30, difficulty: "hard", autoNext: false, ...settings };
  });
  r.act("p0", { type: "startGame" });
  r.tick(5000);
  return r;
}

describe("P0-8: batched taps, late autosave drops, per-room write lock, and displayOnly throttling", () => {
  it("scores batched taps accurately, stays idempotent on retries, and rejects future targets", () => {
    const r = tapRoom();
    const win = 1500; // hard difficulty
    const t0 = s(r).startedAt;
    const f0 = s(r).item.tap[0];
    const f1 = s(r).item.tap[1];
    const f2 = s(r).item.tap[2];
    const hit0 = f0.cells.indexOf(f0.target);
    const miss1 = f1.cells.findIndex((c) => c !== f1.target);
    const hit2 = f2.cells.indexOf(f2.target);

    // Advance into frame 2 so frames 0, 1, 2 have all appeared, but frame 3 is still in the future.
    r.tick(win * 2 + 300);

    // Future target rejected.
    expect(() =>
      gameAct(r, "p0", { type: "taps", taps: [{ index: 3, cell: 0, at: t0 + win * 3 }] }),
    ).toThrow(/appeared/);

    // Invalid batch shapes rejected.
    expect(() => gameAct(r, "p0", { type: "taps", taps: [] })).toThrow(/between 1 and 32/);
    expect(() =>
      gameAct(r, "p0", { type: "taps", taps: [{ index: 0, cell: 99, at: t0 }] }),
    ).toThrow(/valid/);

    // Valid batch: frame 0 hit at start (+110), frame 1 miss (-25), frame 2 hit at +300ms (+108).
    const batch = [
      { index: 0, cell: hit0, at: t0 },
      { index: 1, cell: miss1, at: t0 + win + 200 },
      { index: 2, cell: hit2, at: t0 + win * 2 + 300 },
    ];
    gameAct(r, "p0", { type: "taps", taps: batch });
    expect(s(r).players.p0.tapAttempts).toEqual({ "0": true, "1": false, "2": true });
    expect(s(r).players.p0.tapPoints).toBe(110 - 25 + 108);

    // Re-sending the exact same batch (e.g. after a client retry) is idempotent and does not double-score.
    const pointsBefore = s(r).players.p0.tapPoints;
    gameAct(r, "p0", { type: "taps", taps: batch });
    expect(s(r).players.p0.tapPoints).toBe(pointsBefore);
  });

  it("accepts a final tap batch within TAP_GRACE_MS of deadline and silently drops late background flushes", () => {
    const r = tapRoom({ seconds: 30 });
    const playPhaseId = s(r).phaseId;
    const f0 = s(r).item.tap[0];
    const hit0 = f0.cells.indexOf(f0.target);

    // 400ms past the 30s buzzer (before maintain closes play): still accepted for taps.
    r.clock.now += 30_400;
    r.game("p0", { type: "taps", phaseId: playPhaseId, taps: [{ index: 0, cell: hit0, at: s(r).startedAt }] });
    expect(s(r).players.p0.tapAttempts["0"]).toBe(true);

    // After maintain closed play into reveal, a late tap batch carrying the old playPhaseId is silently dropped.
    expect(s(r).phase).toBe("reveal");
    expect(() =>
      r.game("p1", { type: "taps", phaseId: playPhaseId, taps: [{ index: 0, cell: hit0, at: s(r).startedAt }] }),
    ).not.toThrow();
    expect(s(r).players.p1.tapAttempts["0"]).toBeUndefined();

    // Past the 800ms tap grace window while still in play: silently dropped instead of throwing.
    const r2 = tapRoom({ seconds: 30 });
    const f20 = s(r2).item.tap[0];
    const hit20 = f20.cells.indexOf(f20.target);
    r2.clock.now += 31_000;
    expect(() =>
      gameAct(r2, "p1", { type: "taps", taps: [{ index: 0, cell: hit20, at: s(r2).startedAt }] }),
    ).not.toThrow();
    expect(s(r2).players.p1.tapAttempts["0"]).toBeUndefined();

    // Non-final TileTangle autosave after deadline is also silently dropped (while final=true throws Time is up).
    const tr = makeRoom(2, (h) => {
      h.selectedGame = "tiletangle";
      h.gameSettings.tiletangle = { rounds: 3, seconds: 30, autoNext: false };
    });
    tr.act("p0", { type: "startGame" });
    tr.tick(5000);
    tr.clock.now += 30_500;
    const emptyLayout = s(tr).item.letters.map(() => -1);
    expect(() =>
      gameAct(tr, "p0", { type: "layout", positions: emptyLayout, revision: 1, final: false }),
    ).not.toThrow();
    // On a fresh expired room, final=true still throws Time is up.
    const tr2 = makeRoom(2, (h) => {
      h.selectedGame = "tiletangle";
      h.gameSettings.tiletangle = { rounds: 3, seconds: 30, autoNext: false };
    });
    tr2.act("p0", { type: "startGame" });
    tr2.tick(5000);
    tr2.clock.now += 30_500;
    const emptyLayout2 = s(tr2).item.letters.map(() => -1);
    expect(() =>
      gameAct(tr2, "p0", { type: "layout", positions: emptyLayout2, revision: 1, final: true }),
    ).toThrow(/Time is up/);
  });

  it("serializes concurrent same-room writes in-process with zero CAS retry failures", async () => {
    process.env.COUCH_PARTY_STORE_DELAY_MS = "5";
    resetMemoryStore();

    const created = await createRoom({ ip: "lock-test", houseKey: null });
    const seats = [];
    for (let i = 0; i < 8; i++) {
      seats.push(await joinRoom(created.code, { name: `P${i + 1}`, avatar: "🎯", color: "#6e8bff" }));
    }
    await act(created.code, seats[0].token, { type: "selectGame", game: "taptarget" });
    await act(created.code, seats[0].token, { type: "startGame" });

    // Advance past the 5s ready countdown.
    const startNow = Date.now() + 6000;
    vi.spyOn(Date, "now").mockReturnValue(startNow);
    const view = (await act(created.code, seats[0].token, {
      type: "game",
      action: { type: "pause", phaseId: 1 },
    }))!;
    // Unpause immediately so we're in live play with phaseId known.
    const resumed = (await act(created.code, seats[0].token, {
      type: "game",
      action: { type: "resume", phaseId: (view.game!.view as ArcadeView).phaseId },
    }))!;
    const g = resumed.game!.view as ArcadeView;
    const hit0 = g.tapDeck[0].cells.indexOf(g.tapDeck[0].target);

    const store = getStore();
    const updateSpy = vi.spyOn(store, "updateRoom");

    // All 8 players submit simultaneously under simulated store delay.
    const replies = await Promise.all(
      seats.map((seat) =>
        act(created.code, seat.token, {
          type: "game",
          action: { type: "taps", phaseId: g.phaseId, taps: [{ index: 0, cell: hit0, at: g.startedAt }] },
        }),
      ),
    );
    expect(replies.every((r) => r !== null)).toBe(true);
    // Exact 1 write per action (0 CAS retries!).
    expect(updateSpy).toHaveBeenCalledTimes(8);
    const saved = (await store.getRoom(created.code))!;
    const st = saved.state.game!.state as ArcadeState;
    for (const seat of seats) {
      expect(st.players[seat.playerId].tapAttempts["0"]).toBe(true);
    }
  });

  it("tags private Arcade play updates as displayOnly, throttles them, and immediately broadcasts transitions", async () => {
    // Initialize the in-memory store before enabling Supabase broadcast env vars.
    getStore();
    process.env.SUPABASE_URL = "https://example.supabase.co";
    process.env.SUPABASE_SERVICE_ROLE_KEY = "sb_secret_test";

    let now = 1_700_000_000_000;
    vi.spyOn(Date, "now").mockImplementation(() => now);

    const broadcasts: Array<{ version: number; displayOnly?: boolean }> = [];
    vi.spyOn(globalThis, "fetch").mockImplementation(async (_url, init) => {
      const parsed = JSON.parse(String(init?.body ?? "{}")) as {
        messages?: Array<{ payload: { version: number; displayOnly?: boolean } }>;
      };
      for (const m of parsed.messages ?? []) broadcasts.push(m.payload);
      return new Response(null, { status: 200 });
    });

    const created = await createRoom({ ip: "notify-test", houseKey: null });
    const p1 = await joinRoom(created.code, { name: "Alice", avatar: "🦊", color: "#6e8bff" });
    const p2 = await joinRoom(created.code, { name: "Bob", avatar: "🐼", color: "#ff5ca8" });
    await act(created.code, p1.token, { type: "selectGame", game: "taptarget" });
    await act(created.code, p1.token, { type: "startGame" });

    // Move past 5s ready countdown and past the throttle window.
    now += 10_000;
    broadcasts.length = 0;

    // Trigger transition ready -> play via a no-op-free read or pause/resume?
    // Actually act() runs maintainHub AFTER applyHubAction, so first advance via getView:
    const { getView } = await import("@/lib/server/rooms");
    const playView = await getView(created.code, p1.token);
    const g = playView.game!.view as ArcadeView;
    expect(g.phase).toBe("play");
    // Ready -> play transition MUST broadcast immediately with displayOnly omitted.
    expect(broadcasts).toHaveLength(1);
    expect(broadcasts[0].displayOnly).toBeUndefined();

    // Advance past throttle window so first private progress ping fires.
    now += DISPLAY_NOTIFY_THROTTLE_MS + 100;
    broadcasts.length = 0;

    const hit0 = g.tapDeck[0].cells.indexOf(g.tapDeck[0].target);
    await act(created.code, p1.token, {
      type: "game",
      action: { type: "taps", phaseId: g.phaseId, taps: [{ index: 0, cell: hit0, at: g.startedAt }] },
    });
    expect(broadcasts).toHaveLength(1);
    expect(broadcasts[0].displayOnly).toBe(true);

    // Another private tap 200ms later is throttled (no broadcast storm).
    now += 200;
    await act(created.code, p2.token, {
      type: "game",
      action: { type: "taps", phaseId: g.phaseId, taps: [{ index: 0, cell: hit0, at: g.startedAt }] },
    });
    expect(broadcasts).toHaveLength(1);

    // Host pause 100ms later MUST bypass the displayOnly throttle and broadcast to everyone immediately.
    now += 100;
    await act(created.code, p1.token, {
      type: "game",
      action: { type: "pause", phaseId: g.phaseId },
    });
    expect(broadcasts).toHaveLength(2);
    expect(broadcasts[1].displayOnly).toBeUndefined();
  });
});
