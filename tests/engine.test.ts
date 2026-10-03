import { describe, expect, it } from "vitest";
import {
  addPlayer,
  applyAction,
  computeResult,
  createRoomState,
  CONNECTED_MS,
  HOST_GRACE_MS,
  keepPasses,
  maintain,
} from "@/lib/game/engine";
import { buildView } from "@/lib/game/view";
import type { Action, Presence, RoomState } from "@/lib/game/types";

let clock = 1_000_000;

function room(players = 4, setup?: (s: RoomState) => void) {
  clock = 1_000_000;
  const s = createRoomState({ code: "TEST", displayTokenHash: "d", houseKeyHash: "h", houseCount: 0, now: clock });
  for (let i = 0; i < players; i++) {
    addPlayer(s, { id: `p${i}`, name: `P${i}`, avatar: "🙂", color: "#ffffff", tokenHash: `t${i}` }, clock + i);
  }
  setup?.(s);
  return s;
}

function present(s: RoomState, except: string[] = []): Presence {
  return Object.fromEntries(s.players.filter((p) => !except.includes(p.id)).map((p) => [p.id, clock]));
}

function act(s: RoomState, who: string, action: Action, presence = present(s), houseCards = []) {
  applyAction(s, { kind: "player", id: who }, action, { now: clock, presence, houseCards });
}

function voteAll(s: RoomState, sides: Record<string, "A" | "B">) {
  for (const [id, side] of Object.entries(sides)) act(s, id, { type: "vote", phaseId: s.phaseId, side });
}

describe("scoring", () => {
  it("awards persuasion to holders of the gaining side and openness to movers", () => {
    const r = computeResult({ a: "A", b: "A", c: "B", d: "B" }, { a: "A", b: "A", c: "A", d: "B" });
    expect(r.movedToA).toBe(1);
    expect(r.movedToB).toBe(0);
    expect(r.awards).toEqual({ a: { persuasion: 1, openness: 0 }, b: { persuasion: 1, openness: 0 }, c: { persuasion: 0, openness: 1 } });
  });

  it("credits both sides in a split exchange", () => {
    const r = computeResult({ a: "A", b: "A", c: "B", d: "B" }, { a: "B", b: "A", c: "A", d: "B" });
    expect([r.movedToA, r.movedToB]).toEqual([1, 1]);
    expect(r.awards.b).toEqual({ persuasion: 1, openness: 0 });
    expect(r.awards.d).toEqual({ persuasion: 1, openness: 0 });
  });

  it("awards nothing when nobody moves, and treats a missing final vote as staying", () => {
    const r = computeResult({ a: "A", b: "B" }, { a: "A" });
    expect(r.awards).toEqual({});
    expect([r.finalA, r.finalB]).toEqual([1, 1]);
  });

  it("applies keep thresholds", () => {
    expect(keepPasses({ yes: 3, no: 2 }, "sixty")).toBe(true);
    expect(keepPasses({ yes: 1, no: 1 }, "majority")).toBe(false);
    expect(keepPasses({ yes: 4, no: 1 }, "unanimous")).toBe(false);
    expect(keepPasses({ yes: 0, no: 0 }, "sixty")).toBe(false);
  });
});

