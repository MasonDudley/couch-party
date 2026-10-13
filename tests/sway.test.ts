import { describe, expect, it } from "vitest";
import { computeResult, keepPasses } from "@/games/sway/engine";
import type { SwayState } from "@/games/sway/types";
import { makeRoom, type TestRoom } from "./helpers";

const sway = (r: TestRoom) => r.state<SwayState>();
function voteAll(r: TestRoom, sides: Record<string, "A" | "B">) {
  const phaseId = sway(r).phaseId;
  for (const [id, side] of Object.entries(sides)) r.game(id, { type: "vote", phaseId, side });
}
const advance = (r: TestRoom) => r.game("p0", { type: "advance", phaseId: sway(r).phaseId });

describe("sway scoring", () => {
  it("awards persuasion to holders of the gaining side and openness to movers", () => {
    const res = computeResult({ a: "A", b: "A", c: "B", d: "B" }, { a: "A", b: "A", c: "A", d: "B" });
    expect([res.movedToA, res.movedToB]).toEqual([1, 0]);
    expect(res.awards).toEqual({ a: { persuasion: 1, openness: 0 }, b: { persuasion: 1, openness: 0 }, c: { persuasion: 0, openness: 1 } });
  });

  it("credits both sides in a split exchange and treats missing final votes as staying", () => {
    const res = computeResult({ a: "A", b: "A", c: "B", d: "B" }, { a: "B", b: "A", c: "A", d: "B" });
    expect([res.movedToA, res.movedToB]).toEqual([1, 1]);
    expect(computeResult({ a: "A", b: "B" }, { a: "A" }).awards).toEqual({});
  });

  it("applies keep thresholds", () => {
    expect(keepPasses({ yes: 3, no: 2 }, "sixty")).toBe(true);
    expect(keepPasses({ yes: 1, no: 1 }, "majority")).toBe(false);
    expect(keepPasses({ yes: 4, no: 1 }, "unanimous")).toBe(false);
  });
});

