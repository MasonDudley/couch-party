import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
vi.mock("next/server", () => ({ after: () => {} }));
import { addPlayer, CONNECTED_MS } from "@/lib/hub/engine";
import { act, createRoom, getView, hashSecret, joinRoom } from "@/lib/server/rooms";
import { getStore, resetMemoryStore } from "@/lib/server/store";
import { POST as joinRoute } from "@/app/api/rooms/[code]/join/route";
import { GET as roomRoute } from "@/app/api/rooms/[code]/route";
import { POST as actionRoute } from "@/app/api/rooms/[code]/action/route";
import { hostNeedsAttention } from "@/app/play/[code]/HostMenu";
import type { State as RoundState } from "@/games/rounds/module";
import type { SwayState } from "@/games/sway/types";
import { makeRoom } from "./helpers";

const env = { ...process.env };
beforeEach(() => {
  for (const k of ["SUPABASE_URL", "NEXT_PUBLIC_SUPABASE_URL", "SUPABASE_SERVICE_ROLE_KEY"]) delete process.env[k];
  resetMemoryStore();
});
afterEach(() => {
  process.env = { ...env };
  vi.restoreAllMocks();
});

const ctx = (code: string) => ({ params: Promise.resolve({ code }) }) as never;

describe("P0-7 engine: leave, host handoff, and kick-sticks", () => {
  it("removes a non-host player mid-lobby without stranding them as offline", () => {
    const r = makeRoom(3);
    r.act("p1", { type: "leave" });
    expect(r.hub.players.map((p) => p.id)).toEqual(["p0", "p2"]);
    expect(r.hub.hostId).toBe("p0");
    expect(r.hub.removedTokenHashes).toBeUndefined();
    expect(hostNeedsAttention(r.view("p0"))).toBe(false);
  });

  it("removes a non-host player mid-game and unblocks the active phase", () => {
    const r = makeRoom(4);
    r.act("p0", { type: "startGame" });
    const phaseId = r.state<SwayState>().phaseId;
    for (const id of ["p0", "p1", "p3"]) r.game(id, { type: "vote", phaseId, side: "A" });
    expect(r.state<SwayState>().phase).toBe("opening_vote");

    r.act("p2", { type: "leave" });
    expect(r.hub.players.map((p) => p.id)).toEqual(["p0", "p1", "p3"]);
    expect(r.state<SwayState>().phase).toBe("split");
    expect(hostNeedsAttention(r.view("p0"))).toBe(false);
  });

  it("auto-passes host to the earliest-joined connected player when host leaves, and falls back if all are offline", () => {
    const r = makeRoom(3);
    // p1 is offline, p2 is connected: host leaving passes directly to p2.
    r.tick(CONNECTED_MS + 1, ["p1"]);
    r.act("p0", { type: "leave" }, r.present(["p1"]));
    expect(r.hub.players.map((p) => p.id)).toEqual(["p1", "p2"]);
    expect(r.hub.hostId).toBe("p2");
    expect(r.hub.hostAwaySince).toBeNull();

    // If the remaining host leaves while everyone else is offline, host still passes so room is never hostless.
    r.act("p2", { type: "leave" }, r.present(["p1"]));
    expect(r.hub.players.map((p) => p.id)).toEqual(["p1"]);
    expect(r.hub.hostId).toBe("p1");

    // Sole player leaving leaves hostId null; next player to join becomes host.
    r.act("p1", { type: "leave" });
    expect(r.hub.players).toEqual([]);
    expect(r.hub.hostId).toBeNull();
    addPlayer(r.hub, { id: "newHost", name: "New", avatar: "", color: "", tokenHash: "tn" }, r.clock.now + 10);
    expect(r.hub.hostId).toBe("newHost");
  });

  it("auto-passes host when host leaves mid-game and cleans up the active game", () => {
    const r = makeRoom(3);
    r.act("p0", { type: "startGame" });
    const phaseId = r.state<SwayState>().phaseId;
    r.game("p1", { type: "vote", phaseId, side: "A" });
    r.game("p2", { type: "vote", phaseId, side: "B" });
    r.act("p0", { type: "leave" });
    expect(r.hub.hostId).toBe("p1");
    expect(r.hub.players.map((p) => p.id)).toEqual(["p1", "p2"]);
    expect(r.state<SwayState>().phase).toBe("split");
  });

  it("advances Close Call when everyone else answers and the holdout host leaves", () => {
    const r = makeRoom(4, (h) => {
      h.selectedGame = "closecall";
    });
    r.act("p0", { type: "startGame" });
    const phaseId = r.state<RoundState>().phaseId;
    expect(r.state<RoundState>().phase).toBe("answer");

    r.game("p1", { type: "answer", text: "10", phaseId });
    r.game("p2", { type: "answer", text: "20", phaseId });
    r.game("p3", { type: "answer", text: "30", phaseId });
    expect(r.state<RoundState>().phase).toBe("answer");

    r.act("p0", { type: "leave" });
    expect(r.hub.hostId).toBe("p1");
    expect(r.hub.players.map((p) => p.id)).toEqual(["p1", "p2", "p3"]);
    expect(r.state<RoundState>().phase).toBe("bet");
  });

  it("lets a player removed without block rejoin with the same token and client hashes", () => {
    const r = makeRoom(2);
    addPlayer(
      r.hub,
      { id: "stale", name: "PhoneDied", avatar: "", color: "", tokenHash: "ts", clientHashes: ["cs1", "cs2"] },
      r.clock.now + 5,
    );
    r.act("p0", { type: "removePlayer", playerId: "stale" });
    expect(r.hub.players.some((p) => p.id === "stale")).toBe(false);
    expect(r.hub.removedTokenHashes).toBeUndefined();
    expect(r.hub.removedClientHashes).toBeUndefined();

    // Same tokenHash and clientHashes can rejoin cleanly.
    addPlayer(
      r.hub,
      { id: "stale2", name: "PhoneDied", avatar: "", color: "", tokenHash: "ts", clientHashes: ["cs1", "cs2"] },
      r.clock.now + 10,
    );
    expect(r.hub.players.some((p) => p.id === "stale2")).toBe(true);
  });

  it("blocks a removed player when block: true in lobby and mid-game, while never leaking hashes in views", () => {
    const r = makeRoom(2);
    addPlayer(
      r.hub,
      { id: "kicked", name: "Rowdy", avatar: "", color: "", tokenHash: "tk", clientHashes: ["ck1", "ck2"] },
      r.clock.now + 5,
    );
    r.act("p0", { type: "removePlayer", playerId: "kicked", block: true });

    // Lobby rejoin with either matching clientHash or tokenHash fails with 403 removed (even with allowLateJoin=true).
    expect(r.hub.allowLateJoin).toBe(true);
    expect(() =>
      addPlayer(
        r.hub,
        { id: "rejoin1", name: "Different Name", avatar: "", color: "", tokenHash: "fresh", clientHashes: ["ck1"] },
        r.clock.now + 10,
      ),
    ).toThrow(/removed/i);
    expect(() =>
      addPlayer(
        r.hub,
        { id: "rejoin2", name: "Another Name", avatar: "", color: "", tokenHash: "fresh2", clientHashes: ["ck2"] },
        r.clock.now + 11,
      ),
    ).toThrow(/removed/i);

    // Mid-game rejoin is also blocked.
    r.act("p0", { type: "startGame" });
    expect(() =>
      addPlayer(
        r.hub,
        { id: "rejoin3", name: "Sneaky", avatar: "", color: "", tokenHash: "fresh3", clientHashes: ["ck1"] },
        r.clock.now + 12,
      ),
    ).toThrow(/removed/i);

    // A different guest can still join cleanly.
    addPlayer(
      r.hub,
      { id: "friend", name: "Friend", avatar: "", color: "", tokenHash: "tf", clientHashes: ["other"] },
      r.clock.now + 13,
    );
    expect(r.hub.players.some((p) => p.id === "friend")).toBe(true);

    // Views never leak removed hashes or clientHashes.
    const serialized = JSON.stringify(r.view("p0")) + JSON.stringify(r.view("display"));
    expect(serialized).not.toMatch(/removedTokenHashes|removedClientHashes|clientHashes|ck1|ck2/);
  });

  it("allows a player who voluntarily left to rejoin the same room", () => {
    const r = makeRoom(2);
    addPlayer(
      r.hub,
      { id: "vol", name: "Alex", avatar: "", color: "", tokenHash: "tv", clientHashes: ["c-alex"] },
      r.clock.now + 5,
    );
    r.act("vol", { type: "leave" });
    expect(r.hub.players.some((p) => p.id === "vol")).toBe(false);

    addPlayer(
      r.hub,
      { id: "vol2", name: "Alex", avatar: "", color: "", tokenHash: "tv2", clientHashes: ["c-alex"] },
      r.clock.now + 10,
    );
    expect(r.hub.players.some((p) => p.id === "vol2")).toBe(true);
  });

  it("rejects new players in a locked lobby with 409", () => {
    const r = makeRoom(2);
    r.act("p0", { type: "lateJoin", allow: false });
    expect(r.hub.game).toBeNull();
    expect(() =>
      addPlayer(
        r.hub,
        { id: "newbie", name: "Newbie", avatar: "", color: "", tokenHash: "tn", clientHashes: ["cn"] },
        r.clock.now + 10,
      ),
    ).toThrow(expect.objectContaining({ status: 409, message: expect.stringMatching(/locked/i) }));
  });

  it("unlocks a locked room when the last player leaves so a new player can join", () => {
    const r = makeRoom(1);
    r.act("p0", { type: "lateJoin", allow: false });
    expect(r.hub.allowLateJoin).toBe(false);

    r.act("p0", { type: "leave" });
    expect(r.hub.players).toEqual([]);
    expect(r.hub.hostId).toBeNull();
    expect(r.hub.allowLateJoin).toBe(true);

    addPlayer(
      r.hub,
      { id: "newHost", name: "Fresh", avatar: "", color: "", tokenHash: "tn", clientHashes: ["cn"] },
      r.clock.now + 10,
    );
    expect(r.hub.players.map((p) => p.id)).toEqual(["newHost"]);
    expect(r.hub.hostId).toBe("newHost");
  });
});

