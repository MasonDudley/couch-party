import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
vi.mock("next/server", () => ({ after: (fn: () => unknown) => fn() }));

import { GET as getRoomRoute } from "@/app/api/rooms/[code]/route";
import { POST as postActionRoute } from "@/app/api/rooms/[code]/action/route";
import { POST as postFreshRoute } from "@/app/api/rooms/[code]/fresh/route";
import { POST as postJoinRoute } from "@/app/api/rooms/[code]/join/route";
import {
  SPECTATOR_FAIL_LIMIT,
  SPECTATOR_GET_LIMIT,
  act,
  createRoom,
  getDoodleChain,
  getView,
  hostHouseDeck,
  joinRoom,
  resetSpectatorRateLimits,
  startFreshRoom,
  submitFeedback,
} from "@/lib/server/rooms";
import { getStore, resetMemoryStore } from "@/lib/server/store";
import type { SwayView } from "@/games/sway/view";
import type { MafiaView } from "@/games/mafia/module";
import type { DoodleView } from "@/games/doodle/module";
import type { ThinkView } from "@/games/thinkalike/module";
import type { TwoTruthsView } from "@/games/twotruths/module";
import type { RoundView } from "@/games/rounds/module";
import type { ArcadeView } from "@/games/arcade/module";
import type { GolfView } from "@/games/sports/golf";
import type { PoolView } from "@/games/sports/pool";

const origEnv = { ...process.env };

beforeEach(() => {
  for (const k of ["SUPABASE_URL", "NEXT_PUBLIC_SUPABASE_URL", "SUPABASE_SERVICE_ROLE_KEY"]) {
    delete process.env[k];
  }
  resetMemoryStore();
  resetSpectatorRateLimits();
});

afterEach(() => {
  process.env = { ...origEnv };
  vi.restoreAllMocks();
  vi.useRealTimers();
});

async function setupRoom(opts: { noTv?: boolean; players?: number; ip?: string } = {}) {
  const created = await createRoom({
    ip: opts.ip ?? "10.0.0.1",
    houseKey: "secret-house-key-abc",
    noTv: opts.noTv ?? false,
  });
  const count = opts.players ?? 2;
  const players: Array<{ playerId: string; token: string; name: string }> = [];
  for (let i = 0; i < count; i++) {
    const name = i === 0 ? "Host" : `Player ${i}`;
    const joined = await joinRoom(created.code, {
      name,
      avatar: "🙂",
      color: "#f4b740",
      clientId: `client-${i}`,
    });
    players.push({ ...joined, name });
  }
  const hostView = await getView(created.code, players[0].token);
  return { ...created, players, spectatorToken: hostView.spectatorToken! };
}

function routeReq(path: string, init: { method?: string; token?: string | null; ip?: string; body?: unknown } = {}) {
  const headers: Record<string, string> = {};
  if (init.token) headers.Authorization = `Bearer ${init.token}`;
  if (init.ip) headers["x-forwarded-for"] = init.ip;
  if (init.body !== undefined) headers["Content-Type"] = "application/json";
  return new Request(`http://localhost:3000${path}`, {
    method: init.method ?? "GET",
    headers,
    body: init.body !== undefined ? JSON.stringify(init.body) : undefined,
  });
}