describe("sway flow", () => {
  it("runs a full classic round and scores it", () => {
    const r = makeRoom(4, (h) => (h.gameSettings.sway = { decks: ["christianity"], maxHeat: 2, rounds: 3 }));
    r.act("p0", { type: "startGame" });
    expect(sway(r).phase).toBe("opening_vote");
    expect(sway(r).round!.card.deck).toBe("christianity");
    voteAll(r, { p0: "A", p1: "A", p2: "B", p3: "B" });
    expect(sway(r).phase).toBe("split");
    advance(r);
    advance(r);
    expect(sway(r).phase).toBe("final_vote");
    voteAll(r, { p0: "A", p1: "A", p2: "A", p3: "B" });
    expect(sway(r).phase).toBe("result");
    expect(["p0", "p1", "p2", "p3"].map((id) => sway(r).stats[id].score)).toEqual([1, 1, 1, 0]);
    advance(r);
    expect(sway(r).round!.number).toBe(2);
  });

  it("ignores stale double-taps and non-host advances", () => {
    const r = makeRoom(3);
    r.act("p0", { type: "startGame" });
    voteAll(r, { p0: "A", p1: "B", p2: "B" });
    const stale = sway(r).phaseId;
    r.game("p0", { type: "advance", phaseId: stale });
    r.game("p0", { type: "advance", phaseId: stale });
    expect(sway(r).phase).toBe("discussion");
    expect(() => r.game("p1", { type: "advance", phaseId: sway(r).phaseId })).toThrow(/host/i);
  });

  it("advances on timer expiry but not while paused", () => {
    const r = makeRoom(3);
    r.act("p0", { type: "startGame" });
    r.game("p1", { type: "vote", phaseId: sway(r).phaseId, side: "A" });
    r.game("p0", { type: "pause" });
    r.tick(60_000);
    expect(sway(r).phase).toBe("opening_vote");
    r.game("p0", { type: "resume" });
    r.tick(16_000);
    expect(sway(r).phase).toBe("split");
  });

  it("replaces a card at the skip threshold without penalty", () => {
    const r = makeRoom(5, (h) => (h.gameSettings.sway = { decks: ["politics"] }));
    r.act("p0", { type: "startGame" });
    const first = sway(r).round!.card.id;
    r.game("p3", { type: "requestSkip" });
    expect(sway(r).round!.card.id).toBe(first);
    r.game("p4", { type: "requestSkip" });
    expect(sway(r).round!.card.id).not.toBe(first);
    expect(sway(r).round!.number).toBe(1);
  });

  it("respects heat filtering", () => {
    const r = makeRoom(3, (h) => (h.gameSettings.sway = { decks: ["politics"], maxHeat: 1, rounds: 0 }));
    r.act("p0", { type: "startGame" });
    expect([sway(r).round!.card, ...sway(r).queue].every((c) => c.heat === 1)).toBe(true);
  });

  it("makes mid-round joiners wait for the next card", () => {
    const r = makeRoom(3);
    r.act("p0", { type: "startGame" });
    r.hub.players.push({ id: "late", name: "Late", avatar: "", color: "#000000", tokenHash: "l", joinedAt: r.clock.now, trophies: 0 });
    expect(() => r.game("late", { type: "vote", phaseId: sway(r).phaseId, side: "A" })).toThrow();
  });

  it("collects, reviews, plays anonymously, and keeps crowd cards", () => {
    const r = makeRoom(3, (h) => (h.gameSettings.sway = { mode: "crowd", rounds: 0, crowd: { cardsPerPlayer: 1, format: "versus", pool: "custom" } }));
    r.act("p0", { type: "startGame" });
    expect(sway(r).phase).toBe("submit");
    for (const id of ["p0", "p1", "p2"]) r.game(id, { type: "submit", id: `s-${id}`, card: { format: "position", sideA: `Hero ${id}`, sideB: "Villain" } });
    expect(sway(r).submissions.every((s) => s.card.format === "versus")).toBe(true);
    r.game("p0", { type: "beginReview", phaseId: sway(r).phaseId });
    r.game("p0", { type: "review", id: "s-p0", status: "approved" });
    r.game("p0", { type: "review", id: "s-p1", status: "approved" });
    r.game("p0", { type: "review", id: "s-p2", status: "rejected" });
    r.game("p0", { type: "finishReview", phaseId: sway(r).phaseId });
    expect(sway(r).totalRounds).toBe(2);
    expect(JSON.stringify(r.view("display"))).not.toMatch(/authorId|"author":/);

    const author = sway(r).round!.card.authorId!;
    voteAll(r, { p0: "A", p1: "B", p2: "A" });
    advance(r);
    advance(r);
    voteAll(r, { p0: "A", p1: "A", p2: "A" });
    advance(r);
    expect(sway(r).phase).toBe("keep");
    expect(() => r.game(author, { type: "keepVote", keep: true })).toThrow(/own card/);
    for (const id of sway(r).round!.keep!.eligible) r.game(id, { type: "keepVote", keep: true });
    expect(sway(r).round!.keep!.kept).toBe(true);
    advance(r);
    expect(r.hub.pendingHouseSaves).toHaveLength(1);
  });
});

describe("sway upkeep", () => {
  it("drops a removed player's points so they can't take the trophy", () => {
    const r = makeRoom(4, (h) => (h.gameSettings.sway = { decks: ["christianity"], maxHeat: 2, rounds: 3 }));
    r.act("p0", { type: "startGame" });
    sway(r).stats.p1 = { score: 3, persuasion: 3, openness: 0 };
    sway(r).stats.p3 = { score: 9, persuasion: 9, openness: 0 };
    r.act("p0", { type: "removePlayer", playerId: "p3" });
    r.act("p0", { type: "endGame" });
    expect(sway(r).stats.p3).toBeUndefined();
    expect(r.hub.players.find((p) => p.id === "p1")!.trophies).toBe(1);
  });
  it("keeps only the cards a set-length game can reach", () => {
    const r = makeRoom(4, (h) => (h.gameSettings.sway = { decks: ["christianity"], maxHeat: 2, rounds: 3 }));
    r.act("p0", { type: "startGame" });
    expect(sway(r).queue.length).toBeLessThanOrEqual(3 + 20 - 1);
  });
  it("holds a paused vote even when everyone has voted", () => {
    const r = makeRoom(4, (h) => (h.gameSettings.sway = { decks: ["christianity"], maxHeat: 2, rounds: 3 }));
    r.act("p0", { type: "startGame" });
    r.game("p0", { type: "pause" });
    voteAll(r, { p0: "A", p1: "A", p2: "B", p3: "B" });
    expect(sway(r).phase).toBe("opening_vote");
    r.game("p0", { type: "resume" });
    expect(sway(r).phase).toBe("split");
  });
});
