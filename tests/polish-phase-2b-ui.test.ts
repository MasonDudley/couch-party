// @vitest-environment happy-dom
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { HubView } from "@/lib/hub/view";
import type { SwayState } from "@/games/sway/types";
import type { SwayView } from "@/games/sway/view";
import type { MafiaView, State as MafiaState } from "@/games/mafia/module";
import { makeRoom, type TestRoom } from "./helpers";

const routerPush = vi.fn();
const routerReplace = vi.fn();
const mockSend = vi.fn(async () => true);
let mockHub: HubView | null = null;
let mockCountdown: { seconds: number; paused: boolean } | null = null;
let mockSeat: { token: string; playerId: string } | null = { token: "t0", playerId: "p0" };

vi.mock("next/navigation", () => ({
  useParams: () => ({ code: "ROOM" }),
  useRouter: () => ({ push: routerPush, replace: routerReplace }),
}));

vi.mock("@/lib/client/useRoom", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/client/useRoom")>();
  return {
    ...actual,
    useRoom: () => ({
      view: mockHub,
      error: null,
      actionError: null,
      clearActionError: vi.fn(),
      offline: false,
      send: mockSend,
      refresh: vi.fn(),
      serverNow: () => Date.now(),
      joinOrigin: "https://test",
    }),
    useCountdown: () => mockCountdown,
  };
});

vi.mock("@/lib/client/storage", () => ({
  seats: {
    get: () => mockSeat,
    set: vi.fn(),
    clear: vi.fn(),
  },
  displays: { get: () => null, set: vi.fn() },
  lastDisplay: { get: () => null, set: vi.fn(), clear: vi.fn() },
  profile: { get: () => null, set: vi.fn() },
  houseKey: () => "mock-house-key-1234567890",
  clientId: () => "test-client-id",
  useStored: <T,>(fn: () => T) => fn(),
}));

vi.mock("@/lib/client/sound", () => ({
  unlockAudio: vi.fn(async () => true),
  audioReady: () => true,
  audioGraph: () => null,
  onAudioStateChange: () => () => {},
  setSound: vi.fn(),
  sfx: new Proxy({}, { get: () => vi.fn() }),
}));

import { SwayPhone } from "@/games/sway/Phone";
import { MafiaPhone, MafiaTv } from "@/games/mafia/screens";
import { RoomScreen } from "@/app/play/[code]/RoomScreen";
import PlayPage from "@/app/play/[code]/page";

let root: Root;
let container: HTMLDivElement;

beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
  mockHub = null;
  mockCountdown = null;
  mockSeat = { token: "t0", playerId: "p0" };
  mockSend.mockReset().mockResolvedValue(true);
  document.body.style.overflow = "";
});

afterEach(async () => {
  vi.useRealTimers();
  await act(async () => root.unmount());
  container.remove();
  document.body.style.overflow = "";
  vi.unstubAllGlobals();
});

function gameAct(r: TestRoom, who: string, action: object) {
  r.game(who, { ...action, phaseId: r.state<{ phaseId: number }>().phaseId });
}