describe("room flow", () => {
  it("makes the first player host and runs a full classic round", () => {
    const s = room(4);
    expect(s.hostId).toBe("p0");
    act(s, "p0", { type: "settings", patch: { decks: ["christianity"], maxHeat: 2, rounds: 3 } });
    act(s, "p0", { type: "start" });
    expect(s.phase).toBe("opening_vote");
    expect(s.round!.card.heat).toBeLessThanOrEqual(2);
    expect(s.round!.card.deck).toBe("christianity");

    voteAll(s, { p0: "A", p1: "A", p2: "B", p3: "B" });
    expect(s.phase).toBe("split"); // closes automatically once everyone voted
    act(s, "p0", { type: "advance", phaseId: s.phaseId });
    expect(s.phase).toBe("discussion");
    act(s, "p0", { type: "advance", phaseId: s.phaseId });
    expect(s.phase).toBe("final_vote");
    voteAll(s, { p0: "A", p1: "A", p2: "A", p3: "B" });
    expect(s.phase).toBe("result");
    expect(s.players.map((p) => p.score)).toEqual([1, 1, 1, 0]);

    act(s, "p0", { type: "advance", phaseId: s.phaseId });
    expect(s.phase).toBe("opening_vote");
    expect(s.round!.number).toBe(2);
  });

  it("ignores stale host taps (idempotent advance)", () => {
    const s = room(3);
    act(s, "p0", { type: "start" });
    voteAll(s, { p0: "A", p1: "B", p2: "B" });
    const stale = s.phaseId;
    act(s, "p0", { type: "advance", phaseId: stale });
    act(s, "p0", { type: "advance", phaseId: stale });
    expect(s.phase).toBe("discussion");
  });

  it("rejects host actions from non-hosts", () => {
    const s = room(3);
    expect(() => act(s, "p1", { type: "start" })).toThrow(/host/i);
  });

  it("lets a player change their vote but only counts one", () => {
    const s = room(3);
    act(s, "p0", { type: "start" });
    act(s, "p1", { type: "vote", phaseId: s.phaseId, side: "A" });
    act(s, "p1", { type: "vote", phaseId: s.phaseId, side: "B" });
    expect(Object.keys(s.round!.openingVotes)).toEqual(["p1"]);
    expect(s.round!.openingVotes.p1).toBe("B");
  });

  it("advances on timer expiry and does not advance while paused", () => {
    const s = room(3);
    act(s, "p0", { type: "start" });
    act(s, "p1", { type: "vote", phaseId: s.phaseId, side: "A" });
    act(s, "p0", { type: "pause" });
    clock += 60_000;
    maintain(s, present(s), clock);
    expect(s.phase).toBe("opening_vote");
    act(s, "p0", { type: "resume" });
    clock += 16_000;
    maintain(s, present(s), clock);
    expect(s.phase).toBe("split");
  });

  it("ends after the configured number of rounds and supports play again", () => {
    const s = room(3, (st) => (st.settings.rounds = 3));
    act(s, "p0", { type: "start" });
    for (let i = 0; i < 3; i++) {
      voteAll(s, { p0: "A", p1: "B", p2: "B" });
      act(s, "p0", { type: "advance", phaseId: s.phaseId });
      act(s, "p0", { type: "advance", phaseId: s.phaseId });
      voteAll(s, { p0: "A", p1: "B", p2: "B" });
      act(s, "p0", { type: "advance", phaseId: s.phaseId });
    }
    expect(s.phase).toBe("recap");
    act(s, "p0", { type: "playAgain" });
    expect(s.phase).toBe("lobby");
    expect(s.players).toHaveLength(3);
  });
});

describe("privacy", () => {
  it("never exposes other players' votes", () => {
    const s = room(4);
    act(s, "p0", { type: "start" });
    act(s, "p1", { type: "vote", phaseId: s.phaseId, side: "B" });
    const tv = buildView(s, { kind: "display" }, present(s), clock, 1);
    const other = buildView(s, { kind: "player", id: "p2" }, present(s), clock, 1);
    const mine = buildView(s, { kind: "player", id: "p1" }, present(s), clock, 1);
    expect(tv.me).toBeNull();
    expect(JSON.stringify(other)).not.toContain('"B"');
    expect(tv.round!.split).toBeNull();
    expect(other.me!.openingVote).toBeNull();
    expect(mine.me!.openingVote).toBe("B");
    expect(tv.round!.voted).toBe(1);
    for (const v of [tv, other]) expect(JSON.stringify(v)).not.toMatch(/openingVotes|tokenHash|authorId/);
  });
});

describe("skips", () => {
  it("replaces the card at the threshold without penalty or identity", () => {
    const s = room(5, (st) => (st.settings.decks = ["politics"]));
    act(s, "p0", { type: "start" });
    const first = s.round!.card.id;
    act(s, "p3", { type: "requestSkip" });
    expect(s.round!.card.id).toBe(first);
    const view = buildView(s, { kind: "display" }, present(s), clock, 1);
    expect(JSON.stringify(view)).not.toContain("p3\",\"skip");
    act(s, "p4", { type: "requestSkip" });
    expect(s.round!.card.id).not.toBe(first);
    expect(s.round!.number).toBe(1);
    expect(s.players.every((p) => p.score === 0)).toBe(true);
  });

  it("uses a threshold of one in a three-player room", () => {
    const s = room(3);
    act(s, "p0", { type: "start" });
    const first = s.round!.card.id;
    act(s, "p2", { type: "requestSkip" });
    expect(s.round!.card.id).not.toBe(first);
  });

  it("respects heat filtering", () => {
    const s = room(3, (st) => {
      st.settings.decks = ["politics"];
      st.settings.maxHeat = 1;
      st.settings.rounds = 0;
    });
    act(s, "p0", { type: "start" });
    expect([s.round!.card, ...s.queue].every((c) => c.heat === 1)).toBe(true);
  });
});

