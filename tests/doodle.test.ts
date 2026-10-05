import { describe, expect, it } from "vitest";
import { makeRoom, type TestRoom } from "./helpers";
import {
  DRAW_GRACE_MS,
  cleanAspect,
  cleanStrokes,
  type State,
  type DoodleView,
} from "@/games/doodle/module";
const st = (r: TestRoom) => r.state<State>();
const act = (r: TestRoom, id: string, a: object) =>
  r.game(id, { ...a, phaseId: st(r).phaseId });
const sketch = [
  {
    color: "#20242f",
    width: 5,
    points: [
      [0.1, 0.1],
      [0.2, 0.8],
    ],
  },
];
function room() {
  const r = makeRoom(3, (h) => (h.selectedGame = "doodle"));
  r.act("p0", { type: "startGame" });
  return r;
}
describe("Doodle Telephone", () => {
  it("passes work to different players and only reveals the current private assignment", () => {
    const r = room();
    const owner = st(r).chains[0].owner;
    const prompt = st(r).chains[0].entries[0].text!;
    expect(JSON.stringify(r.view("display"))).not.toContain(prompt);
    for (const id of st(r).players.filter((id) => id !== owner))
      expect(JSON.stringify(r.view(id))).not.toContain(prompt);
    for (const id of [...st(r).players])
      act(r, id, { type: "draw", strokes: sketch });
    expect(st(r).phase).toBe("guess");
    for (const id of st(r).players)
      expect((r.view(id).game!.view as DoodleView).me!.prompt!.kind).toBe(
        "draw",
      );
    for (const id of [...st(r).players])
      act(r, id, { type: "guess", text: `Guess by ${id}` });
    expect(st(r).phase).toBe("draw");
    for (const id of [...st(r).players])
      act(r, id, { type: "draw", strokes: sketch });
    expect(st(r).phase).toBe("replay");
    expect(
      new Set(
        st(r)
          .chains[0].entries.slice(1)
          .map((e) => e.author),
      ).size,
    ).toBe(3);
    const display = r.view("display").game!.view as DoodleView;
    expect(display.chain!.entries).toHaveLength(1);
    expect(display.allChains).toBeNull();
    for (let i = 0; i < 12; i++) act(r, "p0", { type: "advance" });
    expect(st(r).phase).toBe("recap");
    expect((r.view("display").game!.view as DoodleView).allChains).toHaveLength(
      3,
    );
    expect(r.hub.players.every((p) => p.trophies === 0)).toBe(true);
  });
  it("passes on timeouts, permits ending early, and rejects malformed or enormous drawings", () => {
    const r = room();
    r.tick(90000 + DRAW_GRACE_MS + 1000);
    expect(st(r).phase).toBe("guess");
    expect(st(r).chains.every((c) => c.entries[1].kind === "pass")).toBe(true);
    for (const invalid of [
      [],
      [{ color: "url(evil)", width: 5, points: [[0, 0]] }],
      [{ ...sketch[0], points: [[NaN, 0]] }],
      [{ ...sketch[0], points: [[2, 0]] }],
      Array(81).fill(sketch[0]),
    ])
      expect(() => cleanStrokes(invalid)).toThrow();
    r.act("p0", { type: "endGame" });
    expect(st(r).phase).toBe("recap");
  });
  it("rejects stale drawings and non-host replay controls", () => {
    const r = room();
    expect(() =>
      r.game("p1", { type: "draw", phaseId: 0, strokes: sketch }),
    ).toThrow(/passed/);
    for (let i = 0; i < 3; i++) act(r, "p0", { type: "advance" });
    expect(() => act(r, "p1", { type: "replay", chain: 0, entry: 1 })).toThrow(
      /host/,
    );
  });
  it("keeps a drawing auto-submitted as the clock runs out, with its canvas shape", () => {
    const r = room();
    const [late, other] = st(r).players;
    r.tick(90000);
    act(r, late, { type: "draw", strokes: sketch, aspect: 0.6 });
    r.tick(DRAW_GRACE_MS - 500);
    expect(st(r).phase).toBe("draw");
    r.tick(1000);
    expect(st(r).phase).toBe("guess");
    const chains = st(r).chains;
    const drawn = chains.flatMap((c) => c.entries).find((e) => e.author === late);
    expect(drawn).toMatchObject({ kind: "draw", aspect: 0.6 });
    expect(chains.flatMap((c) => c.entries).find((e) => e.author === other)!.kind).toBe("pass");
    expect(cleanAspect(undefined)).toBe(1.5);
    for (const bad of [0.1, 5, NaN, "wide"]) expect(() => cleanAspect(bad)).toThrow();
  });
});
