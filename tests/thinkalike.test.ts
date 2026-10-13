import { describe, expect, it } from "vitest";
import {
  groupAnswers,
  score,
  thinkAlike,
  type State,
} from "@/games/thinkalike/module";
import { makeRoom, type TestRoom } from "./helpers";

const st = (r: TestRoom) => r.state<State>();
function answerAll(r: TestRoom, answers: Record<string, string>) {
  for (const [id, text] of Object.entries(answers))
    r.game(id, { type: "answer", text });
}
const advance = (r: TestRoom) =>
  r.game("p0", { type: "advance", phaseId: st(r).phaseId });

describe("think alike", () => {
  it("groups answers that differ only in case, punctuation, articles, or plurals", () => {
    const g = groupAnswers({
      a: "Pepperoni",
      b: "pepperonis!",
      c: "The Pepperoni",
      d: "Mushrooms",
    });
    expect(g[0].members.sort()).toEqual(["a", "b", "c"]);
    expect(g[0].label).toBe("Pepperoni");
  });

  it("scores the single biggest group, gives nothing on a tie, and hands the sheep to a lone answer", () => {
    const herd = score(
      groupAnswers({ a: "x", b: "x", c: "y", d: "z", e: "z" }),
      true,
    );
    expect(herd.herd).toBeNull(); // x and z tie at 2
    expect(herd.sheepTo).toBe("c");
    const clear = score(
      groupAnswers({ a: "x", b: "x", c: "x", d: "y", e: "z" }),
      true,
    );
    expect(clear.gains).toEqual({ a: 1, b: 1, c: 1 });
    expect(clear.sheepTo).toBeNull(); // two lone answers → nobody
  });

  it("plays a round end to end with a host merge", () => {
    const r = makeRoom(4, (h) => {
      h.selectedGame = "thinkalike";
      h.gameSettings.thinkalike = { rounds: 5, target: 0 };
    });
    r.act("p0", { type: "startGame" });
    expect(st(r).phase).toBe("answer");
    answerAll(r, { p0: "Dog", p1: "dogs", p2: "puppy", p3: "cat" });
    expect(st(r).phase).toBe("group"); // closes once everyone answers
    const dog = st(r).groups.find((g) => g.members.includes("p0"))!.key;
    const puppy = st(r).groups.find((g) => g.members.includes("p2"))!.key;
    r.game("p0", { type: "merge", from: puppy, to: dog });
    advance(r);
    expect(st(r).phase).toBe("reveal");
    expect(st(r).scores).toMatchObject({ p0: 1, p1: 1, p2: 1, p3: 0 });
    expect(st(r).sheep).toBe("p3");
    // Only the host sees groups before the reveal; nobody sees others' answers mid-round.
    advance(r);
    r.game("p1", { type: "answer", text: "secret" });
    expect(JSON.stringify(r.view("p2"))).not.toContain("secret");
  });

  it("ends when someone reaches the target, and the sheep holder can't win", () => {
    const r = makeRoom(3, (h) => {
      h.selectedGame = "thinkalike";
      h.gameSettings.thinkalike = { rounds: 15, target: 5 };
    });
    r.act("p0", { type: "startGame" });
    st(r).scores = { p0: 4, p1: 4, p2: 4 };
    answerAll(r, { p0: "a", p1: "a", p2: "b" });
    advance(r); // reveal (no merge step needed)
    if (st(r).phase === "group") advance(r);
    expect(st(r).sheep).toBe("p2");
    advance(r);
    expect(st(r).phase).toBe("recap");
    expect(thinkAlike.winners(st(r))).toEqual(["p0", "p1"]);
  });
});

describe("think alike upkeep", () => {
  const room = () => {
    const r = makeRoom(4, (h) => {
      h.selectedGame = "thinkalike";
      h.gameSettings.thinkalike = { rounds: 5, target: 0 };
    });
    r.act("p0", { type: "startGame" });
    return r;
  };
  it("holds a paused question even when everyone has answered", () => {
    const r = room();
    r.game("p0", { type: "pause" });
    answerAll(r, { p0: "Dog", p1: "dogs", p2: "puppy", p3: "cat" });
    expect(st(r).phase).toBe("answer");
    r.game("p0", { type: "resume" });
    expect(st(r).phase).toBe("group");
  });
  it("doesn't restart unanswered questions in an empty room", () => {
    const r = room();
    const phaseId = st(r).phaseId;
    const everyone = ["p0", "p1", "p2", "p3"];
    r.tick(10 * 60_000, everyone);
    r.tick(60_000, everyone);
    expect(st(r).phaseId).toBe(phaseId);
    r.tick(0); // someone's back
    expect(st(r).phaseId).toBe(phaseId + 1);
    expect(st(r).phase).toBe("answer");
  });
});
