// @vitest-environment happy-dom
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { PhoneRecap } from "@/components/recap";
import { DoodlePhone } from "@/games/doodle/screens";
import type { DoodleView, State as DoodleState } from "@/games/doodle/module";
import { ThinkPhone } from "@/games/thinkalike/screens";
import type { ThinkView, State as ThinkState } from "@/games/thinkalike/module";
import { RoundPhone } from "@/games/rounds/screens";
import type { RoundId, RoundView, State as RoundState } from "@/games/rounds/module";
import { TwoTruthsPhone } from "@/games/twotruths/screens";
import type { TwoTruthsView, State as TwoTruthsState } from "@/games/twotruths/module";
import { ArcadePhone } from "@/games/arcade/screens";
import type { ArcadeId, ArcadeView, State as ArcadeState } from "@/games/arcade/module";
import { makeRoom, type TestRoom } from "./helpers";

let root: Root;
let container: HTMLDivElement;

beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
});

afterEach(async () => {
  await act(async () => root.unmount());
  container.remove();
  vi.unstubAllGlobals();
});

function gameAct(r: TestRoom, who: string, action: object) {
  r.game(who, { ...action, phaseId: r.state<{ phaseId: number }>().phaseId });
}

const sketch = [
  {
    color: "#20242f",
    width: 5,
    points: [
      [0.1, 0.1],
      [0.8, 0.8],
    ],
  },
];

