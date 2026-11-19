import { describe, expect, it } from "vitest";
import { addPlayer, applyHubAction, CONNECTED_MS, HOST_GRACE_MS, maintainHub, NAME_MAX } from "@/lib/hub/engine";
import { trackChanges } from "@/lib/hub/changes";
import { thinkAlike, type State as ThinkState } from "@/games/thinkalike/module";
import { WRITE_GRACE_MS, type State as TruthState, type TwoTruthsView } from "@/games/twotruths/module";
import type { State as MafiaState, MafiaView } from "@/games/mafia/module";
import type { State as DoodleState, DoodleView } from "@/games/doodle/module";
import type { State as RoundState } from "@/games/rounds/module";
import type { State as ArcadeState, ArcadeView } from "@/games/arcade/module";
import type { SwayState } from "@/games/sway/types";
import type { SwayView } from "@/games/sway/view";
import type { GolfState, GolfView } from "@/games/sports/golf";
import { resolvePool, type PoolState } from "@/games/sports/pool";
import { rack, simulatePool, type Shot } from "@/games/sports/physics";
import type { GameId } from "@/lib/hub/types";
import { makeRoom, type TestRoom } from "./helpers";

function room(id: GameId, count = 4, settings = {}) {
  const r = makeRoom(count, (h) => { h.selectedGame = id; h.gameSettings[id] = settings; });
  r.act("p0", { type: "startGame" });
  return r;
}
function act(r: TestRoom, id: string, a: object, away: string[] = []) {
  r.game(id, { ...a, phaseId: r.state<{ phaseId: number }>().phaseId }, r.present(away));
}
function write(r: TestRoom, id: string) {
  act(r, id, { type: "write", statements: ["One", "Two", "Three"], lie: 2 });
}
const sketch = [{ color: "#20242f", width: 5, points: [[0.1, 0.1], [0.2, 0.8]] }];

describe("Argon room and upkeep regressions", () => {
  it("1.1 keeps two-digit suffixes within the name cap and stable on rename", () => {
    const r = makeRoom(0);
    for (let i = 0; i < 12; i++) addPlayer(r.hub, {
      id: `p${i}`, name: "AAAA AAAA AAAA B", avatar: "", color: "", tokenHash: `t${i}`,
    }, r.clock.now);
    const names = r.hub.players.map((p) => p.name);
    expect(new Set(names).size).toBe(12);
    for (const p of r.hub.players) {
      expect(p.name.length).toBeLessThanOrEqual(NAME_MAX);
      expect(p.name).not.toContain("  ");
      r.act(p.id, { type: "rename", name: p.name });
    }
    expect(r.hub.players.map((p) => p.name)).toEqual(names);
  });

  it("1.2 standalone removal completes the remaining vote and awards upkeep", () => {
    const r = room("sway", 3);
    act(r, "p0", { type: "vote", side: "A" });
    act(r, "p1", { type: "vote", side: "A" });
    applyHubAction(r.hub, { kind: "player", id: "p0" }, { type: "removePlayer", playerId: "p2" },
      { now: r.clock.now, presence: r.present() });
    expect(r.state<SwayState>().phase).toBe("split");
  });

  it("2.2 detects nested writes, array edits, deletion and same-value no-ops", () => {
    const raw = { nested: { a: 1 }, list: [1, 2], remove: 3 as number | undefined };
    const probe = trackChanges(raw);
    probe.state.nested.a = 1;
    expect(probe.changed()).toBe(false);
    probe.state.nested.a = 2;
    probe.state.list.splice(0, 1);
    delete probe.state.remove;
    expect(probe.changed()).toBe(true);
    expect(raw).toEqual({ nested: { a: 2 }, list: [2] });
  });

  it("2.2 does not inspect immutable game assets during an unchanged lobby poll", () => {
    const r = makeRoom();
    const untouched = { get hugeAsset() { throw new Error("asset inspected"); } };
    Object.assign(r.hub.gameSettings, { unused: untouched });
    const probe = trackChanges(r.hub);
    // Run the actual hub upkeep, including presence and host succession.
    maintainHub(probe.state, r.present(), r.clock.now);
    expect(probe.changed()).toBe(false);
  });
  it("3.1 an explicit host configuration supersedes automatic reclaim", () => {
    const r = makeRoom(3);
    r.tick(CONNECTED_MS + 1, ["p0"]); r.tick(HOST_GRACE_MS, ["p0"]);
    expect(r.hub.hostId).toBe("p1");
    r.act("p1", { type: "gameSettings", patch: { rounds: 3 } }, r.present(["p0"]));
    r.tick(1); expect(r.hub.hostId).toBe("p1"); expect(r.hub.awayHostId).toBeNull();
  });
});