describe("Phase 3A: Room-scoped read-only spectator token flow", () => {
  it("generates a distinct spectatorToken per room, exposes it only to seated players, and serves spectator HubView", async () => {
    const r = await setupRoom({ players: 2 });

    expect(r.spectatorToken).toBeTruthy();
    expect(r.spectatorToken.length).toBeGreaterThanOrEqual(24);
    expect(r.spectatorToken).not.toBe(r.displayToken);

    // Seated non-host player also receives spectatorToken.
    const guestView = await getView(r.code, r.players[1].token);
    expect(guestView.viewer).toBe("player");
    expect(guestView.spectatorToken).toBe(r.spectatorToken);

    // Display view does not expose spectatorToken.
    const displayView = await getView(r.code, r.displayToken);
    expect(displayView.viewer).toBe("display");
    expect(displayView.spectatorToken).toBeNull();

    // HTTP GET /api/rooms/[code]?spectate=1 with Bearer spectatorToken succeeds read-only.
    const res = await getRoomRoute(
      routeReq(`/api/rooms/${r.code}?spectate=1`, { token: r.spectatorToken, ip: "10.0.1.1" }),
      { params: Promise.resolve({ code: r.code }) },
    );
    expect(res.status).toBe(200);
    const body = (await res.json()) as { view: Awaited<ReturnType<typeof getView>> };
    expect(body.view.code).toBe(r.code);
    expect(body.view.viewer).toBe("spectator");
    expect(body.view.me).toBeNull();
    expect(body.view.spectatorToken).toBeNull();
    expect(body.view.players).toHaveLength(2);

    // Lowercase code in URL is normalized properly.
    const lowerRes = await getRoomRoute(
      routeReq(`/api/rooms/${r.code.toLowerCase()}?spectate=1`, { token: r.spectatorToken, ip: "10.0.1.1" }),
      { params: Promise.resolve({ code: r.code.toLowerCase() }) },
    );
    expect(lowerRes.status).toBe(200);
  });

  it("scopes spectatorToken strictly to one room and rotates it on startFreshRoom", async () => {
    const rA = await setupRoom({ ip: "10.0.2.1" });
    const rB = await setupRoom({ ip: "10.0.2.2" });
    expect(rA.spectatorToken).not.toBe(rB.spectatorToken);

    // Room A's spectatorToken must NOT open Room B.
    const crossSpectate = await getRoomRoute(
      routeReq(`/api/rooms/${rB.code}?spectate=1`, { token: rA.spectatorToken, ip: "10.0.2.3" }),
      { params: Promise.resolve({ code: rB.code }) },
    );
    expect(crossSpectate.status).toBe(404);
    await expect(getView(rB.code, rA.spectatorToken)).rejects.toMatchObject({ status: 401 });

    // startFreshRoom issues a brand-new spectatorToken for the fresh room.
    const moved = await startFreshRoom(rA.code, rA.players[0].token, "10.0.2.1");
    const oldSpectatorView = await getView(rA.code, rA.spectatorToken, { spectate: true, ip: "10.0.2.4" });
    expect(oldSpectatorView.movedTo).toBe(moved.code);

    // Old spectator token must NOT work on the fresh room.
    await expect(getView(moved.code, rA.spectatorToken, { spectate: true, ip: "10.0.2.4" })).rejects.toMatchObject({
      status: 404,
    });
    const freshPlayer = await joinRoom(moved.code, { name: "Host", avatar: "", color: "" });
    const freshView = await getView(moved.code, freshPlayer.token);
    expect(freshView.spectatorToken).toBeTruthy();
    expect(freshView.spectatorToken).not.toBe(rA.spectatorToken);
    const validFreshSpectate = await getView(moved.code, freshView.spectatorToken, { spectate: true, ip: "10.0.2.4" });
    expect(validFreshSpectate.viewer).toBe("spectator");
    expect(validFreshSpectate.code).toBe(moved.code);
  });
});

describe("Phase 3A: Clean 404s, bare code rejection, and locked rooms", () => {
  it("returns 404 uniformly for bad code, missing token, bad token, displayToken, and playerToken on ?spectate=1", async () => {
    const r = await setupRoom();

    const cases: Array<{ code: string; token: string | null }> = [
      { code: "ZZZZ", token: r.spectatorToken },
      { code: "ZZZZ", token: null },
      { code: r.code, token: null },
      { code: r.code, token: "wrong-token" },
      { code: r.code, token: r.displayToken },
      { code: r.code, token: r.players[0].token },
    ];

    for (const c of cases) {
      const res = await getRoomRoute(
        routeReq(`/api/rooms/${c.code}?spectate=1`, { token: c.token, ip: "10.0.3.1" }),
        { params: Promise.resolve({ code: c.code }) },
      );
      expect(res.status).toBe(404);
    }

    // Bare GET /api/rooms/[code] without token never opens the room.
    const bareRes = await getRoomRoute(
      routeReq(`/api/rooms/${r.code}`, { token: null, ip: "10.0.3.2" }),
      { params: Promise.resolve({ code: r.code }) },
    );
    expect(bareRes.status).toBe(401);
  });

  it("keeps locked rooms locked to strangers while seated players' spectator link stays readable", async () => {
    const r = await setupRoom({ players: 2 });
    await act(r.code, r.players[0].token, { type: "lateJoin", allow: false });

    // Stranger cannot join locked room.
    const joinRes = await postJoinRoute(
      routeReq(`/api/rooms/${r.code}/join`, { method: "POST", body: { name: "Stranger", avatar: "", color: "" } }),
      { params: Promise.resolve({ code: r.code }) },
    );
    expect(joinRes.status).toBe(409);

    // Stranger without token cannot scrape locked room.
    const bareSpectate = await getRoomRoute(
      routeReq(`/api/rooms/${r.code}?spectate=1`, { token: null, ip: "10.0.4.1" }),
      { params: Promise.resolve({ code: r.code }) },
    );
    expect(bareSpectate.status).toBe(404);

    // Seated player's shared spectatorToken still works read-only.
    const validSpectate = await getRoomRoute(
      routeReq(`/api/rooms/${r.code}?spectate=1`, { token: r.spectatorToken, ip: "10.0.4.2" }),
      { params: Promise.resolve({ code: r.code }) },
    );
    expect(validSpectate.status).toBe(200);
  });
});