describe("Phase 2A Item 1: DoodlePhone native replay and chain-tabbed recap", () => {
  function playDoodleToReplay(noTv: boolean) {
    const r = makeRoom(3, (h) => {
      h.selectedGame = "doodle";
      h.noTv = noTv;
    });
    r.act("p0", { type: "startGame" });
    const s = r.state<DoodleState>();
    for (const id of [...s.players]) gameAct(r, id, { type: "draw", strokes: sketch });
    for (const id of [...s.players]) gameAct(r, id, { type: "guess", text: `Guess from ${id}` });
    expect(s.phase).toBe("replay");
    return r;
  }

  it("renders Frame + earlier history natively in DoodlePhone during replay even in TV rooms", async () => {
    const r = playDoodleToReplay(false);
    const s = r.state<DoodleState>();
    const originalPrompt = s.chains[0].entries[0].text!;

    // Advance to frame 3 (word -> draw -> guess) so both current frame and history exist.
    gameAct(r, "p0", { type: "advance" });
    gameAct(r, "p0", { type: "advance" });
    expect(s.replayEntry).toBe(2);

    const hub = r.view("p1");
    const view = hub.game!.view as DoodleView;
    expect(view.allChains).toBeNull();
    expect(view.chain!.entries).toHaveLength(3);

    await act(async () =>
      root.render(
        createElement(DoodlePhone, {
          hub,
          game: view,
          sendGame: async () => true,
          seconds: null,
        }),
      ),
    );

    expect(container.textContent).not.toContain("The replay is on");
    expect(container.textContent).toContain("Which became…");
    expect(container.textContent).toContain(s.chains[0].entries[2].text!);
    expect(container.textContent).toContain("Earlier in this chain");
    expect(container.textContent).toContain(originalPrompt);
    expect(container.textContent).toContain("Frame 3 of 3");
  });

  it("renders chain-tabbed recap in TV rooms via read-only GET, shows loading state, and caches visited chains", async () => {
    const r = playDoodleToReplay(false);
    const s = r.state<DoodleState>();
    for (let i = 0; i < 20 && s.phase !== "recap"; i++) gameAct(r, "p0", { type: "advance" });
    expect(s.phase).toBe("recap");

    const hub = r.view("p1");
    const view = hub.game!.view as DoodleView;
    expect(view.allChains).toBeNull();
    expect(view.chain).toBeNull();
    expect(view.chainCount).toBe(3);
    expect(view.chainOwners).toEqual(s.chains.map((c) => c.owner));

    const pending: Array<{ index: number; resolve: (res: Response) => void }> = [];
    const fetchMock = vi.fn((url: string | URL) => {
      const parsed = new URL(String(url), "http://localhost");
      const index = Number(parsed.searchParams.get("i"));
      return new Promise<Response>((resolve) => {
        pending.push({ index, resolve });
      });
    });
    vi.stubGlobal("fetch", fetchMock);

    const sends = vi.fn(async () => true);

    await act(async () =>
      root.render(
        createElement(DoodlePhone, {
          hub,
          game: view,
          sendGame: sends,
          seconds: null,
          token: "p1-token",
        }),
      ),
    );

    expect(container.textContent).not.toContain("Every chain is on");
    expect(container.textContent).toContain("Loading chain…");
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchMock).toHaveBeenCalledWith(
      `/api/rooms/${hub.code}/chain?i=0`,
      expect.objectContaining({
        headers: { Authorization: "Bearer p1-token" },
        cache: "no-store",
      }),
    );

    // Resolve chain 0 fetch.
    await act(async () => {
      pending.shift()!.resolve(Response.json({ chain: s.chains[0] }));
    });
    expect(container.textContent).not.toContain("Loading chain…");
    expect(container.textContent).toContain(s.chains[0].entries[0].text!);
    const tabs = [...container.querySelectorAll('[role="tab"]')];
    expect(tabs).toHaveLength(3);
    expect(tabs[0].getAttribute("aria-selected")).toBe("true");

    // Click tab 2 -> shows loading state, fetches chain 1 read-only (no sendGame).
    await act(async () => (tabs[1] as HTMLButtonElement).click());
    expect(container.textContent).toContain("Loading chain…");
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(fetchMock).toHaveBeenLastCalledWith(
      `/api/rooms/${hub.code}/chain?i=1`,
      expect.objectContaining({
        headers: { Authorization: "Bearer p1-token" },
      }),
    );

    await act(async () => {
      pending.shift()!.resolve(Response.json({ chain: s.chains[1] }));
    });
    expect(container.textContent).toContain(s.chains[1].entries[0].text!);
    expect(container.querySelectorAll('[role="tab"]')[1].getAttribute("aria-selected")).toBe("true");

    // Switching back to tab 1 serves chain 0 from cache without refetching.
    await act(async () => (container.querySelectorAll('[role="tab"]')[0] as HTMLButtonElement).click());
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(container.textContent).toContain(s.chains[0].entries[0].text!);
    expect(sends).not.toHaveBeenCalled();
  });

  it("switches recap tabs locally without server calls in noTv rooms when allChains is present", async () => {
    const r = playDoodleToReplay(true);
    const s = r.state<DoodleState>();
    for (let i = 0; i < 20 && s.phase !== "recap"; i++) gameAct(r, "p0", { type: "advance" });
    expect(s.phase).toBe("recap");

    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
    const sends = vi.fn(async () => true);
    const hub = r.view("p1");
    const view = hub.game!.view as DoodleView;
    expect(view.allChains).toHaveLength(3);

    await act(async () =>
      root.render(
        createElement(DoodlePhone, {
          hub,
          game: view,
          sendGame: sends,
          seconds: null,
        }),
      ),
    );

    const tabs = [...container.querySelectorAll('[role="tab"]')];
    await act(async () => (tabs[2] as HTMLButtonElement).click());
    expect(sends).not.toHaveBeenCalled();
    expect(fetchMock).not.toHaveBeenCalled();
    expect(container.textContent).toContain(s.chains[2].entries[0].text!);
  });

  it("shows error state on chain fetch failure and retries successfully via Try again", async () => {
    const r = playDoodleToReplay(false);
    const s = r.state<DoodleState>();
    for (let i = 0; i < 20 && s.phase !== "recap"; i++) gameAct(r, "p0", { type: "advance" });
    expect(s.phase).toBe("recap");

    const hub = r.view("p1");
    const view = hub.game!.view as DoodleView;

    let resolveRetry!: (res: Response) => void;
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(Response.json({ error: "Temporary failure" }, { status: 500 }))
      .mockImplementationOnce(
        () =>
          new Promise<Response>((resolve) => {
            resolveRetry = resolve;
          }),
      )
      .mockRejectedValueOnce(new Error("offline"))
      .mockResolvedValueOnce(Response.json({ chain: s.chains[1] }));
    vi.stubGlobal("fetch", fetchMock);
    const sends = vi.fn(async () => true);

    await act(async () =>
      root.render(
        createElement(DoodlePhone, {
          hub,
          game: view,
          sendGame: sends,
          seconds: null,
          token: "p1-token",
        }),
      ),
    );

    expect(container.textContent).not.toContain("Loading chain…");
    expect(container.textContent).toContain("Temporary failure");
    expect(container.textContent).not.toContain(s.chains[0].entries[0].text!);
    const retryBtn = [...container.querySelectorAll("button")].find(
      (b) => b.textContent?.trim() === "Try again",
    );
    expect(retryBtn).toBeDefined();

    // Clicking Try again clears the error, enters loading state, and refetches chain 0.
    await act(async () => retryBtn!.click());
    expect(container.textContent).toContain("Loading chain…");
    expect(container.textContent).not.toContain("Temporary failure");
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(fetchMock).toHaveBeenLastCalledWith(
      `/api/rooms/${hub.code}/chain?i=0`,
      expect.objectContaining({
        headers: { Authorization: "Bearer p1-token" },
        cache: "no-store",
      }),
    );

    await act(async () => {
      resolveRetry(Response.json({ chain: s.chains[0] }));
    });
    expect(container.textContent).not.toContain("Loading chain…");
    expect(container.textContent).not.toContain("Try again");
    expect(container.textContent).toContain(s.chains[0].entries[0].text!);

    // Network rejection on tab 2 shows fallback message and recovers via Try again.
    const tabs = [...container.querySelectorAll('[role="tab"]')];
    await act(async () => (tabs[1] as HTMLButtonElement).click());
    expect(container.textContent).toContain("Couldn't load this chain.");
    const retryBtn2 = [...container.querySelectorAll("button")].find(
      (b) => b.textContent?.trim() === "Try again",
    );
    expect(retryBtn2).toBeDefined();

    await act(async () => retryBtn2!.click());
    expect(fetchMock).toHaveBeenCalledTimes(4);
    expect(fetchMock).toHaveBeenLastCalledWith(
      `/api/rooms/${hub.code}/chain?i=1`,
      expect.objectContaining({
        headers: { Authorization: "Bearer p1-token" },
      }),
    );
    expect(container.textContent).not.toContain("Couldn't load this chain.");
    expect(container.textContent).toContain(s.chains[1].entries[0].text!);
    expect(sends).not.toHaveBeenCalled();
  });
});

