import { describe, expect, it } from "vitest";
import { makeRoom, type TestRoom } from "./helpers";
import {
  ARCADE_IDS,
  type ArcadeId,
  type ArcadeView,
  type State,
} from "@/games/arcade/module";
import {
  checkTiles,
  letterBoard,
  pathWord,
  shortestLadder,
  WORDS,
} from "@/games/arcade/words";
import { LADDERS, SORTS } from "@/games/arcade/content";
const s = (r: TestRoom) => r.state<State>();
const view = (r: TestRoom, who = "p0") => r.view(who).game!.view as ArcadeView;
const act = (r: TestRoom, who: string, a: object) =>
  r.game(who, { ...a, phaseId: s(r).phaseId });
function room(id: ArcadeId, settings = {}, count = 2) {
  const r = makeRoom(count, (h) => {
    h.selectedGame = id;
    h.gameSettings[id] = {
      rounds: 3,
      seconds: 30,
      autoNext: false,
      ...settings,
    };
  });
  r.act("p0", { type: "startGame" });
  return r;
}
function play(r: TestRoom) {
  r.tick(5000);
  if (s(r).phase === "study") r.tick(12000);
}
describe("Arcade lifecycle and privacy", () => {
  for (const id of ARCADE_IDS)
    it(`${id}: synchronized start, pause, deadlines, three rounds and recap`, () => {
      const r = room(id);
      expect(s(r).phase).toBe("ready");
      expect(() => act(r, "p1", { type: "advance" })).toThrow(/host/);
      expect(() => act(r, "p0", { type: "advance" })).toThrow(/countdown/);
      expect(view(r, "display").me).toBeNull();
      expect(view(r).code).toEqual([]);
      expect(view(r).sequence).toEqual([]);
      expect(view(r).riskAnswers).toEqual([]);
      expect(view(r).solutions).toEqual([]);
      for (let round = 1; round <= 3; round++) {
        play(r);
        expect(s(r).phase).toBe("play");
        act(r, "p0", { type: "pause" });
        const before = s(r).startedAt;
        r.tick(20000);
        expect(s(r).phase).toBe("play");
        expect(() => act(r, "p1", { type: "finish" })).toThrow(/paused/);
        act(r, "p0", { type: "resume" });
        expect(s(r).startedAt - before).toBe(20000);
        const stale = s(r).phaseId;
        r.clock.now += 30000;
        expect(() => act(r, "p1", { type: "finish" })).toThrow(/Time is up/);
        r.tick(0);
        if (id === "categorysprint") act(r, "p0", { type: "advance" });
        expect(s(r).phase).toBe("reveal");
        const scores = { ...s(r).scores };
        r.tick(10000);
        expect(s(r).scores).toEqual(scores);
        expect(() => r.game("p1", { type: "finish", phaseId: stale })).toThrow(
          /moved on/,
        );
        act(r, "p0", { type: "advance" });
      }
      expect(s(r).phase).toBe("recap");
      expect(r.view("p0").game!.finished).toBe(true);
    });
});
describe("Word games", () => {
  it("has a substantial dictionary, productive fallback, and solvable ladder content", () => {
    expect(WORDS.size).toBeGreaterThan(200000);
    const b = letterBoard(() => 0);
    expect(b.board).toHaveLength(25);
    expect(Object.keys(b.solutions).length).toBeGreaterThanOrEqual(25);
    for (const [start, goal] of LADDERS) {
      const chain = shortestLadder(start, goal);
      expect(chain[0]).toBe(start);
      expect(chain.at(-1)).toBe(goal);
    }
  });
  it("validates paths, rejects reused/nonadjacent letters, deduplicates and scores unique words", () => {
    const r = room("wordrush", { uniqueWords: true });
    play(r);
    s(r).item.board = "CATXXXXXXXXXXXXXXXXXXXXXX".split("");
    expect(pathWord(s(r).item.board, 5, [0, 1, 0])).toBeNull();
    expect(pathWord(s(r).item.board, 5, [0, 1, 24])).toBeNull();
    for (const who of ["p0", "p1"])
      act(r, who, { type: "word", path: [0, 1, 2] });
    act(r, "p0", { type: "word", path: [0, 1, 2] });
    expect(s(r).players.p0.words).toEqual(["cat"]);
    expect(view(r, "p1").results).toEqual([]);
    expect(view(r, "display").solutions).toEqual([]);
    act(r, "p0", { type: "advance" });
    expect(s(r).scores).toEqual({ p0: 0, p1: 0 });
  });
  it("scores connected tile words and rejects disconnected or invalid crossings", () => {
    expect(checkTiles("PLANET".split(""), [0, 1, 2, 3, 4, 5]).points).toBe(3);
    expect(checkTiles("PLANETX".split(""), [0, 1, 2, 3, 4, 5, 80]).points).toBe(
      0,
    );
    expect(checkTiles("PLANETX".split(""), [0, 1, 2, 3, 4, 5, 9]).points).toBe(
      0,
    );
    const r = room("tiletangle");
    play(r);
    const positions = s(r).item.letters.map(() => -1);
    let cell = 0;
    for (const letter of "PLANET") {
      const i = s(r).item.letters.findIndex(
        (x, i) => x === letter && positions[i] === -1,
      );
      positions[i] = cell++;
    }
    act(r, "p0", { type: "layout", positions, revision: 1 });
    act(r, "p0", { type: "layout", positions, revision: 1 });
    expect(() =>
      act(r, "p0", {
        type: "layout",
        positions: positions.map(() => 0),
        revision: 2,
      }),
    ).toThrow(/share/);
    expect(() =>
      act(r, "p0", { type: "layout", positions, revision: 0 }),
    ).toThrow(/revision/);
    act(r, "p0", { type: "advance" });
    expect(s(r).scores.p0).toBe(3);
  });
  it("groups category variants and supports host judgment and unique bonuses", () => {
    const r = room("categorysprint");
    play(r);
    s(r).item.letter = "B";
    s(r).item.category = "Animals";
    act(r, "p0", { type: "category", text: "Bear" });
    act(r, "p0", { type: "category", text: "bear!" });
    act(r, "p1", { type: "category", text: "BEAR" });
    act(r, "p0", { type: "category", text: "Bat" });
    act(r, "p1", { type: "category", text: "Boat" });
    expect(() => act(r, "p0", { type: "category", text: "Cat" })).toThrow(
      /beginning/,
    );
    act(r, "p0", { type: "advance" });
    expect(view(r, "p1").review).toBeNull();
    expect(view(r).review).toHaveLength(3);
    act(r, "p0", { type: "judge", key: "boat", accepted: false });
    act(r, "p0", { type: "advance" });
    expect(s(r).scores).toEqual({ p0: 3, p1: 1 });
  });
  it("validates ladder moves, undo, finish and immutable speed scores", () => {
    const r = room("oneletter");
    play(r);
    const chain = s(r).item.ladder;
    expect(chain.length).toBeGreaterThan(1);
    expect(() =>
      act(r, "p0", { type: "ladder", word: s(r).item.start }),
    ).toThrow(/exactly/);
    act(r, "p0", { type: "ladder", word: chain[1] });
    act(r, "p0", { type: "undo" });
    expect(s(r).players.p0.chain).toEqual([chain[0]]);
    for (const word of chain.slice(1)) act(r, "p0", { type: "ladder", word });
    act(r, "p0", { type: "advance" });
    const points = view(r).results.find((x) => x.id === "p0")!.points;
    r.tick(60000);
    expect(view(r).results.find((x) => x.id === "p0")!.points).toBe(points);
    expect(points).toBeGreaterThan(100);
  });
});
describe("Puzzle games", () => {
  it("hides memory after study, saves partial layouts and scores final positions", () => {
    const r = room("memorydash");
    r.tick(5000);
    expect(view(r, "display").board).toEqual(s(r).item.board);
    const board = [...s(r).item.board];
    r.tick(12000);
    expect(view(r).board).toEqual([]);
    expect(view(r, "display").board).toEqual([]);
    expect(() =>
      act(r, "p0", { type: "memory", values: board.map(() => board[0]) }),
    ).toThrow(/once/);
    act(r, "p0", { type: "memory", values: board, final: true });
    act(r, "p1", {
      type: "memory",
      values: board.map((x, i) => (i === 0 ? x : null)),
      final: true,
    });
    expect(s(r).scores.p1).toBe(10);
    expect(s(r).scores.p0).toBe(board.length * 10 + 40);
  });
  it("counts code digits with repeats correctly and rejects stale guesses", () => {
    const r = room("codebreak");
    play(r);
    s(r).item.code = [1, 1, 2, 3];
    act(r, "p0", { type: "guess", digits: [1, 2, 1, 1], attempt: 0 });
    expect(s(r).players.p0.guesses[0]).toMatchObject({
      exact: 1,
      misplaced: 2,
    });
    expect(view(r).code).toEqual([]);
    expect(view(r, "p1").me!.guesses).toEqual([]);
    expect(() =>
      act(r, "p0", { type: "guess", digits: [1, 1, 2, 3], attempt: 0 }),
    ).toThrow(/earlier/);
    act(r, "p0", { type: "guess", digits: [1, 1, 2, 3], attempt: 1 });
    act(r, "p0", { type: "advance" });
    expect(s(r).scores.p0).toBe(200);
  });
  it("keeps sort answers private, validates permutations and rewards correctly ordered pairs", () => {
    for (const q of SORTS)
      expect(new Set(q.items.map((x) => x[1])).size).toBe(q.items.length);
    const r = room("quicksort");
    play(r);
    expect(view(r).sortAnswer).toEqual([]);
    expect(view(r).items.every((x) => !("value" in x))).toBe(true);
    expect(() =>
      act(r, "p0", {
        type: "order",
        order: s(r).item.sortAnswer.map(() => "bad"),
      }),
    ).toThrow(/exactly/);
    act(r, "p0", { type: "order", order: s(r).item.sortAnswer, final: true });
    act(r, "p1", {
      type: "order",
      order: [...s(r).item.sortAnswer].reverse(),
      final: true,
    });
    expect(s(r).scores.p0).toBe(145);
    expect(s(r).scores.p1).toBe(0);
  });
  it("requires watching before pattern input, shifts animation on pause, and limits lives", () => {
    const r = room("patternpanic");
    play(r);
    expect(view(r).me!.sequence).toEqual([]);
    act(r, "p0", { type: "watch", level: 1 });
    expect(view(r).me!.sequence).toHaveLength(1);
    expect(view(r, "p1").me!.sequence).toEqual([]);
    expect(() =>
      act(r, "p0", {
        type: "pattern",
        level: 1,
        values: [s(r).item.sequence[0]],
      }),
    ).toThrow(/Watch/);
    const before = s(r).players.p0.watchAt!;
    act(r, "p0", { type: "pause" });
    r.tick(5000);
    act(r, "p0", { type: "resume" });
    expect(s(r).players.p0.watchAt).toBe(before + 5000);
    r.tick(1450);
    act(r, "p0", {
      type: "pattern",
      level: 1,
      values: [s(r).item.sequence[0]],
    });
    expect(s(r).players.p0.best).toBe(1);
    for (let i = 0; i < 2; i++) {
      act(r, "p0", { type: "watch", level: 2 });
      r.tick(2100);
      act(r, "p0", {
        type: "pattern",
        level: 2,
        values: [(s(r).item.sequence[0] + 1) % 4, 0],
      });
    }
    expect(s(r).players.p0.done).toBe(true);
    act(r, "p0", { type: "advance" });
    expect(s(r).scores.p0).toBe(10);
  });
});
describe("Arcade and risk games", () => {
  it("accepts only one tap per target with a short previous-frame grace", () => {
    const r = room("taptarget");
    play(r);
    const frame = s(r).item.tap[0];
    act(r, "p0", {
      type: "tap",
      index: 0,
      cell: frame.cells.indexOf(frame.target),
    });
    expect(s(r).players.p0.tapPoints).toBe(110);
    expect(() => act(r, "p0", { type: "tap", index: 0, cell: 0 })).toThrow(
      /One tap/,
    );
    r.tick(2300);
    act(r, "p1", {
      type: "tap",
      index: 0,
      cell: frame.cells.indexOf(frame.target),
    });
    expect(s(r).players.p1.tapPoints).toBe(100);
    r.tick(701);
    expect(() => act(r, "p1", { type: "tap", index: 0, cell: 0 })).toThrow(
      /changed/,
    );
  });
  it("deals more targets when the host adds time", () => {
    const r = room("taptarget");
    play(r);
    const before = s(r).item.tap.length;
    act(r, "p0", { type: "addTime", seconds: 15 });
    expect(s(r).item.tap.length).toBeGreaterThanOrEqual(
      Math.ceil(s(r).timer.total! / 2200) + 1,
    );
    expect(s(r).item.tap.length).toBeGreaterThan(before);
    r.tick(30000 + 1000);
    const index = Math.floor((r.clock.now - s(r).startedAt) / 2200);
    const frame = s(r).item.tap[index];
    act(r, "p1", { type: "tap", index, cell: frame.cells.indexOf(frame.target) });
    expect(s(r).players.p1.tapPoints).toBeGreaterThanOrEqual(100);
  });
  it("keeps trivia truth private and makes bank versus risk meaningful", () => {
    const r = room("riskit");
    play(r);
    expect(view(r).me!.riskQuestion).not.toHaveProperty("correct");
    expect(view(r, "display").me).toBeNull();
    for (const who of ["p0", "p1"])
      act(r, who, {
        type: "riskVote",
        question: 0,
        choice: s(r).item.risk[0].correct,
      });
    expect(() =>
      act(r, "p0", { type: "riskVote", question: 0, choice: 0 }),
    ).toThrow(/locked/);
    act(r, "p0", { type: "bank", question: 0 });
    act(r, "p1", { type: "risk", question: 0 });
    act(r, "p1", {
      type: "riskVote",
      question: 1,
      choice: (s(r).item.risk[1].correct + 1) % 4,
    });
    expect(s(r).scores).toEqual({ p0: 10, p1: 0 });
  });
  it("discards unbanked winnings at deadline", () => {
    const r = room("riskit");
    play(r);
    act(r, "p0", {
      type: "riskVote",
      question: 0,
      choice: s(r).item.risk[0].correct,
    });
    r.tick(30000);
    expect(s(r).scores.p0).toBe(0);
  });
});

