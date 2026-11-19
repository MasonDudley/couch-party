import { describe, expect, it } from "vitest";
import { makeRoom, type TestRoom } from "./helpers";
import {
  DRAW_GRACE_MS,
  chainSteps,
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
    // Three players: the chain rounds down to two passes and ends on a guess.
    expect(st(r).phase).toBe("replay");
    expect(st(r).chains.every((c) => c.entries.at(-1)!.kind === "guess")).toBe(true);
    expect(
      new Set(
        st(r)
          .chains[0].entries.slice(1)
          .map((e) => e.author),
      ).size,
    ).toBe(2);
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
  it("always ends chains on a guess", () => {
    expect([3, 4, 5, 6, 7, 12].map((n) => chainSteps(0, n))).toEqual([2, 4, 4, 6, 6, 12]);
    expect(chainSteps(8, 5)).toBe(4);
    expect(chainSteps(6, 12)).toBe(6);
  });
  it("works from the last real entry after a missed turn", () => {
    const r = makeRoom(4, (h) => (h.selectedGame = "doodle"));
    r.act("p0", { type: "startGame" });
    const [missed, ...rest] = st(r).players;
    for (const id of rest) act(r, id, { type: "draw", strokes: sketch });
    r.tick(90000 + DRAW_GRACE_MS + 1000);
    expect(st(r).phase).toBe("guess");
    // Nobody drew on the missed chain yet, so its guesser sees the placeholder.
    const viewOf = (id: string) => (r.view(id).game!.view as DoodleView).me!.prompt!;
    const guesser = (chain: number) => st(r).players[(chain + st(r).step) % 4];
    expect(viewOf(guesser(0)).kind).toBe("pass");
    expect(viewOf(guesser(1)).kind).toBe("draw");
    // Everyone guesses except one player, whose miss shouldn't hide the drawing's word.
    const skip = guesser(1);
    for (const id of st(r).players.filter((x) => x !== skip)) act(r, id, { type: "guess", text: `Guess by ${id}` });
    r.tick(45000 + DRAW_GRACE_MS + 1000);
    expect(st(r).phase).toBe("draw");
    const drawer = st(r).players[(1 + st(r).step) % 4];
    const prompt = viewOf(drawer);
    expect(prompt.kind).toBe("word");
    expect(prompt.text).toBe(st(r).chains[1].entries[0].text);
    void missed;
  });
  it("auto-sends late guesses within the grace and skips removed players", () => {
    const r = makeRoom(4, (h) => (h.selectedGame = "doodle"));
    r.act("p0", { type: "startGame" });
    for (const id of [...st(r).players]) act(r, id, { type: "draw", strokes: sketch });
    expect(st(r).phase).toBe("guess");
    r.tick(45000);
    const late = st(r).players[0];
    act(r, late, { type: "guess", text: "a cat" });
    expect(st(r).phase).toBe("guess");
    const gone = st(r).players.find((id) => id !== "p0" && id !== late)!;
    r.act("p0", { type: "removePlayer", playerId: gone });
    r.tick(DRAW_GRACE_MS + 1000);
    expect(st(r).phase).toBe("draw");
    const entries = st(r).chains.flatMap((c) => c.entries);
    expect(entries.find((e) => e.author === late && e.kind === "guess")?.text).toBe("a cat");
    expect(entries.filter((e) => e.author === gone)).toHaveLength(1); // only their drawing
  });
});

