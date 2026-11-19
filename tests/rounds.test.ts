import { describe, expect, it } from "vitest";
import { makeRoom, type TestRoom } from "./helpers";
import { applyHubAction } from "@/lib/hub/engine";
import type { RoundId, RoundView, State } from "@/games/rounds/module";
import { QUESTIONS, WORDS, NUMBERS } from "@/games/rounds/content";
import { PACKS, QUESTION_COUNTS } from "@/games/rounds/packs";
const state = (r: TestRoom) => r.state<State>();
function room(id: RoundId) {
  const r = makeRoom(4, (h) => {
    h.selectedGame = id;
    h.gameSettings[id] = {
      rounds: 5,
      seconds: 35,
      packs: ["general"],
      speed: true,
      autoNext: false,
      readySeconds: 3,
      revealSeconds: 7,
    };
  });
  r.act("p0", { type: "startGame" });
  if (id === "trivia") r.tick(3000);
  return r;
}
const act = (r: TestRoom, id: string, a: object) =>
  r.game(id, { ...a, phaseId: state(r).phaseId });
const advance = (r: TestRoom) => act(r, "p0", { type: "advance" });
describe("Bluffinitions", () => {
  it("keeps the truth and authors secret, combines duplicates, and scores fooled voters", () => {
    const r = room("bluff");
    state(r).item.answer = "A brass fitting used in a clock.";
    for (const [i, text] of [
      "A fish that lives in trees.",
      "a fish that lives in trees!",
      "A tiny hat.",
      "A musical dog.",
    ].entries())
      act(r, `p${i}`, { type: "answer", text });
    expect(state(r).phase).toBe("vote");
    const options = state(r).options;
    const fake = options.find((o) => o.owners.includes("p0"))!;
    const truth = options.find((o) => o.truth)!;
    expect(fake.owners).toEqual(["p0", "p1"]);
    for (const who of ["display", "p2"]) {
      const v = r.view(who).game!.view as RoundView;
      expect(v.answer).toBeNull();
      expect(
        v.options.every(
          (o) =>
            !JSON.stringify(o).includes("fake:") &&
            !JSON.stringify(o).includes('"id":"truth"'),
        ),
      ).toBe(true);
      expect(
        v.options.every((o) => o.truth === null && o.owners.length === 0),
      ).toBe(true);
    }
    expect(() => act(r, "p0", { type: "vote", choice: fake.id })).toThrow(
      /someone else's/,
    );
    act(r, "p0", { type: "vote", choice: truth.id });
    act(r, "p1", { type: "vote", choice: truth.id });
    act(r, "p2", { type: "vote", choice: fake.id });
    act(r, "p3", { type: "vote", choice: fake.id });
    expect(state(r).scores).toEqual({ p0: 4, p1: 4, p2: 0, p3: 0 });
    const scores = { ...state(r).scores };
    advance(r);
    expect(state(r).scores).toEqual(scores);
  });
  it("credits a writer who already knows the meaning without leaking that during writing", () => {
    const r = room("bluff");
    const truth = String(state(r).item.answer);
    act(r, "p0", { type: "answer", text: truth });
    expect((r.view("p0").game!.view as RoundView).answer).toBeNull();
    advance(r);
    expect(state(r).phase).toBe("reveal");
    expect(state(r).scores.p0).toBe(2);
  });
});
describe("Trivia Night", () => {
  it("locks answers, rewards speed, and never exposes correctness before the reveal", () => {
    const r = room("trivia");
    const correct = state(r).options.find((o) => o.truth)!;
    act(r, "p0", { type: "vote", choice: correct.id });
    expect(state(r).scores.p0).toBe(0);
    expect(
      (r.view("p0").game!.view as RoundView).options.every(
        (o) => o.truth === null,
      ),
    ).toBe(true);
    expect(() => act(r, "p0", { type: "vote", choice: correct.id })).toThrow(
      /locked/,
    );
    r.tick(10000);
    act(r, "p1", { type: "vote", choice: correct.id });
    r.tick(30000);
    expect(state(r).phase).toBe("reveal");
    expect(state(r).scores.p0).toBeGreaterThan(state(r).scores.p1);
    expect(state(r).scores.p1).toBeGreaterThanOrEqual(100);
  });
  it("scores speed from when the tap arrived, not when a busy room saved it", () => {
    const r = room("trivia");
    const correct = state(r).options.find((o) => o.truth)!;
    const arrived = r.clock.now;
    r.clock.now += 2000; // two seconds of write retries
    applyHubAction(
      r.hub,
      { kind: "player", id: "p1" },
      { type: "game", action: { type: "vote", choice: correct.id, phaseId: state(r).phaseId } },
      { now: r.clock.now, presence: r.present(), receivedAt: arrived },
    );
    expect(state(r).earned.p1).toBe(200);
  });
  it("holds answers while the host has paused the question", () => {
    const r = room("trivia");
    const correct = state(r).options.find((o) => o.truth)!;
    act(r, "p0", { type: "pause" });
    expect(() => act(r, "p1", { type: "vote", choice: correct.id })).toThrow(/paused/);
    act(r, "p0", { type: "resume" });
    act(r, "p1", { type: "vote", choice: correct.id });
    expect(state(r).choices.p1).toBe(correct.id);
  });
  it("plays five rounds through the hub and awards exactly one trophy", () => {
    const r = room("trivia");
    for (let n = 0; n < 5; n++) {
      const correct = state(r).options.find((o) => o.truth)!;
      act(r, "p0", { type: "vote", choice: correct.id });
      advance(r);
      advance(r);
      if (n < 4) r.tick(3000);
    }
    expect(state(r).phase).toBe("recap");
    expect(r.hub.players[0].trophies).toBe(1);
    r.tick(1000);
    expect(r.hub.players[0].trophies).toBe(1);
  });
  it("freezes the clock when paused and rejects stale answers and non-host advances", () => {
    const r = room("trivia");
    act(r, "p0", { type: "pause" });
    r.tick(100000);
    expect(state(r).phase).toBe("answer");
    expect(() => advance({ ...r, game: (who, a) => r.game("p1", a) })).toThrow(
      /host/,
    );
    expect(() =>
      r.game("p1", { type: "vote", phaseId: 0, choice: "0" }),
    ).toThrow(/moved/);
    act(r, "p0", { type: "resume" });
    r.tick(36000);
    expect(state(r).phase).toBe("reveal");
  });
  it("has a usable original question bank for every pack", () => {
    for (const pack of PACKS) {
      const qs = QUESTIONS.filter((q) => q.pack === pack.id);
      expect(qs.length).toBe(QUESTION_COUNTS[pack.id]);
      expect(qs.length).toBeGreaterThanOrEqual(
        pack.id === "general" ? 100 : 40,
      );
      for (const q of qs) {
        expect(new Set(q.options).size).toBe(4);
        expect(q.options[q.correct]).toBeTruthy();
        expect(q.explanation).toBeTruthy();
      }
    }
    expect(new Set(QUESTIONS.map((q) => q.prompt)).size).toBe(QUESTIONS.length);
    expect(WORDS.length).toBeGreaterThanOrEqual(60);
    expect(NUMBERS.length).toBeGreaterThanOrEqual(60);
    expect(new Set(WORDS.map((w) => w[0])).size).toBe(WORDS.length);
    expect(new Set(NUMBERS.map((q) => q.prompt)).size).toBe(NUMBERS.length);
    expect(
      NUMBERS.every((q) => Number.isFinite(q.answer) && q.answer >= 0),
    ).toBe(true);
  });
});
describe("Close Call", () => {
  it("groups identical estimates, pays closest without going over, and rejects overspending", () => {
    const r = room("closecall");
    state(r).item.answer = 100;
    [90, 90, 110, 50].forEach((n, i) =>
      act(r, `p${i}`, { type: "answer", text: String(n) }),
    );
    expect(state(r).phase).toBe("bet");
    const o = state(r).options.find((o) => o.number === 90)!;
    expect(o.owners).toEqual(["p0", "p1"]);
    expect(() =>
      act(r, "p0", { type: "bet", bets: [{ option: o.id, stake: 3 }] }),
    ).toThrow(/two chips/);
    for (let i = 0; i < 4; i++)
      act(r, `p${i}`, { type: "bet", bets: [{ option: o.id, stake: 2 }] });
    expect(state(r).phase).toBe("reveal");
    expect(state(r).winningOption).toBe(o.id);
    expect(state(r).scores.p0).toBe(2 * o.odds!);
  });
  it("lets the floor win when every estimate is too high", () => {
    const r = room("closecall");
    state(r).item.answer = 1;
    for (let i = 0; i < 4; i++)
      act(r, `p${i}`, { type: "answer", text: "100" });
    act(r, "p0", { type: "bet", bets: [{ option: "floor", stake: 2 }] });
    advance(r);
    expect(state(r).winningOption).toBe("floor");
    expect(state(r).scores.p0).toBe(12);
  });
  it("validates numeric input and keeps other guesses hidden until betting", () => {
    const r = room("closecall");
    for (const text of ["NaN", "Infinity", "-1", "1e99", "abc"])
      expect(() => act(r, "p0", { type: "answer", text })).toThrow(/number/);
    act(r, "p0", { type: "answer", text: "123.5" });
    expect(JSON.stringify(r.view("p1"))).not.toContain("123.5");
  });
  it("accepts estimates typed with thousands separators", () => {
    const r = room("closecall");
    act(r, "p0", { type: "answer", text: "1,500" });
    act(r, "p1", { type: "answer", text: "2 000 000" });
    expect(state(r).submissions.p0).toBe("1500");
    expect(state(r).submissions.p1).toBe("2000000");
  });
  it("hides betsBy during betting and exposes all players' bets in RoundView on reveal", () => {
    const r = room("closecall");
    state(r).item.answer = 100;
    [50, 90, 110, 120].forEach((n, i) =>
      act(r, `p${i}`, { type: "answer", text: String(n) }),
    );
    expect(state(r).phase).toBe("bet");
    const opt50 = state(r).options.find((o) => o.number === 50)!;
    const opt90 = state(r).options.find((o) => o.number === 90)!;

    act(r, "p0", {
      type: "bet",
      bets: [
        { option: opt50.id, stake: 1 },
        { option: opt90.id, stake: 1 },
      ],
    });
    // Still in bet phase: betsBy must remain hidden from both TV and other phones.
    expect((r.view("display").game!.view as RoundView).betsBy).toBeNull();
    expect((r.view("p1").game!.view as RoundView).betsBy).toBeNull();
    expect((r.view("p0").game!.view as RoundView).me?.bets).toEqual([
      { option: opt50.id, stake: 1 },
      { option: opt90.id, stake: 1 },
    ]);

    act(r, "p1", { type: "bet", bets: [{ option: opt90.id, stake: 2 }] });
    advance(r);
    expect(state(r).phase).toBe("reveal");

    for (const viewer of ["display", "p0", "p2"]) {
      const v = r.view(viewer).game!.view as RoundView;
      expect(v.betsBy).toEqual({
        p0: [
          { option: opt50.id, stake: 1 },
          { option: opt90.id, stake: 1 },
        ],
        p1: [{ option: opt90.id, stake: 2 }],
      });
    }

    // Bluff and Trivia never populate betsBy.
    const trivia = room("trivia");
    advance(trivia);
    expect(state(trivia).phase).toBe("reveal");
    expect((trivia.view("p0").game!.view as RoundView).betsBy).toBeNull();

    const bluff = room("bluff");
    state(bluff).item.answer = "A real dictionary meaning.";
    act(bluff, "p0", { type: "answer", text: "A clever fake meaning." });
    act(bluff, "p1", { type: "answer", text: "Another fake meaning." });
    advance(bluff);
    expect(state(bluff).phase).toBe("vote");
    advance(bluff);
    expect(state(bluff).phase).toBe("reveal");
    expect((bluff.view("p0").game!.view as RoundView).betsBy).toBeNull();
  });
});