describe("Phase 2A Item 2: ThinkPhone reveal & recap parity", () => {
  it("renders answer groups, herd, sheep transfer, and RoundPoints on reveal, plus highlights and disqualified black sheep on recap", async () => {
    const r = makeRoom(4, (h) => {
      h.selectedGame = "thinkalike";
      h.gameSettings.thinkalike = { rounds: 5, seconds: 45, target: 8, sheep: true };
    });
    r.act("p0", { type: "startGame" });
    gameAct(r, "p0", { type: "answer", text: "Pizza" });
    gameAct(r, "p1", { type: "answer", text: "Pizza" });
    gameAct(r, "p2", { type: "answer", text: "Pizza" });
    gameAct(r, "p3", { type: "answer", text: "Sushi" });
    // Now in group phase -> host advances to reveal.
    expect(r.state<ThinkState>().phase).toBe("group");
    gameAct(r, "p0", { type: "advance" });
    expect(r.state<ThinkState>().phase).toBe("reveal");

    const hub = r.view("p3");
    const view = hub.game!.view as ThinkView;
    await act(async () =>
      root.render(
        createElement(ThinkPhone, {
          hub,
          game: view,
          sendGame: async () => true,
          seconds: null,
        }),
      ),
    );

    expect(container.textContent).toContain("The herd says “Pizza”");
    expect(container.textContent).toContain("Pizza");
    expect(container.textContent).toContain("Sushi");
    expect(container.textContent).toContain("×3");
    expect(container.textContent).toContain("Black sheep goes to P3");
    expect(container.textContent).toContain("P0");
    expect(container.textContent).toContain("+1");

    // End into recap where black sheep holder p3 has the highest score (disqualified).
    const s = r.state<ThinkState>();
    s.scores = { p0: 4, p1: 2, p2: 1, p3: 9 };
    s.sheep = "p3";
    r.act("p0", { type: "endGame" });

    // Black sheep holder sees sheep badge (not #1) and highlights from history.
    const recapSheepHub = r.view("p3");
    const recapSheepView = recapSheepHub.game!.view as ThinkView;
    await act(async () =>
      root.render(
        createElement(ThinkPhone, {
          hub: recapSheepHub,
          game: recapSheepView,
          sendGame: async () => true,
          seconds: null,
        }),
      ),
    );
    expect(container.textContent).toContain("The black sheep held you back");
    expect(container.textContent).toContain("Biggest herd");
    expect(container.textContent).toContain("Black sheep at the end");

    const rows = [...container.querySelectorAll('ol[aria-label="Final standings"] li')];
    expect(rows[0].textContent).toContain("🐑");
    expect(rows[0].textContent).toContain("P3");
    expect(rows[1].textContent).toContain("1");
    expect(rows[1].textContent).toContain("P0");
  });
});