describe("Doodle payloads and pause", () => {
  function playToRecap(noTv: boolean) {
    const r = makeRoom(4, (h) => {
      h.selectedGame = "doodle";
      h.noTv = noTv;
    });
    r.act("p0", { type: "startGame" });
    while (st(r).phase === "draw" || st(r).phase === "guess") {
      const draw = st(r).phase === "draw";
      for (const id of [...st(r).players])
        act(r, id, draw ? { type: "draw", strokes: sketch } : { type: "guess", text: `by ${id}` });
    }
    for (let i = 0; i < 40 && st(r).phase !== "recap"; i++) act(r, "p0", { type: "advance" });
    expect(st(r).phase).toBe("recap");
    return r;
  }
  it("sends every chain to the TV, includes replay entries for phones, and paginates one chain at a time in recap without allChains", () => {
    const r = makeRoom(4, (h) => {
      h.selectedGame = "doodle";
      h.noTv = false;
    });
    r.act("p0", { type: "startGame" });
    while (st(r).phase === "draw" || st(r).phase === "guess") {
      const draw = st(r).phase === "draw";
      for (const id of [...st(r).players])
        act(r, id, draw ? { type: "draw", strokes: sketch } : { type: "guess", text: `by ${id}` });
    }
    expect(st(r).phase).toBe("replay");
    // In replay, TV-room phones receive the active chain's entries up to replayEntry + 1.
    const replayPhone = r.view("p1").game!.view as DoodleView;
    expect(replayPhone.allChains).toBeNull();
    expect(replayPhone.chain!.entries).toHaveLength(1);
    act(r, "p0", { type: "advance" });
    expect((r.view("p1").game!.view as DoodleView).chain!.entries).toHaveLength(2);

    for (let i = 0; i < 40 && st(r).phase !== "recap"; i++) act(r, "p0", { type: "advance" });
    expect(st(r).phase).toBe("recap");

    const tv = r.view("display").game!.view as DoodleView;
    expect(tv.allChains).toHaveLength(4);
    expect(tv.chain!.entries.length).toBe(tv.chain!.length);

    // In recap, TV-room phones never get allChains, only their single selected chain.
    const phone1 = r.view("p1").game!.view as DoodleView;
    expect(phone1.allChains).toBeNull();
    expect(phone1.chainOwners).toHaveLength(4);
    expect(phone1.chain).toMatchObject({ index: 0, length: st(r).chains[0].entries.length });
    expect(phone1.chain!.entries).toHaveLength(st(r).chains[0].entries.length);

    // Selecting another chain updates only that player's view.
    act(r, "p1", { type: "recapChain", chain: 2 });
    const phone1After = r.view("p1").game!.view as DoodleView;
    const phone2After = r.view("p2").game!.view as DoodleView;
    expect(phone1After.allChains).toBeNull();
    expect(phone1After.chain!.index).toBe(2);
    expect(phone1After.chain!.owner).toBe(st(r).chains[2].owner);
    expect(phone1After.chain!.entries).toEqual(st(r).chains[2].entries);
    expect(phone2After.chain!.index).toBe(0);

    // Invalid chain indices are rejected.
    expect(() => act(r, "p1", { type: "recapChain", chain: 99 })).toThrow(/valid chain/);
  });
  it("still sends the chains to phones in a phones-only room (they draw the room screen)", () => {
    const r = playToRecap(true);
    expect((r.view("p1").game!.view as DoodleView).allChains).toHaveLength(4);
  });
  it("simplifies strokes without moving their ends or corners", () => {
    const line = Array.from({ length: 50 }, (_, i) => [0.1 + i * 0.01, 0.2]);
    const corner = [...line, ...Array.from({ length: 30 }, (_, i) => [0.59, 0.21 + i * 0.01])];
    const [stroke] = cleanStrokes([{ color: "#20242f", width: 5, points: corner }]);
    expect(stroke.points).toEqual([
      [0.1, 0.2],
      [0.59, 0.2],
      [0.59, 0.5],
    ]);
    expect(cleanStrokes([{ color: "#20242f", width: 5, points: [[0.3, 0.3]] }])[0].points).toEqual([[0.3, 0.3]]);
  });
  it("holds a paused pass even when everyone has drawn", () => {
    const r = makeRoom(4, (h) => (h.selectedGame = "doodle"));
    r.act("p0", { type: "startGame" });
    act(r, "p0", { type: "pause" });
    for (const id of [...st(r).players]) act(r, id, { type: "draw", strokes: sketch });
    r.tick(1000);
    expect(st(r).phase).toBe("draw");
    act(r, "p0", { type: "resume" });
    expect(st(r).phase).toBe("guess");
  });
});