describe("Trivia countdown and automatic pace", () => {
  function automatic() {
    const r = makeRoom(4, (h) => {
      h.selectedGame = "trivia";
    });
    r.act("p0", { type: "startGame" });
    return r;
  }
  it("hides all question content during the first countdown and starts the answer clock afterward", () => {
    const r = automatic();
    expect(state(r).phase).toBe("ready");
    for (const viewer of ["display", "p0", "p1"]) {
      const v = r.view(viewer).game!.view as RoundView;
      expect(v.prompt).toBe("");
      expect(v.options).toEqual([]);
      expect(v.answer).toBeNull();
      expect(JSON.stringify(v)).not.toContain(state(r).item.prompt);
    }
    expect(() => act(r, "p0", { type: "vote", choice: "0" })).toThrow(
      /available/,
    );
    expect(() => advance(r)).toThrow(/countdown/);
    r.tick(2999);
    expect(state(r).phase).toBe("ready");
    r.tick(1);
    expect(state(r).phase).toBe("answer");
    expect(state(r).timer.endsAt).toBe(r.clock.now + 25000);
    const correct = state(r).options.find((o) => o.truth)!;
    act(r, "p0", { type: "vote", choice: correct.id });
    expect(state(r).earned.p0).toBe(200);
  });
  it("shows the answer for seven seconds, then counts down before each next question and ends at recap", () => {
    const r = automatic();
    for (let round = 1; round <= 5; round++) {
      r.tick(3000);
      expect(state(r).phase).toBe("answer");
      const correct = state(r).options.find((o) => o.truth)!;
      for (let i = 0; i < 4; i++)
        act(r, `p${i}`, { type: "vote", choice: correct.id });
      expect(state(r).phase).toBe("reveal");
      expect(state(r).round).toBe(round);
      const scores = { ...state(r).scores };
      r.tick(6999);
      expect(state(r).phase).toBe("reveal");
      r.tick(1);
      expect(state(r).phase).toBe(round === 5 ? "recap" : "ready");
      expect(state(r).scores).toEqual(scores);
    }
    expect(r.hub.players.every((p) => p.trophies === 1)).toBe(true);
  });
  it("rejects answers after the server deadline even before the next polling request", () => {
    const r = automatic();
    r.tick(3000);
    const correct = state(r).options.find((o) => o.truth)!;
    r.clock.now = state(r).timer.endsAt!;
    expect(() => act(r, "p0", { type: "vote", choice: correct.id })).toThrow(
      /Time is up/,
    );
    expect(state(r).earned.p0).toBeUndefined();
    r.tick(0);
    expect(state(r).phase).toBe("reveal");
  });
  it("supports custom timings, paused reveals, stale votes, and manual pace", () => {
    const r = makeRoom(4, (h) => {
      h.selectedGame = "trivia";
    });
    r.act("p0", {
      type: "gameSettings",
      patch: { readySeconds: 5, revealSeconds: 10, seconds: 45 },
    });
    r.act("p0", { type: "startGame" });
    r.tick(5000);
    const previous = state(r).phaseId;
    advance(r);
    expect(state(r).phase).toBe("reveal");
    act(r, "p0", { type: "pause" });
    r.tick(60000);
    expect(state(r).phase).toBe("reveal");
    act(r, "p0", { type: "resume" });
    r.tick(10000);
    expect(state(r).phase).toBe("ready");
    expect(() =>
      r.game("p1", { type: "vote", phaseId: previous, choice: "0" }),
    ).toThrow(/moved/);
    act(r, "p0", { type: "pause" });
    r.tick(60000);
    expect(state(r).phase).toBe("ready");
    act(r, "p0", { type: "resume" });
    r.tick(5000);
    expect(state(r).timer.total).toBe(45000);
    const manual = room("trivia");
    advance(manual);
    manual.tick(60000);
    expect(state(manual).phase).toBe("reveal");
    advance(manual);
    expect(state(manual).phase).toBe("ready");
  });
});

describe("round upkeep", () => {
  it("only carries the questions the game will ask", () => {
    const r = room("trivia");
    expect(state(r).deck).toHaveLength(4); // five rounds, one on screen
  });
  it("accepts an answer that arrived before the deadline but saved after it", () => {
    const r = room("trivia");
    const correct = state(r).options.find((o) => o.truth)!;
    const endsAt = state(r).timer.endsAt!;
    r.clock.now = endsAt + 200;
    applyHubAction(
      r.hub,
      { kind: "player", id: "p1" },
      { type: "game", action: { type: "vote", choice: correct.id, phaseId: state(r).phaseId } },
      { now: r.clock.now, presence: r.present(), receivedAt: endsAt - 300 },
    );
    expect(state(r).choices.p1).toBe(correct.id);
  });
});