describe("Phase 3A: Strict read-only enforcement & authenticate() isolation", () => {
  it("rejects spectatorToken and null on all mutating and private endpoints (act, startFreshRoom, house, feedback, chain)", async () => {
    const r = await setupRoom({ players: 3 });
    await act(r.code, r.players[0].token, { type: "startGame", game: "doodle" });

    for (const token of [r.spectatorToken, null]) {
      // Cannot wipe / start a fresh room (authenticate() never accepts null or spectatorToken).
      const freshRes = await postFreshRoute(
        routeReq(`/api/rooms/${r.code}/fresh`, { method: "POST", token, ip: "10.0.5.1" }),
        { params: Promise.resolve({ code: r.code }) },
      );
      expect(freshRes.status).toBe(403);
      await expect(startFreshRoom(r.code, token, "10.0.5.1")).rejects.toMatchObject({ status: 403 });

      // Cannot send any hub or game action (vote, host powers, rename, leave, endGame).
      for (const action of [
        { type: "endGame" },
        { type: "backToLobby" },
        { type: "passHost", playerId: r.players[1].playerId },
        { type: "removePlayer", playerId: r.players[1].playerId },
        { type: "leave" },
        { type: "rename", name: "Hacker" },
        { type: "lateJoin", allow: false },
        { type: "game", action: { type: "next" } },
      ]) {
        const actRes = await postActionRoute(
          routeReq(`/api/rooms/${r.code}/action`, { method: "POST", token, body: action }),
          { params: Promise.resolve({ code: r.code }) },
        );
        expect(actRes.status).toBe(401);
      }

      // Cannot access house deck, submit feedback, or read Doodle player chains.
      await expect(hostHouseDeck(r.code, token)).rejects.toMatchObject({ status: 403 });
      await expect(submitFeedback(r.code, token, { game: "doodle", category: "bug" })).rejects.toMatchObject({
        status: 401,
      });
      await expect(getDoodleChain(r.code, token, 0)).rejects.toMatchObject({ status: 401 });
    }
  });

  it("never writes room state, touches presence, bumps version, or broadcasts notify on spectator polls (even past phase endsAt)", async () => {
    const r = await setupRoom({ players: 3 });
    await act(r.code, r.players[0].token, { type: "startGame", game: "doodle" });

    const store = getStore();
    const before = structuredClone((await store.getRoom(r.code))!);
    const updateSpy = vi.spyOn(store, "updateRoom");
    const touchSpy = vi.spyOn(store, "touchPresence");
    process.env.SUPABASE_URL = "https://example.supabase.co";
    process.env.SUPABASE_SERVICE_ROLE_KEY = "sb_secret_test";
    const fetchSpy = vi.spyOn(globalThis, "fetch").mockResolvedValue(new Response(null, { status: 200 }));

    // Jump clock past the drawing deadline so maintainHub WOULD mutate if called.
    vi.spyOn(Date, "now").mockReturnValue(Date.now() + 300_000);

    // ?spectate=1 with spectatorToken must remain strictly read-only;
    // without ?spectate=1, a spectatorToken is rejected with 401 (never falls back to spectating).
    const v1 = await getView(r.code, r.spectatorToken, { spectate: true, ip: "10.0.6.1" });
    expect(v1.viewer).toBe("spectator");
    await expect(getView(r.code, r.spectatorToken, { ip: "10.0.6.1" })).rejects.toMatchObject({ status: 401 });
    expect(updateSpy).not.toHaveBeenCalled();
    expect(touchSpy).not.toHaveBeenCalled();
    expect(fetchSpy).not.toHaveBeenCalled();

    const after = await store.getRoom(r.code);
    expect(after).toEqual(before);
    expect(after!.version).toBe(before.version);
  });
});