describe("P0-7 server & API end-to-end", () => {
  it("handles leave + host handoff via action route without 401 or stale offline state", async () => {
    const created = await createRoom({ ip: "p07-leave", houseKey: null, noTv: true });
    const host = await joinRoom(created.code, { name: "Host", avatar: "🦊", color: "#ffb020", clientId: "dev-host" });
    const guest = await joinRoom(created.code, { name: "Guest", avatar: "🐸", color: "#ff5fa2", clientId: "dev-guest" });
    const third = await joinRoom(created.code, { name: "Third", avatar: "🐙", color: "#58d68d", clientId: "dev-third" });

    // Non-host leaves via HTTP action route.
    const leaveRes = await actionRoute(
      new Request(`https://test/api/rooms/${created.code}/action`, {
        method: "POST",
        headers: { Authorization: `Bearer ${guest.token}`, "Content-Type": "application/json" },
        body: JSON.stringify({ type: "leave" }),
      }),
      ctx(created.code),
    );
    expect(leaveRes.status).toBe(200);
    expect(await leaveRes.json()).toEqual({ view: null });

    const hostView = await getView(created.code, host.token);
    expect(hostView.players.map((p) => p.name)).toEqual(["Host", "Third"]);
    expect(hostNeedsAttention(hostView)).toBe(false);

    // Host leaves via act(); Third becomes host immediately.
    const hostLeaveResult = await act(created.code, host.token, { type: "leave" });
    expect(hostLeaveResult).toBeNull();
    const thirdView = await getView(created.code, third.token);
    expect(thirdView.me?.isHost).toBe(true);
    expect(thirdView.hostId).toBe(third.playerId);
    expect(thirdView.players.map((p) => p.name)).toEqual(["Third"]);

    // Voluntarily departed guest can rejoin.
    const rejoined = await joinRoom(created.code, { name: "Guest", avatar: "🐸", color: "#ff5fa2", clientId: "dev-guest" });
    expect(rejoined.playerId).toBeTruthy();
  });

  it("enforces kick-sticks across poll, action, cookie rejoin, and clientId rejoin in lobby and mid-game", async () => {
    const created = await createRoom({ ip: "p07-kick", houseKey: null, noTv: true });
    const host = await joinRoom(created.code, { name: "Host", avatar: "🦊", color: "#ffb020", clientId: "host-dev" });

    // Guest joins via HTTP route (receives HttpOnly cp_client cookie AND sends clientId).
    const joinRes = await joinRoute(
      new Request(`https://test/api/rooms/${created.code}/join`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name: "Troll", avatar: "😈", color: "#ff5fa2", clientId: "troll-storage-id" }),
      }),
      ctx(created.code),
    );
    expect(joinRes.status).toBe(200);
    const setCookie = joinRes.headers.get("set-cookie") ?? "";
    expect(setCookie).toContain("cp_client=");
    expect(setCookie).toContain("HttpOnly");
    expect(setCookie).toContain("Max-Age=604800");
    const cookiePair = setCookie.split(";")[0];
    const troll = (await joinRes.json()) as { playerId: string; token: string };

    // Host kicks and blocks Troll while in lobby (allowLateJoin is true).
    const kickRes = await actionRoute(
      new Request(`https://test/api/rooms/${created.code}/action`, {
        method: "POST",
        headers: { Authorization: `Bearer ${host.token}`, "Content-Type": "application/json" },
        body: JSON.stringify({ type: "removePlayer", playerId: troll.playerId, block: true }),
      }),
      ctx(created.code),
    );
    expect(kickRes.status).toBe(200);

    // 1. Troll's next poll gets 403 { code: "removed" }, NOT 401.
    const pollRes = await roomRoute(
      new Request(`https://test/api/rooms/${created.code}`, {
        headers: { Authorization: `Bearer ${troll.token}` },
      }),
      ctx(created.code),
    );
    expect(pollRes.status).toBe(403);
    expect(await pollRes.json()).toEqual({ error: "You were removed from this room.", code: "removed" });

    // 2. Troll's next action gets 403 { code: "removed" }.
    const actRes = await actionRoute(
      new Request(`https://test/api/rooms/${created.code}/action`, {
        method: "POST",
        headers: { Authorization: `Bearer ${troll.token}`, "Content-Type": "application/json" },
        body: JSON.stringify({ type: "rename", name: "Nice" }),
      }),
      ctx(created.code),
    );
    expect(actRes.status).toBe(403);
    expect(await actRes.json()).toEqual({ error: "You were removed from this room.", code: "removed" });

    // 3. Troll clears localStorage (brand-new clientId & name) and tries to rejoin in lobby with cookie -> rejected 403 removed.
    const cookieRejoinRes = await joinRoute(
      new Request(`https://test/api/rooms/${created.code}/join`, {
        method: "POST",
        headers: { "Content-Type": "application/json", Cookie: cookiePair },
        body: JSON.stringify({ name: "Totally New", avatar: "🙂", color: "#58d68d", clientId: "brand-new-storage-id" }),
      }),
      ctx(created.code),
    );
    expect(cookieRejoinRes.status).toBe(403);
    expect(await cookieRejoinRes.json()).toEqual({ error: "You were removed from this room.", code: "removed" });

    // 4. Troll drops cookie and tries to rejoin in lobby with original storage clientId -> rejected 403 removed.
    const storageRejoinRes = await joinRoute(
      new Request(`https://test/api/rooms/${created.code}/join`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name: "Another Name", avatar: "🙂", color: "#58d68d", clientId: "troll-storage-id" }),
      }),
      ctx(created.code),
    );
    expect(storageRejoinRes.status).toBe(403);
    expect(await storageRejoinRes.json()).toEqual({ error: "You were removed from this room.", code: "removed" });

    // 5. A genuinely different guest CAN join the room normally.
    const friendRes = await joinRoute(
      new Request(`https://test/api/rooms/${created.code}/join`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name: "Friend", avatar: "🐼", color: "#58d68d", clientId: "friend-dev" }),
      }),
      ctx(created.code),
    );
    expect(friendRes.status).toBe(200);

    // 6. Start a game and verify Troll is still blocked mid-game via both cookie and storage clientId.
    const startRes = await actionRoute(
      new Request(`https://test/api/rooms/${created.code}/action`, {
        method: "POST",
        headers: { Authorization: `Bearer ${host.token}`, "Content-Type": "application/json" },
        body: JSON.stringify({ type: "startGame" }),
      }),
      ctx(created.code),
    );
    expect(startRes.status).toBe(200);

    const midGameCookieRejoinRes = await joinRoute(
      new Request(`https://test/api/rooms/${created.code}/join`, {
        method: "POST",
        headers: { "Content-Type": "application/json", Cookie: cookiePair },
        body: JSON.stringify({ name: "MidGameCookie", avatar: "🙂", color: "#58d68d", clientId: "another-storage-id" }),
      }),
      ctx(created.code),
    );
    expect(midGameCookieRejoinRes.status).toBe(403);
    expect(await midGameCookieRejoinRes.json()).toEqual({ error: "You were removed from this room.", code: "removed" });

    const midGameStorageRejoinRes = await joinRoute(
      new Request(`https://test/api/rooms/${created.code}/join`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name: "MidGameStorage", avatar: "🙂", color: "#58d68d", clientId: "troll-storage-id" }),
      }),
      ctx(created.code),
    );
    expect(midGameStorageRejoinRes.status).toBe(403);
    expect(await midGameStorageRejoinRes.json()).toEqual({ error: "You were removed from this room.", code: "removed" });

    // 7. A totally unknown token still gets 401 (not 403 removed).
    const staleRes = await roomRoute(
      new Request(`https://test/api/rooms/${created.code}`, {
        headers: { Authorization: "Bearer completely-unknown-token" },
      }),
      ctx(created.code),
    );
    expect(staleRes.status).toBe(401);
    expect((await staleRes.json()).code).toBeUndefined();

    // 8. Room state only has Host and Friend.
    const saved = await getStore().getRoom(created.code);
    expect(saved?.state.players.map((p) => p.name)).toEqual(["Host", "Friend"]);
  });

  it("allows a non-blocked removed seat to rejoin over HTTP and rejects new joins when the lobby is locked", async () => {
    const created = await createRoom({ ip: "p07-nonblock-lock", houseKey: null, noTv: true });
    const host = await joinRoom(created.code, { name: "Host", avatar: "🦊", color: "#ffb020", clientId: "host-dev" });

    const joinRes = await joinRoute(
      new Request(`https://test/api/rooms/${created.code}/join`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name: "DeadBattery", avatar: "🔋", color: "#58d68d", clientId: "dead-phone-id" }),
      }),
      ctx(created.code),
    );
    expect(joinRes.status).toBe(200);
    const cookiePair = (joinRes.headers.get("set-cookie") ?? "").split(";")[0];
    const guest = (await joinRes.json()) as { playerId: string; token: string };

    // Remove without block (cleaning up an offline seat).
    const removeRes = await actionRoute(
      new Request(`https://test/api/rooms/${created.code}/action`, {
        method: "POST",
        headers: { Authorization: `Bearer ${host.token}`, "Content-Type": "application/json" },
        body: JSON.stringify({ type: "removePlayer", playerId: guest.playerId }),
      }),
      ctx(created.code),
    );
    expect(removeRes.status).toBe(200);

    // Old token gets 401 (not 403 removed), and the same browser can rejoin cleanly.
    const pollRes = await roomRoute(
      new Request(`https://test/api/rooms/${created.code}`, {
        headers: { Authorization: `Bearer ${guest.token}` },
      }),
      ctx(created.code),
    );
    expect(pollRes.status).toBe(401);

    const rejoinRes = await joinRoute(
      new Request(`https://test/api/rooms/${created.code}/join`, {
        method: "POST",
        headers: { "Content-Type": "application/json", Cookie: cookiePair },
        body: JSON.stringify({ name: "DeadBattery", avatar: "🔋", color: "#58d68d", clientId: "dead-phone-id" }),
      }),
      ctx(created.code),
    );
    expect(rejoinRes.status).toBe(200);

    // Locking the room in the lobby rejects a brand-new client (incognito fallback) with 409.
    const lockRes = await actionRoute(
      new Request(`https://test/api/rooms/${created.code}/action`, {
        method: "POST",
        headers: { Authorization: `Bearer ${host.token}`, "Content-Type": "application/json" },
        body: JSON.stringify({ type: "lateJoin", allow: false }),
      }),
      ctx(created.code),
    );
    expect(lockRes.status).toBe(200);

    const lockedJoinRes = await joinRoute(
      new Request(`https://test/api/rooms/${created.code}/join`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name: "Incognito", avatar: "🕶️", color: "#ff5fa2", clientId: "brand-new-incognito" }),
      }),
      ctx(created.code),
    );
    expect(lockedJoinRes.status).toBe(409);
    expect((await lockedJoinRes.json()).error).toMatch(/locked/i);
  });

  it("scopes client hashes to the room code so the same device cannot be linked across rooms", async () => {
    const roomA = await createRoom({ ip: "p07-privacy", houseKey: null, noTv: true });
    const roomB = await createRoom({ ip: "p07-privacy", houseKey: null, noTv: true });
    await joinRoom(roomA.code, { name: "Alex", avatar: "🦊", color: "#ffb020", clientId: "shared-device-id" });
    await joinRoom(roomB.code, { name: "Alex", avatar: "🦊", color: "#ffb020", clientId: "shared-device-id" });

    const savedA = await getStore().getRoom(roomA.code);
    const savedB = await getStore().getRoom(roomB.code);
    const hashesA = savedA?.state.players[0]?.clientHashes ?? [];
    const hashesB = savedB?.state.players[0]?.clientHashes ?? [];
    expect(hashesA).toEqual([hashSecret(`client:${roomA.code}:shared-device-id`)]);
    expect(hashesB).toEqual([hashSecret(`client:${roomB.code}:shared-device-id`)]);
    expect(hashesA[0]).not.toBe(hashesB[0]);
  });
});
