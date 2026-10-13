import { describe, expect, it } from "vitest";
import { doodle, type State as DoodleState, type DoodleView } from "@/games/doodle/module";
import type { State as RoundState } from "@/games/rounds/module";
import { makeCtx } from "@/lib/hub/engine";
import { makeRoom, type TestRoom } from "./helpers";

function room(id: "bluff" | "doodle", count = 4) {
  const r = makeRoom(count, (hub) => { hub.selectedGame = id; }); r.act("p0", { type: "startGame" }); return r;
}
function act(r: TestRoom, who: string, action: object, away: string[] = []) {
  r.game(who, { ...action, phaseId: r.state<{ phaseId: number }>().phaseId }, r.present(away));
}
const sketch = [{ color: "#20242f", width: 5, points: [[0.1, 0.1], [0.2, 0.8]] }];

describe("Cross-review Bluff fixes", () => {
  it("2: forced votes score zero even when other players have meaningful choices", () => {
    const r = room("bluff"), s = r.state<RoundState>();
    for (const id of ["p0", "p1", "p2"]) act(r, id, { type: "answer", text: "a tree-climbing fish" });
    act(r, "p0", { type: "advance" }); // p3 has no submission and two legal choices
    expect(s.phase).toBe("vote");
    const truth = s.options.find((o) => o.truth)!;
    expect(s.choices).toEqual({ p0: truth.id, p1: truth.id, p2: truth.id });
    act(r, "p3", { type: "vote", choice: truth.id });
    expect(s.phase).toBe("reveal");
    expect(s.scores).toEqual({ p0: 0, p1: 0, p2: 0, p3: 2 });
  });
  it.each([
    ["its", "it's"], ["ice cream", "icecream"], ["café", "CAFE"],
    ["a naïve résumé", "a naive resume"], ["co-operate", "cooperate"],
  ])("7: matches truth %s against submitted %s", (truth, answer) => {
    const r = room("bluff", 3), s = r.state<RoundState>(); s.item.answer = truth;
    act(r, "p0", { type: "answer", text: answer }); act(r, "p0", { type: "advance" });
    expect(s.options).toHaveLength(1);
    expect(s.options[0].truth).toBe(true); expect(s.options[0].owners).toEqual(["p0"]);
    expect(s.scores.p0).toBe(2); // knowing the truth still earns discovery
  });
  it("7: combines accent and punctuation variants of a fake definition", () => {
    const r = room("bluff", 3), s = r.state<RoundState>(); s.item.answer = "a fish";
    act(r, "p0", { type: "answer", text: "Café au lait" });
    act(r, "p1", { type: "answer", text: "Cafe-au-lait" });
    act(r, "p2", { type: "answer", text: "a boat" });
    expect(s.options).toHaveLength(3);
    expect(s.options.find((o) => o.owners.includes("p0"))!.owners).toEqual(["p0", "p1"]);
  });
  it("8: goes directly to reveal when only the offline seat has a meaningful choice", () => {
    const r = room("bluff", 3), s = r.state<RoundState>(), phaseId = s.phaseId;
    act(r, "p0", { type: "answer", text: "a cheese" }, ["p2"]);
    act(r, "p1", { type: "answer", text: "a cheese" }, ["p2"]);
    expect(s.phase).toBe("reveal"); expect(s.phaseId).toBe(phaseId + 1);
    expect(s.scores).toEqual({ p0: 0, p1: 0, p2: 0 });
    r.tick(1, ["p2"]); expect(s.phaseId).toBe(phaseId + 1);
  });
  it("8: keeps the vote open if a connected seat has a meaningful choice", () => {
    const r = room("bluff", 3), s = r.state<RoundState>();
    act(r, "p0", { type: "answer", text: "a cheese" }); act(r, "p1", { type: "answer", text: "a cheese" });
    act(r, "p0", { type: "advance" });
    expect(s.phase).toBe("vote");
    expect(s.choices.p2).toBeUndefined();
  });
});

describe("Cross-review Doodle removal and rotation", () => {
  it("3: preserves a removed player's submitted drawing and counts only remaining seats as ready", () => {
    const r = room("doodle"), s = r.state<DoodleState>(), gone = s.players.find((id) => id !== "p0")!;
    const chain = s.players.indexOf(gone);
    act(r, gone, { type: "draw", strokes: sketch, aspect: 0.6 });
    const drawing = structuredClone(s.submissions[gone]);
    r.act("p0", { type: "removePlayer", playerId: gone });
    expect(s.submissions[gone]).toEqual(drawing);
    const progress = r.view("display").game!.view as DoodleView;
    expect(progress.done).toBe(0); expect(progress.total).toBe(3); expect(progress.meta.doneIds).toEqual([]);
    for (const id of [...s.players].filter((id) => id !== gone)) act(r, id, { type: "draw", strokes: sketch });
    expect(s.chains[chain].entries[1]).toEqual(drawing);
    expect(s.chains[chain].entries[1].kind).toBe("draw");
  });
  it("4: retains every original chain with one unique assignment per live player and alternating pass parity", () => {
    const r = room("doodle", 6), s = r.state<DoodleState>();
    const originalOwners = s.chains.map((c) => c.owner), gone = s.players.filter((id) => id !== "p0").slice(0, 2);
    for (const id of gone) r.act("p0", { type: "removePlayer", playerId: id });
    while (s.phase === "draw" || s.phase === "guess") {
      const ctx = makeCtx(r.hub, r.present(), r.clock.now), step = s.step, draw = s.phase === "draw";
      const assignments = r.hub.players.map((p) => ({
        id: p.id, chain: s.chains.findIndex((_, i) => s.players[(i + step) % s.players.length] === p.id),
      }));
      expect(new Set(assignments.map((a) => a.chain)).size).toBe(4);
      for (const { id, chain } of assignments) {
        expect(chain).toBeGreaterThanOrEqual(0);
        expect((doodle.view(s, id, ctx) as DoodleView).me!.canPlay).toBe(true);
      }
      for (const { id } of assignments) act(r, id, draw ? { type: "draw", strokes: sketch } : { type: "guess", text: `guess ${step} ${id}` });
      expect(s.step).toBe(step + 1);
      expect(s.chains.every((c) => c.entries.length === step + 2)).toBe(true);
      const entries = s.chains.map((c) => c.entries[step + 1]);
      expect(entries.filter((e) => e.kind === "pass")).toHaveLength(2);
      expect(entries.filter((e) => e.kind === (draw ? "draw" : "guess"))).toHaveLength(4);
      expect(entries.filter((e) => e.kind !== "pass").map((e) => e.author).sort()).toEqual(r.hub.players.map((p) => p.id).sort());
    }
    expect(s.phase).toBe("replay"); expect(s.chains.map((c) => c.owner)).toEqual(originalOwners);
  });
  it("4: independently skipping dead slots duplicates assignments across retained chains", () => {
    const players = ["p0", "p1", "p2", "p3"], remaining = new Set(["p0", "p2", "p3"]);
    // The proposed skip-a-dead-slot rule, applied to each original chain.
    const assignments = players.map((_, chain) => {
      let slot = chain;
      while (!remaining.has(players[slot % players.length])) slot++;
      return players[slot % players.length];
    });
    expect(assignments).toEqual(["p0", "p2", "p2", "p3"]);
    expect(new Set(assignments).size).toBeLessThan(assignments.length);
  });
});