describe("host succession", () => {
  it("passes host after the grace period and keeps the old seat", () => {
    const s = room(4);
    act(s, "p0", { type: "start" });
    clock += CONNECTED_MS + 1;
    const away = present(s, ["p0"]);
    maintain(s, away, clock);
    expect(s.hostId).toBe("p0");
    clock += HOST_GRACE_MS;
    for (const id of Object.keys(away)) away[id] = clock;
    maintain(s, away, clock);
    expect(s.hostId).toBe("p1");
    expect(s.players.find((p) => p.id === "p0")).toBeTruthy();
  });

  it("allows deliberate host transfer", () => {
    const s = room(3);
    act(s, "p0", { type: "passHost", playerId: "p2" });
    expect(s.hostId).toBe("p2");
    expect(() => act(s, "p0", { type: "start" })).toThrow();
  });
});

describe("crowd mode", () => {
  it("collects, reviews, plays anonymously, and keeps cards", () => {
    const s = room(3, (st) => {
      st.settings.mode = "crowd";
      st.settings.crowd = { cardsPerPlayer: 1, format: "versus", pool: "custom", topic: "" };
      st.settings.rounds = 0;
    });
    act(s, "p0", { type: "start" });
    expect(s.phase).toBe("submit");
    for (const id of ["p0", "p1", "p2"]) {
      act(s, id, { type: "submit", id: `s-${id}`, card: { format: "position", sideA: `Hero ${id}`, sideB: "Villain", context: "Arena" } });
    }
    // Double-submits are ignored, over-submits rejected.
    act(s, "p1", { type: "submit", id: "s-p1", card: { format: "versus", sideA: "x", sideB: "y" } });
    expect(() => act(s, "p1", { type: "submit", id: "other", card: { format: "versus", sideA: "x", sideB: "y" } })).toThrow();
    expect(s.submissions.every((x) => x.card.format === "versus")).toBe(true);

    act(s, "p0", { type: "beginReview", phaseId: s.phaseId });
    act(s, "p0", { type: "review", id: "s-p0", status: "approved", edits: { sideB: "Big Villain" } });
    act(s, "p0", { type: "review", id: "s-p1", status: "approved" });
    act(s, "p0", { type: "review", id: "s-p2", status: "rejected" });
    act(s, "p0", { type: "finishReview", phaseId: s.phaseId });
    expect(s.phase).toBe("opening_vote");
    expect(s.totalRounds).toBe(2);
    expect(s.submissions.map((x) => x.id).sort()).toEqual(["s-p0", "s-p1"]);

    const tv = buildView(s, { kind: "display" }, present(s), clock, 1);
    expect(tv.round!.card.author).toBeUndefined();

    const author = s.round!.card.authorId!;
    voteAll(s, { p0: "A", p1: "B", p2: "A" });
    act(s, "p0", { type: "advance", phaseId: s.phaseId });
    act(s, "p0", { type: "advance", phaseId: s.phaseId });
    voteAll(s, { p0: "A", p1: "A", p2: "A" });
    act(s, "p0", { type: "advance", phaseId: s.phaseId });
    expect(s.phase).toBe("keep");
    expect(() => act(s, author, { type: "keepVote", keep: true })).toThrow(/own card/);
    for (const id of s.round!.keep!.eligible) act(s, id, { type: "keepVote", keep: true });
    expect(s.round!.keep!.resolved).toBe(true);
    expect(s.round!.keep!.kept).toBe(true);
    act(s, "p0", { type: "advance", phaseId: s.phaseId });
    expect(s.pendingHouseSaves).toHaveLength(1);
    expect(s.keptCards).toHaveLength(1);
  });

  it("lets the host veto a kept card", () => {
    const s = room(3, (st) => {
      st.settings.mode = "crowd";
      st.settings.crowd = { cardsPerPlayer: 1, format: "position", pool: "custom", topic: "" };
      st.settings.rounds = 0;
    });
    act(s, "p0", { type: "start" });
    act(s, "p1", { type: "submit", id: "a", card: { format: "position", text: "Cats rule" } });
    act(s, "p0", { type: "beginReview", phaseId: s.phaseId });
    act(s, "p0", { type: "review", id: "a", status: "approved" });
    act(s, "p0", { type: "finishReview", phaseId: s.phaseId });
    voteAll(s, { p0: "A", p1: "A", p2: "B" });
    act(s, "p0", { type: "advance", phaseId: s.phaseId });
    act(s, "p0", { type: "advance", phaseId: s.phaseId });
    voteAll(s, { p0: "A", p1: "A", p2: "B" });
    act(s, "p0", { type: "advance", phaseId: s.phaseId });
    act(s, "p0", { type: "keepVote", keep: true });
    act(s, "p2", { type: "keepVote", keep: true });
    expect(s.round!.keep!.kept).toBe(true);
    act(s, "p0", { type: "hostKeep", keep: false });
    act(s, "p0", { type: "advance", phaseId: s.phaseId });
    expect(s.pendingHouseSaves).toHaveLength(0);
    expect(s.phase).toBe("recap");
  });
});