function crowd(authorReveal: "end" | "never" = "end") {
  const r = room("sway", 3, { mode: "crowd", maxHeat: 1, rounds: 3, authorReveal, crowd: { pool: "custom" } });
  act(r, "p1", { type: "submit", id: "hot", card: { format: "position", text: "A hot card", heat: 3 } });
  act(r, "p0", { type: "beginReview" });
  act(r, "p0", { type: "review", id: "hot", status: "approved" });
  act(r, "p0", { type: "finishReview" });
  return r;
}
function result(r: TestRoom) {
  for (const id of ["p0", "p1", "p2"]) act(r, id, { type: "vote", side: "A" });
  act(r, "p0", { type: "advance" });
  act(r, "p0", { type: "advance" });
  for (const id of ["p0", "p1", "p2"]) act(r, id, { type: "vote", side: "A" });
}
describe("Argon Sway regressions", () => {
  it("4.1 plays approved hot submissions despite the builtin heat filter", () => {
    const r = crowd();
    expect(r.state<SwayState>().phase).toBe("opening_vote");
    expect(r.state<SwayState>().round!.card.heat).toBe(3);
  });
  it("4.2 avoids empty keep phases and waits through an all-offline vote", () => {
    const r = crowd(); result(r);
    act(r, "p0", { type: "advance" }, ["p0", "p2"]); // only author online
    expect(r.state<SwayState>().phase).toBe("recap");
    const voting = crowd(); result(voting);
    act(voting, "p0", { type: "advance" });
    act(voting, "p0", { type: "keepVote", keep: true });
    voting.tick(1, ["p0", "p2"]);
    expect(voting.state<SwayState>().round!.keep!.resolved).toBe(false);
    voting.tick(20_000, ["p0", "p2"]);
    expect(voting.state<SwayState>().round!.keep!.resolved).toBe(true);
  });
  it("4.3 gives a hidden author the same keep prompt and participation as others", () => {
    const r = crowd("never"); result(r); act(r, "p0", { type: "advance" });
    expect(r.state<SwayState>().round!.keep!.eligible).toHaveLength(3);
    for (const id of ["p0", "p1", "p2"]) {
      const v = r.view(id).game!.view as SwayView;
      expect(v.me!.canKeepVote).toBe(true);
      expect(v.meta.doneIds).toBeNull();
      expect(v.round!.card.author).toBeUndefined();
    }
    for (const id of ["p0", "p1", "p2"]) act(r, id, { type: "keepVote", keep: true });
    expect(r.state<SwayState>().round!.keep!.kept).toBe(true);
  });
});

describe("Argon Rounds regressions", () => {
  it("5.1 skips a unanimous fake's forced truth vote", () => {
    const r = room("bluff", 3);
    for (const id of ["p0", "p1", "p2"]) act(r, id, { type: "answer", text: "A type of cheese" });
    const s = r.state<RoundState>();
    expect(s.phase).toBe("reveal");
    expect(s.scores).toEqual({ p0: 0, p1: 0, p2: 0 });
  });
  it("5.2 locks true-definition writers and gives exactly one discovery bonus", () => {
    const r = room("bluff", 3), s = r.state<RoundState>();
    act(r, "p0", { type: "answer", text: s.item.answer });
    act(r, "p1", { type: "answer", text: "Cheese" });
    act(r, "p2", { type: "answer", text: "Bread" });
    expect(s.phase).toBe("vote");
    const truth = s.options.find((o) => o.truth)!;
    expect(s.choices.p0).toBe(truth.id);
    expect(() => act(r, "p0", { type: "vote", choice: s.options.find((o) => !o.truth)!.id })).toThrow(/locked/);
    act(r, "p1", { type: "vote", choice: truth.id });
    act(r, "p2", { type: "vote", choice: truth.id });
    expect(s.phase).toBe("reveal");
    expect(s.scores).toEqual({ p0: 2, p1: 2, p2: 2 });
  });
  it("5.3 canonicalizes zero spellings into one winning estimate and pays bets", () => {
    const r = room("closecall", 3), s = r.state<RoundState>(); s.item.answer = 0;
    for (const [i, text] of ["0", "0.0", "00"].entries()) act(r, `p${i}`, { type: "answer", text });
    expect(s.options.filter((o) => o.number === 0)).toHaveLength(1);
    for (const id of ["p0", "p1", "p2"]) act(r, id, { type: "bet", bets: [{ option: "n:0", stake: 2 }] });
    expect(s.winningOption).toBe("n:0");
    for (const score of Object.values(s.scores)) expect(score).toBeGreaterThan(2);
  });
});

