import { describe, expect, it } from "vitest";
import { createHubState } from "@/lib/hub/engine";
import { buildHubView } from "@/lib/hub/view";
import { addPlayer, CONNECTED_MS, HOST_GRACE_MS, HOST_GRACE_PLAYING_MS } from "@/lib/hub/engine";
import { makeRoom } from "./helpers";
import type { SwayState } from "@/games/sway/types";

describe("hub", () => {
  it("makes the first player host and dedupes names", () => {
    const r = makeRoom(2);
    expect(r.hub.hostId).toBe("p0");
    addPlayer(
      r.hub,
      { id: "x", name: "P0", avatar: "", color: "", tokenHash: "x" },
      r.clock.now,
    );
    expect(r.hub.players.at(-1)!.name).toBe("P0 2");
  });

  it("only lets the host pick, configure, and start games", () => {
    const r = makeRoom(3);
    expect(() => r.act("p1", { type: "startGame" })).toThrow(/host/i);
    expect(() => r.act("p1", { type: "selectGame", game: "sway" })).toThrow(
      /host/i,
    );
    r.act("p0", {
      type: "gameSettings",
      patch: { rounds: 3, decks: ["politics"] },
    });
    expect((r.view("p0").settings as { rounds: number }).rounds).toBe(3);
    r.act("p0", { type: "startGame" });
    expect(r.hub.game?.id).toBe("sway");
    expect(() => r.act("p0", { type: "selectGame", game: "sway" })).toThrow(
      /finish/i,
    );
  });

  it("refuses unknown game identifiers", () => {
    const r = makeRoom(3);
    expect(() =>
      r.act("p0", { type: "selectGame", game: "not-a-game" }),
    ).toThrow(/available/i);
  });

  it("passes host after the grace period and keeps the old seat", () => {
    const r = makeRoom(4);
    r.tick(CONNECTED_MS + 1, ["p0"]);
    expect(r.hub.hostId).toBe("p0");
    r.tick(HOST_GRACE_MS, ["p0"]);
    expect(r.hub.hostId).toBe("p1");
    expect(r.hub.players.find((p) => p.id === "p0")).toBeTruthy();
  });

  it("waits longer while a game runs on its own clock, then hands host back on return", () => {
    const r = makeRoom(4);
    r.act("p0", { type: "startGame" });
    r.tick(CONNECTED_MS + 1, ["p0"]);
    r.tick(HOST_GRACE_MS, ["p0"]);
    expect(r.hub.hostId).toBe("p0");
    r.tick(HOST_GRACE_PLAYING_MS, ["p0"]);
    expect(r.hub.hostId).toBe("p1");
    r.tick(1000);
    expect(r.hub.hostId).toBe("p0");
    expect(r.hub.awayHostId).toBeNull();
  });

  it("does not hand host back after an explicit pass", () => {
    const r = makeRoom(3);
    r.tick(CONNECTED_MS + 1, ["p0"]);
    r.tick(HOST_GRACE_MS, ["p0"]);
    expect(r.hub.hostId).toBe("p1");
    r.act("p1", { type: "passHost", playerId: "p2" });
    r.tick(1000);
    expect(r.hub.hostId).toBe("p2");
  });

  it("can end a game without awarding trophies", () => {
    const r = makeRoom(3, (h) => {
      h.selectedGame = "trivia";
    });
    r.act("p0", { type: "startGame" });
    r.hub.game!.state = { ...(r.hub.game!.state as object), scores: { p0: 100, p1: 0, p2: 0 } };
    r.act("p0", { type: "endGame", award: false });
    expect(r.hub.game!.awarded).toBe(true);
    expect(r.hub.players.every((p) => p.trophies === 0)).toBe(true);
    r.act("p0", { type: "startGame" });
    r.hub.game!.state = { ...(r.hub.game!.state as object), scores: { p0: 100, p1: 0, p2: 0 } };
    r.act("p0", { type: "endGame" });
    expect(r.hub.players[0].trophies).toBe(1);
  });

  it("keeps names unique on rename", () => {
    const r = makeRoom(2);
    r.act("p1", { type: "rename", name: "p0", avatar: "🦊", color: "#ff5fa2" });
    expect(r.hub.players[1]).toMatchObject({ name: "p0 2", avatar: "🦊", color: "#ff5fa2" });
    r.act("p1", { type: "rename", name: "P1" });
    expect(r.hub.players[1].name).toBe("P1");
  });

  it("lets the host remove others (never themselves) without blocking a vote", () => {
    const r = makeRoom(4);
    r.act("p0", { type: "startGame" });
    const phaseId = r.state<SwayState>().phaseId;
    for (const id of ["p0", "p1", "p3"])
      r.game(id, { type: "vote", phaseId, side: "A" });
    expect(() => r.act("p1", { type: "removePlayer", playerId: "p2" })).toThrow(
      /host/i,
    );
    expect(() =>
      r.act("p0", { type: "removePlayer", playerId: "p0" }),
    ).toThrow();
    r.act("p0", { type: "removePlayer", playerId: "p2" });
    expect(r.hub.players.map((p) => p.id)).toEqual(["p0", "p1", "p3"]);
    expect(r.state<SwayState>().phase).toBe("split");
  });

  it("controls TV sound from the host only, clamped", () => {
    const r = makeRoom(3);
    r.act("p0", { type: "sound", patch: { music: 2, muted: true } });
    expect(r.hub.sound).toEqual({ music: 1, sfx: 0.7, muted: true });
    expect(() => r.act("p1", { type: "sound", patch: { music: 0 } })).toThrow(
      /host/i,
    );
    expect(r.view("display").sound.muted).toBe(true);
  });

  it("locks the room mid-game when the host says so", () => {
    const r = makeRoom(3);
    r.act("p0", { type: "startGame" });
    addPlayer(
      r.hub,
      { id: "late", name: "Late", avatar: "", color: "", tokenHash: "l" },
      r.clock.now,
    );
    r.act("p0", { type: "lateJoin", allow: false });
    expect(() =>
      addPlayer(
        r.hub,
        { id: "y", name: "Y", avatar: "", color: "", tokenHash: "y" },
        r.clock.now,
      ),
    ).toThrow(/locked/i);
  });

  it("awards trophies once when a game finishes, then can go back to the lobby", () => {
    const r = makeRoom(3, (h) => (h.gameSettings.sway = { rounds: 3 }));
    r.act("p0", { type: "startGame" });
    let s = r.state<SwayState>();
    r.game("p0", { type: "vote", phaseId: s.phaseId, side: "A" });
    r.game("p1", { type: "vote", phaseId: s.phaseId, side: "B" });
    r.game("p2", { type: "vote", phaseId: s.phaseId, side: "B" });
    s = r.state<SwayState>();
    r.game("p0", { type: "advance", phaseId: s.phaseId });
    r.game("p0", { type: "advance", phaseId: r.state<SwayState>().phaseId });
    s = r.state<SwayState>();
    r.game("p0", { type: "vote", phaseId: s.phaseId, side: "A" });
    r.game("p1", { type: "vote", phaseId: s.phaseId, side: "A" }); // p1 switches → p0 persuades
    r.game("p2", { type: "vote", phaseId: s.phaseId, side: "B" });
    r.act("p0", { type: "endGame" });
    expect(r.view("display").game?.finished).toBe(true);
    const trophies = Object.fromEntries(
      r.hub.players.map((p) => [p.id, p.trophies]),
    );
    expect(trophies).toEqual({ p0: 1, p1: 1, p2: 0 }); // tied at 1 point each
    r.tick(5000);
    expect(r.hub.players[0].trophies).toBe(1); // not awarded twice
    r.act("p0", { type: "backToLobby" });
    expect(r.hub.game).toBeNull();
  });

  it("never exposes private game data in another viewer's snapshot", () => {
    const r = makeRoom(4);
    r.act("p0", { type: "startGame" });
    r.game("p1", {
      type: "vote",
      phaseId: r.state<SwayState>().phaseId,
      side: "B",
    });
    const tv = JSON.stringify(r.view("display"));
    const other = JSON.stringify(r.view("p2"));
    for (const v of [tv, other])
      expect(v).not.toMatch(
        /openingVotes|tokenHash|authorId|"openingVote":"B"/,
      );
    expect(JSON.stringify(r.view("p1"))).toContain('"openingVote":"B"');
  });
});