describe("Phase 3A: GET rate limiting on the spectator path", () => {
  it("rate-limits failed spectator probes per IP without blocking other IPs or authenticated players", async () => {
    const r = await setupRoom({ players: 2 });

    for (let i = 0; i < SPECTATOR_FAIL_LIMIT; i++) {
      const res = await getRoomRoute(
        routeReq(`/api/rooms/BAD${i % 9}?spectate=1`, { token: "nope", ip: "198.51.100.10" }),
        { params: Promise.resolve({ code: "ZZZZ" }) },
      );
      expect(res.status).toBe(404);
    }

    // 31st request from the same IP is rate-limited (429).
    const blocked = await getRoomRoute(
      routeReq(`/api/rooms/${r.code}?spectate=1`, { token: r.spectatorToken, ip: "198.51.100.10" }),
      { params: Promise.resolve({ code: r.code }) },
    );
    expect(blocked.status).toBe(429);

    // Different IP is unaffected.
    const otherIp = await getRoomRoute(
      routeReq(`/api/rooms/${r.code}?spectate=1`, { token: r.spectatorToken, ip: "198.51.100.11" }),
      { params: Promise.resolve({ code: r.code }) },
    );
    expect(otherIp.status).toBe(200);

    // Authenticated seated player on the same NAT IP is NOT blocked by spectator failures.
    const playerRes = await getRoomRoute(
      routeReq(`/api/rooms/${r.code}`, { token: r.players[0].token, ip: "198.51.100.10" }),
      { params: Promise.resolve({ code: r.code }) },
    );
    expect(playerRes.status).toBe(200);
  });

  it("rate-limits excessive valid spectator GETs per IP and resets after the sliding window", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-11-19T02:00:00Z"));
    const r = await setupRoom({ players: 2 });

    for (let i = 0; i < SPECTATOR_GET_LIMIT; i++) {
      const view = await getView(r.code, r.spectatorToken, { spectate: true, ip: "198.51.100.20" });
      expect(view.viewer).toBe("spectator");
    }

    await expect(getView(r.code, r.spectatorToken, { spectate: true, ip: "198.51.100.20" })).rejects.toMatchObject({
      status: 429,
    });

    // Advance past the 60s sliding window -> allowed again.
    vi.advanceTimersByTime(60_001);
    const recovered = await getView(r.code, r.spectatorToken, { spectate: true, ip: "198.51.100.20" });
    expect(recovered.viewer).toBe("spectator");
  });

  it("never rate-limits the non-spectate player/display path or poisons the spectator failure bucket", async () => {
    const r = await setupRoom({ players: 3 });
    await act(r.code, r.players[0].token, { type: "removePlayer", playerId: r.players[2].playerId, block: true });

    const ip = "198.51.100.30";
    for (let i = 0; i < SPECTATOR_FAIL_LIMIT + 1; i++) {
      const res = await getRoomRoute(
        routeReq(`/api/rooms/${r.code}`, { token: "bad-token", ip }),
        { params: Promise.resolve({ code: r.code }) },
      );
      expect(res.status).toBe(401);
    }

    // Removed player still receives 403 removed, and closed/missing rooms still receive 404 (never 429).
    const removedRes = await getRoomRoute(
      routeReq(`/api/rooms/${r.code}`, { token: r.players[2].token, ip }),
      { params: Promise.resolve({ code: r.code }) },
    );
    expect(removedRes.status).toBe(403);
    expect((await removedRes.json()) as { code?: string }).toMatchObject({ code: "removed" });

    const missingRes = await getRoomRoute(
      routeReq("/api/rooms/ZZZZ", { token: "bad-token", ip }),
      { params: Promise.resolve({ code: "ZZZZ" }) },
    );
    expect(missingRes.status).toBe(404);

    // Valid ?spectate=1 GET from the same IP still returns 200.
    const specRes = await getRoomRoute(
      routeReq(`/api/rooms/${r.code}?spectate=1`, { token: r.spectatorToken, ip }),
      { params: Promise.resolve({ code: r.code }) },
    );
    expect(specRes.status).toBe(200);
  });

  it("does not rate-limit spectator GETs when clientIp falls back to 'local' (LAN hosting without proxy headers)", async () => {
    const r = await setupRoom({ players: 2 });

    for (let i = 0; i < SPECTATOR_FAIL_LIMIT + 5; i++) {
      const res = await getRoomRoute(
        routeReq(`/api/rooms/${r.code}?spectate=1`, { token: "bad-token" }),
        { params: Promise.resolve({ code: r.code }) },
      );
      expect(res.status).toBe(404);
    }

    for (let i = 0; i < SPECTATOR_GET_LIMIT + 5; i++) {
      const res = await getRoomRoute(
        routeReq(`/api/rooms/${r.code}?spectate=1`, { token: r.spectatorToken }),
        { params: Promise.resolve({ code: r.code }) },
      );
      expect(res.status).toBe(200);
    }
  });
});