describe("Argon Arcade regressions", () => {
  it("6.1 persists at most the 30 reveal solutions and still accepts words", () => {
    const r = room("wordrush", 2), s = r.state<ArcadeState>();
    expect(Object.keys(s.item.solutions).length).toBeLessThanOrEqual(30);
    r.tick(5000);
    const [word, path] = Object.entries(s.item.solutions)[0];
    act(r, "p0", { type: "word", path });
    expect(s.players.p0.words).toContain(word);
  });
  it("6.2 preserves the original pause instant and speed bonus when advanced paused", () => {
    const r = room("codebreak", 2, { seconds: 30 }), s = r.state<ArcadeState>();
    r.tick(5000); r.tick(15_000);
    act(r, "p0", { type: "guess", attempt: 0, digits: s.item.code });
    act(r, "p0", { type: "pause" }); const frozen = s.pausedAt;
    r.tick(5000); act(r, "p0", { type: "pause" });
    expect(s.pausedAt).toBe(frozen);
    act(r, "p0", { type: "addTime", seconds: 30 });
    act(r, "p0", { type: "advance" });
    expect(s.scores.p0).toBe(205); // 190 + 45/60 of the speed cap, even while paused
  });
  it("6.2 divides an extended-round speed bonus by the extended duration", () => {
    const r = room("oneletter", 2, { seconds: 30 }), s = r.state<ArcadeState>();
    r.tick(5000); act(r, "p0", { type: "addTime", seconds: 30 }); r.tick(15_000);
    s.players.p0.chain = [...s.item.ladder]; s.players.p0.solved = true;
    act(r, "p0", { type: "finish" });
    const v = r.view("p0").game!.view as ArcadeView;
    expect(v.me!.done).toBe(true);
    act(r, "p0", { type: "advance" });
    expect(s.scores.p0).toBe(100 + (20 - (s.item.ladder.length - 1)) * 5 + 15);
  });
  it("6.3 judges delayed Watch writes by request arrival", () => {
    const r = room("patternpanic", 2), s = r.state<ArcadeState>(); r.tick(5000);
    const arrived = r.clock.now; r.clock.now += 500;
    applyHubAction(r.hub, { kind: "player", id: "p0" }, { type: "game", action: { type: "watch", level: 1, phaseId: s.phaseId } },
      { now: r.clock.now, receivedAt: arrived, presence: r.present() });
    expect(s.players.p0.watchAt).toBe(arrived);
    r.clock.now = arrived + 1450;
    act(r, "p0", { type: "pattern", level: 1, values: [s.item.sequence[0]] });
    expect(s.players.p0.best).toBe(1);
  });
  it("6.4 validates only the viewing player's layout and returns authoritative word checks", () => {
    const r = room("tiletangle", 2), s = r.state<ArcadeState>(); r.tick(5000);
    s.item.letters = [..."CAT"];
    s.players.p0.layout = [0, 1, 2]; s.players.p1.layout = [0, 0, 0];
    const v = r.view("p0").game!.view as ArcadeView;
    expect(v.me!.tileCheck!.connected).toBe(true);
    expect(v.me!.tileCheck!.invalid).toEqual([]);
    expect(v.me!.tileCheck!.words).toContain("cat");
    expect((r.view("display").game!.view as ArcadeView).me).toBeNull();
  });
});