describe("Phase 2B Item 1: SwayPhone reveals (Miss #6)", () => {
  function setupCrowdSway(authorReveal: "each" | "end" | "never", noTv: boolean) {
    const r = makeRoom(4, (h) => {
      h.selectedGame = "sway";
      h.noTv = noTv;
      h.gameSettings.sway = {
        mode: "crowd",
        rounds: 0,
        authorReveal,
        keepThreshold: "majority",
        crowd: { cardsPerPlayer: 1, format: "position", pool: "custom" },
      };
    });
    r.act("p0", { type: "startGame" });
    gameAct(r, "p0", { type: "submit", id: "c0", card: { format: "position", text: "Pineapple belongs on pizza" } });
    gameAct(r, "p1", { type: "submit", id: "c1", card: { format: "position", text: "Cereal is a soup" } });
    gameAct(r, "p0", { type: "beginReview" });
    gameAct(r, "p0", { type: "review", id: "c0", status: "approved" });
    gameAct(r, "p0", { type: "review", id: "c1", status: "approved" });
    gameAct(r, "p0", { type: "finishReview" });
    return r;
  }

  function playRoundToResult(r: TestRoom, opening: Record<string, "A" | "B">, final: Record<string, "A" | "B">) {
    for (const [id, side] of Object.entries(opening)) gameAct(r, id, { type: "vote", side });
    gameAct(r, "p0", { type: "advance" }); // split -> discussion
    gameAct(r, "p0", { type: "advance" }); // discussion -> final_vote
    for (const [id, side] of Object.entries(final)) gameAct(r, id, { type: "vote", side });
    expect(r.state<SwayState>().phase).toBe("result");
  }

  it("shows round.awards for all players, round.card.author, and standings in ResultScreen", async () => {
    const r = setupCrowdSway("each", true);
    const authorId = r.state<SwayState>().round!.card.authorId!;
    const authorName = r.hub.players.find((p) => p.id === authorId)!.name;

    // p0 & p1 hold A, p2 switches B -> A (openness), p3 stays B (no points).
    playRoundToResult(
      r,
      { p0: "A", p1: "A", p2: "B", p3: "B" },
      { p0: "A", p1: "A", p2: "A", p3: "B" },
    );

    // Render from p3's perspective (who earned 0 points) so we verify OTHER players' awards + standings!
    const hub = r.view("p3");
    const game = hub.game!.view as SwayView;
    await act(async () =>
      root.render(createElement(SwayPhone, { hub, game, sendGame: async () => true, seconds: null })),
    );

    expect(container.textContent).toContain(`Card written by ${authorName}`);
    const awardsSection = container.querySelector('section[aria-label="Round awards"]');
    expect(awardsSection).not.toBeNull();
    expect(awardsSection!.textContent).toContain("P0");
    expect(awardsSection!.textContent).toContain("+1 persuasion");
    expect(awardsSection!.textContent).toContain("P1");
    expect(awardsSection!.textContent).toContain("P2");
    expect(awardsSection!.textContent).toContain("+1 open mind");

    const standings = container.querySelector('section[aria-label="Standings"]');
    expect(standings).not.toBeNull();
    expect(standings!.textContent).toContain("P0");
    expect(standings!.textContent).toContain("P1");
    expect(standings!.textContent).toContain("P2");
    expect(standings!.textContent).toContain("P3");
  });

  it("holds ResultScreen for 1400ms in TV rooms and respects authorReveal=end", async () => {
    vi.useFakeTimers();
    const r = setupCrowdSway("end", false);
    playRoundToResult(
      r,
      { p0: "A", p1: "A", p2: "B", p3: "B" },
      { p0: "A", p1: "A", p2: "A", p3: "B" },
    );

    const hub = r.view("p3");
    const game = hub.game!.view as SwayView;
    expect(game.round!.card.author).toBeUndefined();

    await act(async () =>
      root.render(createElement(SwayPhone, { hub, game, sendGame: async () => true, seconds: null })),
    );
    expect(container.textContent).toContain("The results are in");

    await act(async () => {
      await vi.advanceTimersByTimeAsync(1450);
    });
    expect(container.textContent).not.toContain("Card written by");
    expect(container.querySelector('section[aria-label="Round awards"]')).not.toBeNull();
    expect(container.querySelector('section[aria-label="Standings"]')).not.toBeNull();
  });

  it("shows '% voted to keep' on resolved KeepScreen when players vote, and omits it when host decides", async () => {
    const r = setupCrowdSway("each", true);
    playRoundToResult(
      r,
      { p0: "A", p1: "A", p2: "B", p3: "B" },
      { p0: "A", p1: "A", p2: "A", p3: "B" },
    );
    gameAct(r, "p0", { type: "advance" }); // result -> keep
    const eligible = [...r.state<SwayState>().round!.keep!.eligible];
    expect(eligible).toHaveLength(3);

    // Before resolution, no percentage is shown.
    let hub = r.view(eligible[0]);
    await act(async () =>
      root.render(
        createElement(SwayPhone, { hub, game: hub.game!.view as SwayView, sendGame: async () => true, seconds: 15 }),
      ),
    );
    expect(container.textContent).not.toContain("% voted to keep");

    // 2 yes, 1 no -> 67% voted to keep.
    r.game(eligible[0], { type: "keepVote", keep: true });
    r.game(eligible[1], { type: "keepVote", keep: true });
    r.game(eligible[2], { type: "keepVote", keep: false });
    expect(r.state<SwayState>().round!.keep!.resolved).toBe(true);

    hub = r.view(eligible[0]);
    await act(async () =>
      root.render(
        createElement(SwayPhone, { hub, game: hub.game!.view as SwayView, sendGame: async () => true, seconds: null }),
      ),
    );
    expect(container.textContent).toContain("Kept for the house deck!");
    expect(container.textContent).toContain("67% voted to keep");

    // Host-decides keep omits "% voted to keep".
    const rHost = makeRoom(3, (h) => {
      h.selectedGame = "sway";
      h.noTv = true;
      h.gameSettings.sway = {
        mode: "crowd",
        rounds: 0,
        keepThreshold: "host",
        crowd: { cardsPerPlayer: 1, format: "position", pool: "custom" },
      };
    });
    rHost.act("p0", { type: "startGame" });
    gameAct(rHost, "p1", { type: "submit", id: "h0", card: { format: "position", text: "Hot dogs are tacos" } });
    gameAct(rHost, "p0", { type: "beginReview" });
    gameAct(rHost, "p0", { type: "review", id: "h0", status: "approved" });
    gameAct(rHost, "p0", { type: "finishReview" });
    playRoundToResult(rHost, { p0: "A", p1: "B", p2: "B" }, { p0: "A", p1: "A", p2: "B" });
    gameAct(rHost, "p0", { type: "advance" }); // -> keep
    gameAct(rHost, "p0", { type: "hostKeep", keep: true });
    const hostHub = rHost.view("p1");
    await act(async () =>
      root.render(
        createElement(SwayPhone, {
          hub: hostHub,
          game: hostHub.game!.view as SwayView,
          sendGame: async () => true,
          seconds: null,
        }),
      ),
    );
    expect(container.textContent).toContain("Kept for the house deck!");
    expect(container.textContent).not.toContain("% voted to keep");
  });

  it("shows standings, all 6 highlight tiles, and recap.authors in RecapScreen (no 'Check the TV' copy)", async () => {
    const r = setupCrowdSway("end", true);

    // Round 1: 2-2 split, p2 switches B->A, card kept with 2/3 votes.
    playRoundToResult(
      r,
      { p0: "A", p1: "A", p2: "B", p3: "B" },
      { p0: "A", p1: "A", p2: "A", p3: "B" },
    );
    gameAct(r, "p0", { type: "advance" }); // -> keep
    const el1 = [...r.state<SwayState>().round!.keep!.eligible];
    r.game(el1[0], { type: "keepVote", keep: true });
    r.game(el1[1], { type: "keepVote", keep: true });
    r.game(el1[2], { type: "keepVote", keep: false });
    gameAct(r, "p0", { type: "advance" }); // -> round 2

    // Round 2: 3-1 split, p3 switches B->A, card passed.
    playRoundToResult(
      r,
      { p0: "A", p1: "A", p2: "A", p3: "B" },
      { p0: "A", p1: "A", p2: "A", p3: "A" },
    );
    gameAct(r, "p0", { type: "advance" }); // -> keep
    const el2 = [...r.state<SwayState>().round!.keep!.eligible];
    for (const id of el2) r.game(id, { type: "keepVote", keep: false });
    gameAct(r, "p0", { type: "advance" }); // -> recap

    expect(r.state<SwayState>().phase).toBe("recap");
    const hub = r.view("p3");
    const game = hub.game!.view as SwayView;

    await act(async () =>
      root.render(createElement(SwayPhone, { hub, game, sendGame: async () => true, seconds: null })),
    );

    expect(container.textContent).not.toContain("for highlights");

    const highlights = container.querySelector('[aria-label="Highlights"]');
    expect(highlights).not.toBeNull();
    expect(highlights!.textContent).toContain("Most persuasive");
    expect(highlights!.textContent).toContain("Most open-minded");
    expect(highlights!.textContent).toContain("Biggest swing");
    expect(highlights!.textContent).toContain("Most divided");
    expect(highlights!.textContent).toContain("Room favorite");
    expect(highlights!.textContent).toContain("New house cards");

    const standings = container.querySelector('ol[aria-label="Final standings"]');
    expect(standings).not.toBeNull();
    for (const name of ["P0", "P1", "P2", "P3"]) {
      expect(standings!.textContent).toContain(name);
    }

    const authors = container.querySelector('section[aria-label="Who wrote what"]');
    expect(authors).not.toBeNull();
    expect(authors!.textContent).toContain("P0 wrote");
    expect(authors!.textContent).toContain("Pineapple belongs on pizza");
    expect(authors!.textContent).toContain("P1 wrote");
    expect(authors!.textContent).toContain("Cereal is a soup");
  });
});