describe("Shared arcade edge cases", () => {
  it("keeps solved speed points stable when another player pauses", () => {
    const r = room("codebreak");
    play(r);
    r.tick(15000);
    act(r, "p0", { type: "guess", digits: s(r).item.code, attempt: 0 });
    act(r, "p0", { type: "pause" });
    r.tick(20000);
    act(r, "p0", { type: "resume" });
    act(r, "p0", { type: "advance" });
    expect(s(r).scores.p0).toBe(200);
  });
  it("supports late joiners, removal, automatic reveals and trophies exactly once", () => {
    const r = room("tiletangle", { autoNext: true });
    play(r);
    const late = {
      id: "late",
      name: "Late",
      avatar: "🎮",
      color: "#ffffff",
      tokenHash: "late",
    };
    // Joining the hub never changes this round's frozen participant list.
    r.hub.players.push({ ...r.hub.players[1], ...late });
    expect(view(r, "late").me).toBeNull();
    expect(() => act(r, "late", { type: "finish" })).toThrow(/next round/);
    act(r, "p0", { type: "advance" });
    expect(s(r).phase).toBe("reveal");
    r.tick(15000);
    expect(s(r).phase).toBe("ready");
    expect(s(r).participants).toContain("late");
    r.act("p0", { type: "removePlayer", playerId: "p1" });
    expect(s(r).players.p1).toBeUndefined();
    s(r).scores = { p0: 5, late: 5 };
    r.act("p0", { type: "endGame" });
    expect(r.hub.players.map((x) => x.trophies)).toEqual([1, 1]);
    r.tick(10000);
    expect(r.hub.players.map((x) => x.trophies)).toEqual([1, 1]);
  });
});
describe("Arcade TV race board", () => {
  it("shows live counts without leaking words or guesses", () => {
    const r = room("wordrush");
    play(r);
    const word = Object.entries(s(r).item.solutions)[0];
    act(r, "p1", { type: "word", path: word[1] });
    const tv = view(r, "display");
    const row = tv.progress.find((p) => p.id === "p1")!;
    expect(row.label).toBe("1 word");
    expect(row.frac).toBe(1);
    expect(JSON.stringify(tv.progress)).not.toContain(word[0]);
    expect(tv.progress.find((p) => p.id === "p0")!.label).toBe("0 words");
  });
  it("codebreak progress reports guess counts, never digits", () => {
    const r = room("codebreak");
    play(r);
    act(r, "p1", { type: "guess", attempt: 0, digits: s(r).item.code.map(() => 1) });
    const row = view(r, "display").progress.find((p) => p.id === "p1")!;
    expect(row.label).toMatch(/^(1 guess|Cracked in 1 guess)$/);
    expect(row).not.toHaveProperty("digits");
  });
  it("is empty outside play", () => {
    const r = room("quicksort");
    expect(view(r, "display").progress).toEqual([]);
  });
});
describe("Background autosaves", () => {
  it("drops a stale draft quietly but still rejects a stale final submit", () => {
    const r = room("quicksort");
    play(r);
    const stale = s(r).phaseId - 1;
    const order = s(r).item.sortItems.map((x) => x.id);
    expect(() =>
      r.game("p1", { type: "order", order, revision: 1, phaseId: stale }),
    ).not.toThrow();
    expect(() =>
      r.game("p1", { type: "order", order, revision: 1, final: true, phaseId: stale }),
    ).toThrow(/moved on/);
  });
});