describe("Argon Doodle and Mafia regressions", () => {
  it("7.1 preserves every chain's parity after removing an unsubmitted drawer", () => {
    const r = room("doodle", 4), s = r.state<DoodleState>();
    const removed = s.players.find((id) => id !== "p0")!;
    r.act("p0", { type: "removePlayer", playerId: removed });
    for (const id of [...s.players].filter((id) => id !== removed)) act(r, id, { type: "draw", strokes: sketch });
    expect(s.phase).toBe("guess");
    expect(s.chains.every((c) => c.entries.length === 2)).toBe(true);
    const missedChain = s.chains.find((c) => c.entries[1].kind === "pass")!;
    expect(missedChain.entries[1]).toMatchObject({ author: null, text: "Player left" });
    const i = s.chains.indexOf(missedChain), next = s.players[(i + s.step) % s.players.length];
    const v = r.view(next).game!.view as DoodleView;
    expect(v.me!.prompt!.kind).toBe("pass");
    expect(v.total).toBe(3);
  });
  it("7.2 rejects invalid replay indices and safely replays single-entry chains", () => {
    const r = room("doodle", 3), s = r.state<DoodleState>();
    r.act("p0", { type: "endGame" }); s.phase = "replay";
    expect(s.chains.every((c) => c.entries.length === 1)).toBe(true);
    for (const chain of [-1, 99, 0.5]) expect(() => act(r, "p0", { type: "replay", chain, entry: 0 })).toThrow(/valid/);
    for (let i = 0; i < s.chains.length; i++) {
      expect(() => r.view("display")).not.toThrow(); act(r, "p0", { type: "advance" });
    }
    expect(s.phase).toBe("recap");
  });
  it("8.1 honors readiness even if an already-ready phone disconnects", () => {
    const r = room("mafia", 5), s = r.state<MafiaState>();
    act(r, "p1", { type: "ready" });
    for (const id of ["p0", "p2", "p3", "p4"]) act(r, id, { type: "ready" }, ["p1"]);
    expect(s.phase).toBe("night");
  });
  it("8.1 keeps unacknowledged roles waiting with an explicit host cue", () => {
    const r = room("mafia", 5);
    for (const id of ["p0", "p2", "p3", "p4"]) act(r, id, { type: "ready" }, ["p1"]);
    expect(r.state<MafiaState>().phase).toBe("roles");
    expect((r.view("display").game!.view as MafiaView).meta.hostCue).toMatch(/start the night/);
  });
  it.each(["dawn", "verdict"] as const)("8.2 removal during %s retains the elimination history and host-controlled transition", (phase) => {
    const r = room("mafia", 5), s = r.state<MafiaState>();
    s.roles = { p0: "villager", p1: "mafia", p2: "doctor", p3: "detective", p4: "villager" };
    s.phase = phase; s.day = 1; s.alive = ["p0", "p1", "p2", "p3"];
    s.eliminated = "p4"; s.history = [{ day: 1, when: phase === "dawn" ? "night" : "day", eliminated: "p4" }];
    r.act("p0", { type: "removePlayer", playerId: "p4" });
    expect(s.phase).toBe(phase); expect(s.history[0].eliminated).toBe("p4");
    expect(() => r.view("display")).not.toThrow();
    expect(r.view("display").game!.view.meta.hostCue).toBeTruthy();
    act(r, "p0", { type: "advance" }); expect(s.phase).toBe(phase === "dawn" ? "discuss" : "night");
  });
});