describe("Phase 2B Item 2: MafiaPhone reveals, dead/spectator views, and MafiaTv verdict tally", () => {
  function setupMafia(revealRoles = true) {
    const r = makeRoom(5, (h) => {
      h.selectedGame = "mafia";
      h.gameSettings.mafia = { revealRoles };
    });
    r.act("p0", { type: "startGame" });
    r.state<MafiaState>().roles = {
      p0: "villager",
      p1: "mafia",
      p2: "doctor",
      p3: "detective",
      p4: "villager",
    };
    // Add a late-joining spectator.
    r.hub.players.push({
      id: "spec",
      name: "Spec",
      avatar: "👀",
      color: "#cccccc",
      tokenHash: "spec",
      joinedAt: r.clock.now,
      trophies: 0,
    });
    return r;
  }

  it("fixes MafiaTv:173 so the player just eliminated at verdict still displays their vote count", async () => {
    const r = setupMafia(true);
    gameAct(r, "p0", { type: "advance" }); // -> night 1
    // Mafia eliminates p4 on night 1 (so p4 is already dead before Day 1 vote).
    gameAct(r, "p1", { type: "nightAction", target: "p4" });
    gameAct(r, "p2", { type: "nightAction", target: "p0" });
    gameAct(r, "p0", { type: "advance" }); // -> dawn
    gameAct(r, "p0", { type: "advance" }); // -> discuss
    gameAct(r, "p0", { type: "advance" }); // -> vote
    // Town votes out p1 (3 votes), p1 votes skip -> auto-advances to verdict once all 4 living players vote.
    gameAct(r, "p0", { type: "vote", target: "p1" });
    gameAct(r, "p2", { type: "vote", target: "p1" });
    gameAct(r, "p3", { type: "vote", target: "p1" });
    gameAct(r, "p1", { type: "vote", target: "skip" });

    expect(r.state<MafiaState>().phase).toBe("verdict");
    expect(r.state<MafiaState>().eliminated).toBe("p1");
    expect(r.state<MafiaState>().alive).not.toContain("p1");

    const tvHub = r.view("display");
    const tvGame = tvHub.game!.view as MafiaView;
    await act(async () =>
      root.render(createElement(MafiaTv, { hub: tvHub, game: tvGame, seconds: 0, paused: false })),
    );

    const cards = [...container.querySelectorAll(".mafia-card")];
    const p1Card = cards.find((c) => c.textContent?.includes("P1"))!;
    const p4Card = cards.find((c) => c.textContent?.includes("P4"))!;
    expect(p1Card.textContent).toContain("3 votes");
    expect(p1Card.textContent).toContain("Mafia");
    // Previously-dead p4 got 0 votes and was not eliminated on this verdict, so no clutter "0 votes".
    expect(p4Card.textContent).not.toContain("0 votes");
  });

  it("shows dawn role reveal, discuss roster, verdict day vote tally, and full recap on MafiaPhone for living, dead, and spectator players without leaking secrets", async () => {
    const r = setupMafia(true);
    gameAct(r, "p0", { type: "advance" }); // -> night 1
    // Night 1: Mafia kills p3 (detective), Detective investigates p1 (mafia) before dawn resolves.
    gameAct(r, "p1", { type: "nightAction", target: "p3" });
    gameAct(r, "p2", { type: "nightAction", target: "p0" });
    gameAct(r, "p3", { type: "nightAction", target: "p1" });
    gameAct(r, "p0", { type: "advance" }); // -> dawn (p3 eliminated)

    expect(r.state<MafiaState>().phase).toBe("dawn");
    expect(r.state<MafiaState>().eliminated).toBe("p3");

    // 1. Dead player (p3) at dawn sees public dawn outcome, eliminated role, and town roster,
    //    and does NOT see private detective intel or living players' secret roles.
    const deadDawnHub = r.view("p3");
    const deadDawnGame = deadDawnHub.game!.view as MafiaView;
    await act(async () =>
      root.render(
        createElement(MafiaPhone, {
          hub: deadDawnHub,
          game: deadDawnGame,
          sendGame: async () => true,
          seconds: null,
        }),
      ),
    );
    expect(container.textContent).toContain("You're out");
    expect(container.textContent).toContain("P3 is out");
    expect(container.textContent).toContain("Detective");
    expect(container.querySelector('section[aria-label="Town roster"]')).not.toBeNull();
    expect(container.textContent).not.toContain("For the detective only");
    expect(container.textContent).not.toContain("P1 is Mafia");
    // Living players' roles ("Mafia", "Doctor") must NEVER leak!
    expect(container.textContent).not.toContain("Mafia");
    expect(container.textContent).not.toContain("Doctor");

    // 2. Spectator at dawn sees public dawn outcome & town roster, never living secret roles.
    const specDawnHub = r.view("spec");
    const specDawnGame = specDawnHub.game!.view as MafiaView;
    await act(async () =>
      root.render(
        createElement(MafiaPhone, {
          hub: specDawnHub,
          game: specDawnGame,
          sendGame: async () => true,
          seconds: null,
        }),
      ),
    );
    expect(container.textContent).toContain("Spectating");
    expect(container.textContent).toContain("P3 is out");
    expect(container.textContent).toContain("Detective");
    expect(container.querySelector('section[aria-label="Town roster"]')).not.toBeNull();
    expect(container.textContent).not.toContain("Mafia");
    expect(container.textContent).not.toContain("Doctor");

    // 3. Discuss phase: dead player sees public town roster.
    gameAct(r, "p0", { type: "advance" }); // -> discuss
    const deadDiscussHub = r.view("p3");
    await act(async () =>
      root.render(
        createElement(MafiaPhone, {
          hub: deadDiscussHub,
          game: deadDiscussHub.game!.view as MafiaView,
          sendGame: async () => true,
          seconds: 60,
        }),
      ),
    );
    expect(container.textContent).toContain("Who can you trust?");
    expect(container.querySelector('section[aria-label="Town roster"]')).not.toBeNull();

    // 4. Vote phase: dead player & spectator see vote count + town roster, NO radio vote buttons.
    gameAct(r, "p0", { type: "advance" }); // -> vote
    gameAct(r, "p0", { type: "vote", target: "p1" });
    gameAct(r, "p2", { type: "vote", target: "p1" });
    gameAct(r, "p4", { type: "vote", target: "p1" });

    const specVoteHub = r.view("spec");
    await act(async () =>
      root.render(
        createElement(MafiaPhone, {
          hub: specVoteHub,
          game: specVoteHub.game!.view as MafiaView,
          sendGame: async () => true,
          seconds: 20,
        }),
      ),
    );
    expect(container.textContent).toContain("3 of 4 living players have voted");
    expect(container.querySelector('[role="radiogroup"]')).toBeNull();
    expect(container.querySelector('section[aria-label="Town roster"]')).not.toBeNull();

    // 5. Verdict phase: final vote triggers verdict automatically; living, dead, and spectator ALL see eliminated role + day vote tally.
    gameAct(r, "p1", { type: "vote", target: "skip" });
    expect(r.state<MafiaState>().phase).toBe("verdict");
    for (const viewer of ["p0", "p3", "spec"] as const) {
      const vHub = r.view(viewer);
      const vGame = vHub.game!.view as MafiaView;
      await act(async () =>
        root.render(createElement(MafiaPhone, { hub: vHub, game: vGame, sendGame: async () => true, seconds: null })),
      );
      expect(container.textContent).toContain("P1 is out");
      expect(container.textContent).toContain("Mafia");
      const roster = container.querySelector('section[aria-label="Town roster"]')!;
      expect(roster.textContent).toContain("Day vote tally");
      expect(roster.textContent).toContain("3 votes");
      expect(roster.textContent).toContain("Spare everyone");
      expect(roster.textContent).toContain("1 vote");
      // Living doctor p2's role must still be hidden!
      expect(roster.textContent).not.toContain("Doctor");
    }

    // 6. Recap phase: everyone (including dead & spectator) sees full role reveal list!
    gameAct(r, "p0", { type: "advance" }); // -> recap (town wins)
    expect(r.state<MafiaState>().phase).toBe("recap");
    for (const viewer of ["p0", "p3", "spec"] as const) {
      const rHub = r.view(viewer);
      const rGame = rHub.game!.view as MafiaView;
      await act(async () =>
        root.render(createElement(MafiaPhone, { hub: rHub, game: rGame, sendGame: async () => true, seconds: null })),
      );
      expect(container.textContent).toContain("The town wins!");
      const rolesList = container.querySelector('section[aria-label="Everyone\'s roles"]');
      expect(rolesList).not.toBeNull();
      expect(rolesList!.textContent).toContain("P0");
      expect(rolesList!.textContent).toContain("Villager");
      expect(rolesList!.textContent).toContain("P1");
      expect(rolesList!.textContent).toContain("Mafia");
      expect(rolesList!.textContent).toContain("P2");
      expect(rolesList!.textContent).toContain("Doctor");
      expect(rolesList!.textContent).toContain("P3");
      expect(rolesList!.textContent).toContain("Detective");
    }
  });

  it("hides eliminated player roles on MafiaPhone when revealRoles is false until recap", async () => {
    const r = setupMafia(false);
    gameAct(r, "p0", { type: "advance" }); // -> night 1
    gameAct(r, "p1", { type: "nightAction", target: "p4" });
    gameAct(r, "p2", { type: "nightAction", target: "p0" });
    gameAct(r, "p0", { type: "advance" }); // -> dawn (p4 eliminated)

    const hub = r.view("p0");
    await act(async () =>
      root.render(
        createElement(MafiaPhone, {
          hub,
          game: hub.game!.view as MafiaView,
          sendGame: async () => true,
          seconds: null,
        }),
      ),
    );
    expect(container.textContent).toContain("P4 is out");
    expect(container.textContent).toContain("Their role stays secret.");
    expect(container.textContent).not.toContain("Villager");
  });
});