describe("Phones-only rooms", () => {
  it("are flagged in every view and survive a fresh room", () => {
    const hub = createHubState({ code: "NOTV", displayTokenHash: "d", houseKeyHash: null, houseCount: 0, now: 0, noTv: true });
    expect(buildHubView(hub, { kind: "display" }, {}, 0, 1).noTv).toBe(true);
    const fresh = createHubState({ code: "NEXT", displayTokenHash: "d", houseKeyHash: null, houseCount: 0, now: 0, carryOver: hub });
    expect(fresh.noTv).toBe(true);
    const tv = createHubState({ code: "TVTV", displayTokenHash: "d", houseKeyHash: null, houseCount: 0, now: 0 });
    expect(buildHubView(tv, { kind: "display" }, {}, 0, 1).noTv).toBe(false);
  });
});

describe("game instances", () => {
  it("rejects a game action tagged with an earlier game", () => {
    const r = makeRoom(4, (h) => {
      h.selectedGame = "thinkalike";
      h.gameSettings.thinkalike = { rounds: 5, target: 0 };
    });
    r.act("p0", { type: "startGame" });
    r.act("p0", { type: "endGame" });
    r.act("p0", { type: "startGame" });
    const answer = { type: "answer", text: "late" };
    expect(() => r.act("p1", { type: "game", gameNumber: 1, action: answer })).toThrow(/ended/);
    r.act("p1", { type: "game", gameNumber: 2, action: answer });
    r.act("p2", { type: "game", action: answer }); // untagged (older phones) still works
    expect(Object.keys(r.state<{ answers: object }>().answers)).toEqual(["p1", "p2"]);
  });
});