describe("Argon Think Alike and Two Truths regressions", () => {
  it("9.1 split preserves unrelated host merges and produces unique group keys", () => {
    const r = room("thinkalike", 6), s = r.state<ThinkState>();
    for (const [i, text] of ["dog", "dogs", "puppy", "cat", "cats", "kitten"].entries()) act(r, `p${i}`, { type: "answer", text });
    act(r, "p0", { type: "merge", from: "puppy", to: "dog" });
    act(r, "p0", { type: "merge", from: "kitten", to: "cat" });
    act(r, "p0", { type: "split", key: "dog" });
    expect(new Set(s.groups.map((g) => g.key)).size).toBe(s.groups.length);
    expect(s.groups.find((g) => g.key === "cat")!.members.sort()).toEqual(["p3", "p4", "p5"]);
  });
  it("9.1 reveals automatically when removal leaves only one answer group", () => {
    const r = room("thinkalike", 3), s = r.state<ThinkState>();
    for (const [i, text] of ["dog", "dog", "cat"].entries()) act(r, `p${i}`, { type: "answer", text });
    expect(s.phase).toBe("group");
    r.act("p0", { type: "removePlayer", playerId: "p2" });
    expect(s.phase).toBe("reveal");
    expect(s.scores.p0).toBe(1);
  });
  it("9.2 intentionally awards no zero-point winners and excludes the sheep", () => {
    const r = room("thinkalike", 3), s = r.state<ThinkState>();
    s.scores = { p0: 8, p1: 0, p2: 0 }; s.sheep = "p0";
    expect(thinkAlike.winners(s)).toEqual([]);
    s.scores.p1 = 2;
    expect(thinkAlike.winners(s)).toEqual(["p1"]);
  });
  it("10.1 extends an empty writing timer without invalidating host controls", () => {
    const r = room("twotruths", 3), s = r.state<TruthState>(), id = s.phaseId;
    r.tick(180_000 + WRITE_GRACE_MS); expect(s.phaseId).toBe(id);
    expect(s.timer.endsAt).toBe(r.clock.now + 60_000);
    act(r, "p0", { type: "pause" }); expect(s.timer.pausedMs).toBe(60_000);
    act(r, "p0", { type: "resume" }); write(r, "p1");
    r.tick(60_000 + WRITE_GRACE_MS, ["p2"]); expect(s.phase).toBe("guess");
    r.tick(20_000); expect(s.phase).toBe("reveal");
    expect((r.view("display").game!.view as TwoTruthsView).meta.hostCue).toMatch(/final scores/);
  });
  it("10.2 removes earlier turns without changing the current author", () => {
    const r = room("twotruths", 4), s = r.state<TruthState>();
    for (const id of ["p0", "p1", "p2", "p3"]) write(r, id);
    s.order = ["p1", "p2", "p3", "p0"]; s.turn = 1;
    r.act("p0", { type: "removePlayer", playerId: "p1" });
    expect(s.order[s.turn]).toBe("p2"); expect(s.order).not.toContain("p1");
    expect(s.entries.p1).toBeUndefined();
  });
  it("10.2 replacing the current author changes stageKey even at the same turn index", () => {
    const r = room("twotruths", 3), s = r.state<TruthState>();
    for (const id of ["p0", "p1", "p2"]) write(r, id);
    s.order = ["p1", "p2", "p0"]; s.turn = 0;
    const before = r.view("p0").game!.view.meta.stageKey;
    r.act("p0", { type: "removePlayer", playerId: "p1" });
    expect(s.order[s.turn]).toBe("p2"); expect(s.votes).toEqual({});
    expect(r.view("p0").game!.view.meta.stageKey).not.toBe(before);
  });
  it("1.2 reveals when removing the last eligible voter", () => {
    const r = room("twotruths", 3), s = r.state<TruthState>(); write(r, "p0");
    act(r, "p0", { type: "advance" });
    r.act("p0", { type: "removePlayer", playerId: "p1" });
    expect(s.phase).toBe("guess");
    r.act("p0", { type: "removePlayer", playerId: "p2" }); expect(s.phase).toBe("reveal");
  });
});

describe("Argon sports regressions", () => {
  it("11.1 gives the cue to a connected opponent teammate", () => {
    const r = room("pool", 4), s = r.state<PoolState>(); r.tick(5000);
    act(r, "p0", { type: "advance" }, ["p1"]);
    expect(s.team).toBe(1); expect(s.shooter).toBe("p3");
  });
  it("11.2 spots the eight on the break and never awards a break loss", () => {
    const r = room("pool", 2), s = r.state<PoolState>(); r.tick(5000);
    s.balls = [{ id: 0, x: 500, y: 100, sunk: false }, { id: 8, x: 500, y: 50, sunk: false }];
    act(r, "p0", { type: "shoot", angle: -Math.PI / 2, power: 25 });
    expect(s.shot!.pocketed).toContain(8);
    expect(s.pending!.winner).toBeNull(); expect(s.balls.find((b) => b.id === 8)!.sunk).toBe(false);
    r.tick(14_000); expect(s.phase).toBe("turn"); expect(s.wins).toEqual([0, 0]);
    const scratch: Shot = { ...s.shot!, pocketed: [0, 8], first: 1 };
    s.breaking = true; expect(resolvePool(s, scratch)).toMatchObject({ winner: null, foul: "Cue ball scratched" });
  });
  it("11.3 current fixed-step physics detects fast balls entering a pocket", () => {
    const balls = rack().map((b) => ({ ...b, sunk: b.id !== 0 }));
    Object.assign(balls[0], { x: 500, y: 100 });
    const shot = simulatePool(balls, -Math.PI / 2, 100);
    expect(shot.pocketed).toContain(0);
  });
  it("11.4 leaves a capped ball on the fairway and waits for its replay", () => {
    const r = room("minigolf", 1), s = r.state<GolfState>(); r.tick(5000);
    s.players.p0.strokes = 11;
    act(r, "p0", { type: "shoot", angle: 0, power: 1, stroke: 11 });
    expect(s.players.p0.done).toBe(true); expect(s.players.p0.holed).toBe(false);
    expect((r.view("p0").game!.view as GolfView).me!.holed).toBe(false);
    r.tick(s.players.p0.until - r.clock.now - 1); expect(s.phase).toBe("play");
    r.tick(1); expect(s.phase).toBe("reveal");
    expect(s.players.p0.history).toEqual([12]);
  });
});