describe("Phase 2B Item 3: G8 RoomScreen simplify", () => {
  it("replaces the always-on 0.33x inline iframe with a 1-line status bar and an unrotated, scrollable opt-in modal rendering MirrorTvScreen directly without an iframe", async () => {
    const r = makeRoom(5, (h) => {
      h.selectedGame = "thinkalike";
      h.noTv = true;
    });
    r.act("p0", { type: "startGame" });
    // 3 of 5 lock in answers.
    gameAct(r, "p0", { type: "answer", text: "coffee" });
    gameAct(r, "p1", { type: "answer", text: "coffee" });
    gameAct(r, "p2", { type: "answer", text: "tea" });

    const hub = { ...r.view("p0"), code: "ROOM" };
    await act(async () =>
      root.render(
        createElement(RoomScreen, {
          code: "ROOM",
          view: hub,
          serverNow: () => hub.now,
          seconds: 24,
          paused: false,
        }),
      ),
    );

    // Default closed state: 1-line live status bar, NO inline iframe or TV stage at all.
    const bar = container.querySelector('section[aria-label="Room status"]');
    expect(bar).not.toBeNull();
    expect(bar!.textContent).toContain("3/5 locked in");
    expect(bar!.textContent).toContain("24s");
    expect(bar!.textContent).toContain("Room screen");
    expect(container.querySelector("iframe")).toBeNull();
    expect(container.querySelector("[data-room-screen-stage]")).toBeNull();

    // Open opt-in modal.
    const openBtn = bar!.querySelector("button")!;
    expect(openBtn.getAttribute("aria-expanded")).toBe("false");
    await act(async () => openBtn.click());

    const dialog = container.querySelector('[role="dialog"][aria-label="Room screen"]');
    expect(dialog).not.toBeNull();
    expect(document.body.style.overflow).toBe("hidden");

    // Renders directly inside a CSS-contained 1024x640 stage without loading an iframe.
    expect(dialog!.querySelector("iframe")).toBeNull();
    const stage = dialog!.querySelector("[data-room-screen-stage]") as HTMLElement | null;
    expect(stage).not.toBeNull();
    expect(stage!.className).toContain("embedded-tv");
    expect(stage!.className).not.toContain("pointer-events-none");
    expect(stage!.textContent).toContain("ROOM");
    expect(stage!.textContent).toContain("Think Alike");
    // Scrollable and unrotated (no rotate(90deg) or scale transform on the modal stage).
    const frame = stage!.parentElement as HTMLElement;
    expect(frame.style.width).toBe("1024px");
    expect(frame.style.height).toBe("640px");
    expect(frame.style.transform).toBe("");
    expect(dialog!.innerHTML).not.toContain("rotate(90deg)");
    expect(dialog!.querySelector(".overflow-auto")).not.toBeNull();

    // Close via Escape unmounts stage and restores body scroll.
    await act(async () => {
      window.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" }));
    });
    expect(container.querySelector('[role="dialog"]')).toBeNull();
    expect(container.querySelector("[data-room-screen-stage]")).toBeNull();
    expect(document.body.style.overflow).toBe("");
  });

  it("renders the toggleable status bar + opt-in modal in both TV (noTv: false) and phones-only (noTv: true) rooms, and preserves HostLobby bottom clearance", async () => {
    // 1. TV room (noTv: false) while a game is running (minigolf) — status bar works, no inline iframe, no direct GolfTv mount while closed.
    const tvRoom = makeRoom(3, (h) => {
      h.selectedGame = "minigolf";
      h.noTv = false;
    });
    tvRoom.act("p0", { type: "startGame" });
    mockHub = { ...tvRoom.view("p0"), code: "ROOM" };
    mockCountdown = { seconds: 18, paused: false };

    await act(async () => root.render(createElement(PlayPage)));
    const bar = container.querySelector('section[aria-label="Room status"]');
    expect(bar).not.toBeNull();
    expect(bar!.textContent).toContain("18s");
    expect(container.querySelector("iframe")).toBeNull();
    expect(container.querySelector("[data-room-screen-stage]")).toBeNull();

    // Toggle modal open & close in a TV room.
    await act(async () => bar!.querySelector("button")!.click());
    expect(container.querySelector('[role="dialog"][aria-label="Room screen"] iframe')).toBeNull();
    expect(container.querySelector('[role="dialog"][aria-label="Room screen"] [data-room-screen-stage]')).not.toBeNull();
    const closeBtn = [...container.querySelectorAll("button")].find((b) => b.textContent?.includes("Close"))!;
    await act(async () => closeBtn.click());
    expect(container.querySelector('[role="dialog"]')).toBeNull();

    // 2. HostLobby (no game running): RoomScreen bar is absent and HostLobby bottom clearance (h-24) is preserved above the fixed Start button.
    const lobbyRoom = makeRoom(3, (h) => {
      h.noTv = true;
    });
    mockHub = { ...lobbyRoom.view("p0"), code: "ROOM" };
    mockCountdown = null;

    await act(async () => root.render(createElement(PlayPage)));
    expect(container.querySelector('section[aria-label="Room status"]')).toBeNull();
    expect(container.querySelector(".h-24")).not.toBeNull();
    expect(container.querySelector(".safe-bottom.fixed.bottom-0")).not.toBeNull();
  });
});