describe("Phase 3A: No-leak guarantees across hub and all game modules", () => {
  it("never leaks displayToken, hashes, player tokens, clientHashes, or spectatorToken in spectator HubView", async () => {
    const r = await setupRoom({ players: 3 });
    await act(r.code, r.players[0].token, { type: "removePlayer", playerId: r.players[2].playerId, block: true });

    const stored = (await getStore().getRoom(r.code))!;
    const specView = await getView(r.code, r.spectatorToken, { spectate: true, ip: "10.0.8.1" });
    const json = JSON.stringify(specView);

    expect(specView.viewer).toBe("spectator");
    expect(specView.me).toBeNull();
    expect(specView.spectatorToken).toBeNull();
    expect(json).not.toContain(r.displayToken);
    expect(json).not.toContain(stored.state.displayTokenHash);
    expect(json).not.toContain(stored.state.houseKeyHash!);
    expect(json).not.toContain(r.spectatorToken);
    for (const p of r.players) {
      expect(json).not.toContain(p.token);
    }
    for (const p of stored.state.players) {
      expect(json).not.toContain(p.tokenHash);
      for (const ch of p.clientHashes ?? []) expect(json).not.toContain(ch);
    }
    for (const h of stored.state.removedTokenHashes ?? []) expect(json).not.toContain(h);
    for (const h of stored.state.removedClientHashes ?? []) expect(json).not.toContain(h);
  });

  it("masks all private player/host data in spectator views across Mafia, Sway, Doodle, Think Alike, Two Truths, Rounds, Arcade, and Sports", async () => {
    const r = await setupRoom({ players: 5 });
    const host = r.players[0];
    const p1 = r.players[1];

    // 1. Mafia: night phase — no living roles, no detective intel, no mafia teammates/teamPicks.
    await act(r.code, host.token, { type: "startGame", game: "mafia" });
    const mafiaRolesHost = (await getView(r.code, host.token)).game!.view as MafiaView;
    await act(r.code, host.token, { type: "game", action: { type: "advance", phaseId: mafiaRolesHost.phaseId } });
    const mafiaSpec = await getView(r.code, r.spectatorToken, { spectate: true, ip: "10.0.9.1" });
    const mafiaGame = mafiaSpec.game!.view as MafiaView;
    expect(mafiaGame.phase).toBe("night");
    expect(mafiaGame.me).toBeNull();
    expect(Object.keys(mafiaGame.publicRoles)).toHaveLength(0);
    expect(JSON.stringify(mafiaSpec)).not.toContain("teamPicks");
    expect(JSON.stringify(mafiaSpec)).not.toContain("intelHistory");

    // 2. Sway (crowd submit): host review queue and player submissions must not leak to spectator.
    await act(r.code, host.token, { type: "backToLobby" });
    await act(r.code, host.token, { type: "gameSettings", game: "sway", patch: { mode: "crowd" } });
    await act(r.code, host.token, { type: "startGame", game: "sway" });
    await act(r.code, p1.token, {
      type: "game",
      action: {
        type: "submit",
        id: "sub-1",
        card: { format: "position", text: "TOP_SECRET_CROWD_CARD_XYZ", heat: 1 },
      },
    });
    const swayHost = await getView(r.code, host.token);
    expect((swayHost.game!.view as SwayView).host?.review).toHaveLength(1);
    const swaySpec = await getView(r.code, r.spectatorToken, { spectate: true, ip: "10.0.9.2" });
    const swayGame = swaySpec.game!.view as SwayView;
    expect(swayGame.me).toBeNull();
    expect(swayGame.host).toBeNull();
    expect(JSON.stringify(swaySpec)).not.toContain("TOP_SECRET_CROWD_CARD_XYZ");

    // 3. Doodle (draw): secret prompts & in-progress drawings must not leak.
    await act(r.code, host.token, { type: "backToLobby" });
    await act(r.code, host.token, { type: "startGame", game: "doodle" });
    const p1Doodle = (await getView(r.code, p1.token)).game!.view as DoodleView;
    const secretPrompt = p1Doodle.me!.prompt!.text!;
    const doodleSpec = await getView(r.code, r.spectatorToken, { spectate: true, ip: "10.0.9.3" });
    const doodleGame = doodleSpec.game!.view as DoodleView;
    expect(doodleGame.me).toBeNull();
    expect(doodleGame.chain).toBeNull();
    expect(doodleGame.allChains).toBeNull();
    expect(JSON.stringify(doodleSpec)).not.toContain(secretPrompt);

    // 4. Think Alike (answer): private answers hidden from spectator.
    await act(r.code, host.token, { type: "backToLobby" });
    await act(r.code, host.token, { type: "startGame", game: "thinkalike" });
    await act(r.code, p1.token, { type: "game", action: { type: "answer", text: "SECRET_HERD_ANSWER_99" } });
    const thinkSpec = await getView(r.code, r.spectatorToken, { spectate: true, ip: "10.0.9.4" });
    const thinkGame = thinkSpec.game!.view as ThinkView;
    expect(thinkGame.me).toBeNull();
    expect(thinkGame.groups).toBeNull();
    expect(JSON.stringify(thinkSpec)).not.toContain("SECRET_HERD_ANSWER_99");

    // 5. Two Truths (write): unrevealed statements and lie index hidden.
    await act(r.code, host.token, { type: "backToLobby" });
    await act(r.code, host.token, { type: "startGame", game: "twotruths" });
    await act(r.code, p1.token, {
      type: "game",
      action: { type: "write", statements: ["SECRET_T1", "SECRET_T2", "SECRET_LIE_3"], lie: 2 },
    });
    const ttSpec = await getView(r.code, r.spectatorToken, { spectate: true, ip: "10.0.9.5" });
    const ttGame = ttSpec.game!.view as TwoTruthsView;
    expect(ttGame.me).toBeNull();
    expect(ttGame.lie).toBeNull();
    expect(ttGame.votesBy).toBeNull();
    expect(JSON.stringify(ttSpec)).not.toContain("SECRET_LIE_3");

    // 6. Rounds (bluff): secret answer and bluff submissions hidden before reveal.
    await act(r.code, host.token, { type: "backToLobby" });
    await act(r.code, host.token, { type: "startGame", game: "bluff" });
    const bluffSpec = await getView(r.code, r.spectatorToken, { spectate: true, ip: "10.0.9.6" });
    const bluffGame = bluffSpec.game!.view as RoundView;
    expect(bluffGame.me).toBeNull();
    expect(bluffGame.answer).toBeNull();
    expect(bluffGame.winningOption).toBeNull();
    expect(bluffGame.betsBy).toBeNull();

    // 7. Arcade (codebreak): secret code hidden and me/review null.
    await act(r.code, host.token, { type: "backToLobby" });
    await act(r.code, host.token, { type: "startGame", game: "codebreak" });
    const arcSpec = await getView(r.code, r.spectatorToken, { spectate: true, ip: "10.0.9.7" });
    const arcGame = arcSpec.game!.view as ArcadeView;
    expect(arcGame.me).toBeNull();
    expect(arcGame.review).toBeNull();
    expect(arcGame.code).toEqual([]);

    // 8. Sports (minigolf & pool): me null/-1 and cannot play/shoot.
    await act(r.code, host.token, { type: "backToLobby" });
    await act(r.code, host.token, { type: "startGame", game: "minigolf" });
    const golfSpec = await getView(r.code, r.spectatorToken, { spectate: true, ip: "10.0.9.8" });
    const golfGame = golfSpec.game!.view as GolfView;
    expect(golfGame.me).toBeNull();
    expect(golfGame.canPlay).toBe(false);

    await act(r.code, host.token, { type: "backToLobby" });
    await act(r.code, host.token, { type: "startGame", game: "pool" });
    const poolSpec = await getView(r.code, r.spectatorToken, { spectate: true, ip: "10.0.9.9" });
    const poolGame = poolSpec.game!.view as PoolView;
    expect(poolGame.me).toBe(-1);
    expect(poolGame.canShoot).toBe(false);
  });
});
