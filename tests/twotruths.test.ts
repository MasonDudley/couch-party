import { describe, expect, it } from "vitest";
import type { State } from "@/games/twotruths/module";
import { makeRoom, type TestRoom } from "./helpers";

const st = (r: TestRoom) => r.state<State>();
const write = (r: TestRoom, id: string, lie: number) =>
  r.game(id, {
    type: "write",
    statements: [`${id} truth one`, `${id} truth two`, `${id} the lie`].map(
      (t, i) => (i === lie ? `${id} LIE` : t),
    ),
    lie,
  });

describe("two truths and a lie", () => {
  it("plays through every author and scores catches and fools", () => {
    const r = makeRoom(3, (h) => (h.selectedGame = "twotruths"));
    r.act("p0", { type: "startGame" });
    write(r, "p0", 0);
    write(r, "p1", 1);
    expect(st(r).phase).toBe("write");
    write(r, "p2", 2);
    expect(st(r).phase).toBe("guess"); // starts once everyone is ready

    const seen = new Set<string>();
    for (let turn = 0; turn < 3; turn++) {
      const author = st(r).order[st(r).turn];
      seen.add(author);
      const lieShown = st(r).shown.indexOf(st(r).entries[author].lie);
      // The TV and other phones never see which one is the lie before the reveal.
      expect(r.view("display").game!.view).toMatchObject({
        lie: null,
        tally: null,
      });
      expect(() =>
        r.game(author, { type: "vote", phaseId: st(r).phaseId, choice: 0 }),
      ).toThrow(/own/);
      const [a, b] = ["p0", "p1", "p2"].filter((id) => id !== author);
      r.game(a, { type: "vote", phaseId: st(r).phaseId, choice: lieShown });
      r.game(b, {
        type: "vote",
        phaseId: st(r).phaseId,
        choice: (lieShown + 1) % 3,
      });
      expect(st(r).phase).toBe("reveal");
      r.game("p0", { type: "advance", phaseId: st(r).phaseId });
    }
    expect(seen.size).toBe(3);
    expect(st(r).phase).toBe("recap");
    // Each turn: one catch (+1 to a guesser) and one fool (+1 to the author).
    expect(Object.values(st(r).scores).reduce((x, y) => x + y, 0)).toBe(6);
  });

  it("rejects incomplete entries", () => {
    const r = makeRoom(3, (h) => (h.selectedGame = "twotruths"));
    r.act("p0", { type: "startGame" });
    expect(() =>
      r.game("p1", { type: "write", statements: ["a", "", "c"], lie: 0 }),
    ).toThrow(/all three/);
    expect(() =>
      r.game("p1", { type: "write", statements: ["a", "b", "c"], lie: 5 }),
    ).toThrow(/lie/);
  });
});

describe("two truths upkeep", () => {
  it("holds a paused write step, and doesn't extend it forever in an empty room", () => {
    const r = makeRoom(3, (h) => (h.selectedGame = "twotruths"));
    r.act("p0", { type: "startGame" });
    r.game("p0", { type: "pause", phaseId: st(r).phaseId });
    for (const [i, id] of ["p0", "p1", "p2"].entries()) write(r, id, i);
    expect(st(r).phase).toBe("write");
    r.game("p0", { type: "resume", phaseId: st(r).phaseId });
    expect(st(r).phase).toBe("guess");

    const idle = makeRoom(3, (h) => (h.selectedGame = "twotruths"));
    idle.act("p0", { type: "startGame" });
    const phaseId = idle.state<State>().phaseId;
    idle.tick(20 * 60_000, ["p0", "p1", "p2"]);
    expect(idle.state<State>().phaseId).toBe(phaseId);
  });
});