describe("Phase 2A Items 3 & 6: RoundPhone reveal parity (Bluff, Trivia, Close Call)", () => {
  function startRound(id: RoundId) {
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

  it("renders Bluffinitions owners, fooled votes/pickedBy, truth badge, RoundPoints, and omits static placeholder explanation", async () => {
    const r = startRound("bluff");
    r.state<RoundState>().item.answer = "A tiny brass clock fitting.";
    gameAct(r, "p0", { type: "answer", text: "A nocturnal tree frog" });
    gameAct(r, "p1", { type: "answer", text: "A woven reed basket" });
    gameAct(r, "p2", { type: "answer", text: "A spiced winter cider" });
    gameAct(r, "p3", { type: "answer", text: "A rusty harbor bell" });
    const opts = r.state<RoundState>().options;
    const truth = opts.find((o) => o.truth)!;
    const p0Fake = opts.find((o) => o.owners.includes("p0"))!;
    gameAct(r, "p0", { type: "vote", choice: truth.id });
    gameAct(r, "p1", { type: "vote", choice: p0Fake.id });
    gameAct(r, "p2", { type: "vote", choice: p0Fake.id });
    gameAct(r, "p3", { type: "vote", choice: truth.id });
    expect(r.state<RoundState>().phase).toBe("reveal");

    const hub = r.view("p1");
    const view = hub.game!.view as RoundView;
    await act(async () =>
      root.render(
        createElement(RoundPhone, {
          hub,
          game: view,
          sendGame: async () => true,
          seconds: null,
        }),
      ),
    );

    expect(container.textContent).not.toContain("The reveal is on");
    expect(container.textContent).not.toContain("An uncommon word, with its real meaning.");
    expect(container.textContent).toContain("✓ REAL DEFINITION");
    expect(container.textContent).toContain("A tiny brass clock fitting.");
    expect(container.textContent).toContain("A nocturnal tree frog");
    expect(container.textContent).toContain("Written by");
    expect(container.textContent).toContain("2 fooled");
    expect(container.textContent).toContain("Fooled");
    expect(container.textContent).toContain("P1");
    expect(container.textContent).toContain("P2");
    expect(container.textContent).toContain("+4");
  });

  it("renders Trivia options, correct badge, pickedBy, g.explanation, and RoundPoints", async () => {
    const r = startRound("trivia");
    const s = r.state<RoundState>();
    const correct = s.options.find((o) => o.truth)!;
    const wrong = s.options.find((o) => !o.truth)!;
    gameAct(r, "p0", { type: "vote", choice: correct.id });
    gameAct(r, "p1", { type: "vote", choice: wrong.id });
    gameAct(r, "p0", { type: "advance" });
    expect(s.phase).toBe("reveal");

    const hub = r.view("p1");
    const view = hub.game!.view as RoundView;
    await act(async () =>
      root.render(
        createElement(RoundPhone, {
          hub,
          game: view,
          sendGame: async () => true,
          seconds: null,
        }),
      ),
    );

    expect(container.textContent).toContain("✓ CORRECT");
    expect(container.textContent).toContain(s.item.explanation);
    expect(container.textContent).toContain("Picked by");
    expect(container.textContent).toContain("P0");
    expect(container.textContent).toContain("P1");
    expect(container.textContent).toContain(`+${s.gains.p0}`);
  });

  it("renders Close Call estimates, winning badge, betsBy with stakes, and RoundPoints", async () => {
    const r = startRound("closecall");
    const s = r.state<RoundState>();
    s.item.answer = 100;
    [50, 90, 110, 120].forEach((n, i) =>
      gameAct(r, `p${i}`, { type: "answer", text: String(n) }),
    );
    const opt50 = s.options.find((o) => o.number === 50)!;
    const opt90 = s.options.find((o) => o.number === 90)!;
    gameAct(r, "p0", {
      type: "bet",
      bets: [
        { option: opt50.id, stake: 1 },
        { option: opt90.id, stake: 1 },
      ],
    });
    gameAct(r, "p1", { type: "bet", bets: [{ option: opt90.id, stake: 2 }] });
    gameAct(r, "p0", { type: "advance" });
    expect(s.phase).toBe("reveal");

    const hub = r.view("p2");
    const view = hub.game!.view as RoundView;
    await act(async () =>
      root.render(
        createElement(RoundPhone, {
          hub,
          game: view,
          sendGame: async () => true,
          seconds: null,
        }),
      ),
    );

    expect(container.textContent).toContain("✓ WINNING ESTIMATE");
    expect(container.textContent).toContain("Bet by");
    expect(container.textContent).toContain("×2");
    expect(container.textContent).toContain("×1");
    expect(container.textContent).toContain("P0");
    expect(container.textContent).toContain("P1");
    expect(container.textContent).toContain(`+${s.gains.p1}`);
  });

  it("shows no 'Bet by' in Close Call RoundPhone during the bet phase even if betsBy is populated", async () => {
    const r = startRound("closecall");
    const s = r.state<RoundState>();
    s.item.answer = 100;
    [50, 90, 110, 120].forEach((n, i) =>
      gameAct(r, `p${i}`, { type: "answer", text: String(n) }),
    );
    expect(s.phase).toBe("bet");
    const opt50 = s.options.find((o) => o.number === 50)!;
    gameAct(r, "p0", { type: "bet", bets: [{ option: opt50.id, stake: 2 }] });

    const hub = r.view("p1");
    const view = hub.game!.view as RoundView;
    expect(view.betsBy).toBeNull();
    // Inject reveal-only data while phase is still "bet" to verify the component branch itself hides it.
    const leakedView: RoundView = {
      ...view,
      betsBy: { p0: [{ option: opt50.id, stake: 2 }] },
    };
    await act(async () =>
      root.render(
        createElement(RoundPhone, {
          hub,
          game: leakedView,
          sendGame: async () => true,
          seconds: 20,
        }),
      ),
    );

    expect(container.textContent).not.toContain("Bet by");
    expect(container.textContent).not.toContain("×2");
  });

  it("shows 'Round reveal' instead of 'No points this round' to players sitting out the round", async () => {
    const r = startRound("trivia");
    const s = r.state<RoundState>();
    const correct = s.options.find((o) => o.truth)!;
    gameAct(r, "p0", { type: "vote", choice: correct.id });
    gameAct(r, "p0", { type: "advance" });
    expect(s.phase).toBe("reveal");

    const hub = r.view("p1");
    const baseView = hub.game!.view as RoundView;
    const spectatorView: RoundView = {
      ...baseView,
      me: baseView.me ? { ...baseView.me, canPlay: false, gained: 0 } : null,
    };

    await act(async () =>
      root.render(
        createElement(RoundPhone, {
          hub,
          game: spectatorView,
          sendGame: async () => true,
          seconds: null,
        }),
      ),
    );

    expect(container.textContent).toContain("Round reveal");
    expect(container.textContent).not.toContain("No points this round");
  });
});

describe("Phase 2A Item 4: TwoTruthsPhone reveal & recap parity", () => {
  it("renders all 3 statements, LIE badge, votesBy, and RoundPoints on reveal", async () => {
    const r = makeRoom(4, (h) => {
      h.selectedGame = "twotruths";
    });
    r.act("p0", { type: "startGame" });
    for (const id of ["p0", "p1", "p2", "p3"]) {
      gameAct(r, id, {
        type: "write",
        statements: [`Truth 1 by ${id}`, `Truth 2 by ${id}`, `Lie by ${id}`],
        lie: 2,
      });
    }
    const s = r.state<TwoTruthsState>();
    expect(s.phase).toBe("guess");
    const authorId = s.order[s.turn];
    const lieShown = s.shown.indexOf(2);
    const truthShown = [0, 1, 2].find((i) => i !== lieShown)!;
    const voters = ["p0", "p1", "p2", "p3"].filter((id) => id !== authorId);
    gameAct(r, voters[0], { type: "vote", choice: lieShown });
    gameAct(r, voters[1], { type: "vote", choice: truthShown });
    gameAct(r, voters[2], { type: "vote", choice: truthShown });
    expect(s.phase).toBe("reveal");

    const hub = r.view(voters[1]);
    const view = hub.game!.view as TwoTruthsView;
    await act(async () =>
      root.render(
        createElement(TwoTruthsPhone, {
          hub,
          game: view,
          sendGame: async () => true,
          seconds: null,
        }),
      ),
    );

    expect(container.textContent).toContain(`Truth 1 by ${authorId}`);
    expect(container.textContent).toContain(`Truth 2 by ${authorId}`);
    expect(container.textContent).toContain(`Lie by ${authorId}`);
    expect(container.textContent).toContain("LIE");
    expect(container.textContent).toContain("Picked by");
    expect(container.textContent).toContain(voters[0].toUpperCase());
    expect(container.textContent).toContain("+2");
    expect(container.textContent).toContain("+1");
  });

  it("shows no 'LIE' text and no 'Picked by' during the guess phase even if lie and votesBy are populated", async () => {
    const r = makeRoom(4, (h) => {
      h.selectedGame = "twotruths";
    });
    r.act("p0", { type: "startGame" });
    for (const id of ["p0", "p1", "p2", "p3"]) {
      gameAct(r, id, {
        type: "write",
        statements: [`Fact one by ${id}`, `Fact two by ${id}`, `Tall tale by ${id}`],
        lie: 2,
      });
    }
    const s = r.state<TwoTruthsState>();
    expect(s.phase).toBe("guess");
    const authorId = s.order[s.turn];
    const voters = ["p0", "p1", "p2", "p3"].filter((id) => id !== authorId);
    gameAct(r, voters[0], { type: "vote", choice: 0 });

    const hub = r.view(voters[1]);
    const view = hub.game!.view as TwoTruthsView;
    expect(view.lie).toBeNull();
    expect(view.votesBy).toBeNull();
    // Inject reveal-only data while phase is still "guess" to verify the component branch itself hides it.
    const leakedView: TwoTruthsView = {
      ...view,
      lie: 0,
      votesBy: { [voters[0]]: 0 },
    };
    await act(async () =>
      root.render(
        createElement(TwoTruthsPhone, {
          hub,
          game: leakedView,
          sendGame: async () => true,
          seconds: 25,
        }),
      ),
    );

    expect(container.textContent).not.toContain("LIE");
    expect(container.textContent).not.toContain("Picked by");
  });
});

describe("Phase 2A Item 5: ArcadePhone reveal parity", () => {
  function startArcadeToReveal(id: ArcadeId) {
    const r = makeRoom(3, (h) => {
      h.selectedGame = id;
    });
    r.act("p0", { type: "startGame" });
    // Advance past ready (and study for memorydash) into play, then reveal.
    r.tick(10_000);
    if (r.state<ArcadeState>().phase === "study") r.tick(20_000);
    expect(r.state<ArcadeState>().phase).toBe("play");
    gameAct(r, "p0", { type: "advance" });
    if (r.state<ArcadeState>().phase === "judge") gameAct(r, "p0", { type: "advance" });
    expect(r.state<ArcadeState>().phase).toBe("reveal");
    return r;
  }

  it("surfaces codebreak secret code, round results, and Total so far leaderboard on ArcadePhone", async () => {
    const r = startArcadeToReveal("codebreak");
    const hub = r.view("p1");
    const view = hub.game!.view as ArcadeView;
    await act(async () =>
      root.render(
        createElement(ArcadePhone, {
          hub,
          game: view,
          sendGame: async () => true,
          seconds: null,
        }),
      ),
    );

    expect(container.textContent).toContain(`The code was ${view.code.join(" · ")}`);
    expect(container.textContent).toContain("Total so far");
    expect(container.textContent).toContain("P0");
    expect(container.textContent).toContain("P1");
    expect(container.textContent).toContain("P2");
  });

  it("shows no 'Secret code' in codebreak ArcadePhone during the play phase even if code is populated", async () => {
    const r = makeRoom(3, (h) => {
      h.selectedGame = "codebreak";
    });
    r.act("p0", { type: "startGame" });
    r.tick(10_000);
    expect(r.state<ArcadeState>().phase).toBe("play");

    const hub = r.view("p1");
    const view = hub.game!.view as ArcadeView;
    expect(view.code).toEqual([]);
    // Inject reveal-only code while phase is still "play" to verify the component branch itself hides it.
    const leakedView: ArcadeView = {
      ...view,
      code: [1, 2, 3, 4],
    };
    await act(async () =>
      root.render(
        createElement(ArcadePhone, {
          hub,
          game: leakedView,
          sendGame: async () => true,
          seconds: 40,
        }),
      ),
    );

    expect(container.textContent).not.toContain("Secret code");
    expect(container.textContent).not.toContain("The code was");
    expect(container.textContent).not.toContain("1 · 2 · 3 · 4");
  });

  it("surfaces SharedAnswer for memorydash, quicksort, riskit, wordrush, and oneletter on ArcadePhone", async () => {
    const checks: Array<{ id: ArcadeId; expectText: (v: ArcadeView) => string }> = [
      { id: "memorydash", expectText: () => "The board you studied" },
      { id: "quicksort", expectText: (v) => v.items.find((x) => x.id === v.sortAnswer[0])!.label },
      { id: "riskit", expectText: (v) => v.riskAnswers[0].answer },
      { id: "wordrush", expectText: () => "Longest words hiding in the board" },
      { id: "oneletter", expectText: (v) => `Shortest route: ${v.ladder.join(" → ").toUpperCase()}` },
    ];

    for (const { id, expectText } of checks) {
      const r = startArcadeToReveal(id);
      const hub = r.view("p0");
      const view = hub.game!.view as ArcadeView;
      await act(async () =>
        root.render(
          createElement(ArcadePhone, {
            hub,
            game: view,
            sendGame: async () => true,
            seconds: null,
          }),
        ),
      );
      expect(container.textContent).toContain(expectText(view));
      expect(container.textContent).toContain("Total so far");
    }
  });
});

describe("Phase 2A Item 7: PhoneRecap highlights, disqualifiedIds, and full standings", () => {
  it("shows highlights, marks disqualified player with sheep instead of #1, and renders all 8 players without truncating at 5", async () => {
    const r = makeRoom(8);
    const scores: Record<string, number> = {
      p0: 100, // disqualified black sheep holder with top raw score
      p1: 80, // actual #1 eligible winner
      p2: 70,
      p3: 60,
      p4: 50,
      p5: 40,
      p6: 30,
      p7: 20,
    };
    const highlights = [
      { icon: "🐑", title: "Biggest herd", body: "“Best pizza topping” · 6 matched" },
      { icon: "🌪️", title: "Least alike", body: "“Weirdest snack” · 8 different answers" },
    ];

    // View as eligible winner p1:
    const hubP1 = r.view("p1");
    await act(async () =>
      root.render(
        createElement(PhoneRecap, {
          hub: hubP1,
          scores,
          winnerIds: ["p1"],
          disqualifiedIds: ["p0"],
          highlights,
        }),
      ),
    );

    expect(container.textContent).toContain("You won!");
    expect(container.textContent).toContain("Biggest herd");
    expect(container.textContent).toContain("Least alike");

    const rows = [...container.querySelectorAll('ol[aria-label="Final standings"] li')];
    expect(rows).toHaveLength(8);
    expect(rows[0].textContent).toContain("🐑");
    expect(rows[0].textContent).toContain("P0");
    expect(rows[1].textContent).toContain("1");
    expect(rows[1].textContent).toContain("P1");
    expect(rows[7].textContent).toContain("7");
    expect(rows[7].textContent).toContain("P7");

    // View as disqualified black sheep holder p0:
    const hubP0 = r.view("p0");
    await act(async () =>
      root.render(
        createElement(PhoneRecap, {
          hub: hubP0,
          scores,
          winnerIds: ["p1"],
          disqualifiedIds: ["p0"],
          highlights,
        }),
      ),
    );
    expect(container.textContent).toContain("The black sheep held you back");
    expect(container.textContent).not.toContain("You won!");
    expect(container.textContent).not.toContain("You finished #1");
  });
});