describe("joining", () => {
  it("makes mid-round joiners spectators until the next card", () => {
    const s = room(3);
    act(s, "p0", { type: "start" });
    addPlayer(s, { id: "late", name: "Late", avatar: "🙂", color: "#000000", tokenHash: "x" }, clock);
    expect(s.players.at(-1)!.spectator).toBe(true);
    expect(() => act(s, "late", { type: "vote", phaseId: s.phaseId, side: "A" })).toThrow();
  });

  it("blocks late joins when disabled and dedupes names", () => {
    const s = room(2);
    addPlayer(s, { id: "x", name: "P0", avatar: "", color: "", tokenHash: "x" }, clock);
    expect(s.players.at(-1)!.name).toBe("P0 2");
    s.settings.allowLateJoin = false;
    act(s, "p0", { type: "start" });
    expect(() => addPlayer(s, { id: "y", name: "Y", avatar: "", color: "", tokenHash: "y" }, clock)).toThrow();
  });
});

describe("tv sound", () => {
  it("lets only the host change TV sound, in any phase, with clamped values", () => {
    const s = room(3);
    act(s, "p0", { type: "start" });
    act(s, "p0", { type: "sound", patch: { music: 2, muted: true } });
    expect(s.sound).toEqual({ music: 1, sfx: 0.7, muted: true });
    expect(() => act(s, "p1", { type: "sound", patch: { music: 0 } })).toThrow(/host/i);
    const view = buildView(s, { kind: "display" }, present(s), clock, 1);
    expect(view.sound.muted).toBe(true);
  });

  it("defaults sound for rooms created before it existed", () => {
    const s = room(2);
    delete s.sound;
    expect(buildView(s, { kind: "display" }, present(s), clock, 1).sound).toEqual({ music: 0.45, sfx: 0.7, muted: false });
  });
});

describe("removing players", () => {
  it("lets the host remove someone mid-vote without blocking the round", () => {
    const s = room(4);
    act(s, "p0", { type: "start" });
    voteAll(s, { p0: "A", p1: "B" });
    act(s, "p3", { type: "vote", phaseId: s.phaseId, side: "A" });
    act(s, "p0", { type: "removePlayer", playerId: "p2" });
    expect(s.players.map((p) => p.id)).toEqual(["p0", "p1", "p3"]);
    expect(s.round!.participants).not.toContain("p2");
    // Everyone still here has voted, so the next maintenance tick closes the vote.
    maintain(s, present(s), clock);
    expect(s.phase).toBe("split");
  });

  it("only lets the host remove others, and never themselves", () => {
    const s = room(3);
    expect(() => act(s, "p1", { type: "removePlayer", playerId: "p2" })).toThrow(/host/i);
    expect(() => act(s, "p0", { type: "removePlayer", playerId: "p0" })).toThrow();
  });
});
