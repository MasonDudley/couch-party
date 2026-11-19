// @vitest-environment happy-dom
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { HubView } from "@/lib/hub/view";
import type { State as RoundState, RoundView } from "@/games/rounds/module";
import type { SwayState } from "@/games/sway/types";
import type { SwayView } from "@/games/sway/view";
import type { State as TwoTruthsState, TwoTruthsView } from "@/games/twotruths/module";
import { CONNECTED_MS, HOST_GRACE_MS, HOST_GRACE_PLAYING_MS } from "@/lib/hub/engine";
import { makeRoom } from "./helpers";

const routerPush = vi.fn();
const routerReplace = vi.fn();
const mockRouter = { push: routerPush, replace: routerReplace };
const mockSend = vi.fn(async () => true);
let mockParamsCode = "ROOM";
let mockHub: HubView | null = null;
let mockError: { status: number; message: string; code?: string } | null = null;

vi.mock("next/navigation", () => ({
  useParams: () => ({ code: mockParamsCode }),
  useRouter: () => mockRouter,
}));

vi.mock("@/lib/client/useRoom", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/client/useRoom")>();
  return {
    ...actual,
    useRoom: () => ({
      view: mockHub,
      error: mockError,
      actionError: null,
      clearActionError: vi.fn(),
      offline: false,
      send: mockSend,
      refresh: vi.fn(),
      serverNow: () => Date.now(),
      joinOrigin: "https://test",
    }),
    useCountdown: () => null,
  };
});

vi.mock("@/lib/client/sound", () => ({
  unlockAudio: vi.fn(async () => true),
  audioReady: () => true,
  onAudioStateChange: () => () => {},
  setSound: vi.fn(),
  sfx: new Proxy({}, { get: () => vi.fn() }),
}));

vi.mock("@/lib/client/music", () => ({
  duck: vi.fn(),
  resumeMusic: vi.fn(),
  setMusicScene: vi.fn(),
  setMood: vi.fn(),
  setPaused: vi.fn(),
  setUrgent: vi.fn(),
}));

import { displays, lastDisplay, seats } from "@/lib/client/storage";
import PlayPage from "@/app/play/[code]/page";
import TvPage from "@/app/tv/[code]/page";
import { AutoHost } from "@/components/AutoHost";
import { SwaySettings } from "@/games/sway/Settings";
import { SwayTv } from "@/games/sway/Tv";
import { TwoTruthsPhone } from "@/games/twotruths/screens";
import { RoundPhone, RoundTv } from "@/games/rounds/screens";

let root: Root;
let container: HTMLDivElement;

function setInputValue(input: HTMLInputElement | HTMLTextAreaElement, value: string) {
  const proto = Object.getPrototypeOf(input);
  const setter = Object.getOwnPropertyDescriptor(proto, "value")?.set;
  setter?.call(input, value);
  input.dispatchEvent(new Event("input", { bubbles: true }));
}

beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  localStorage.clear();
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
  mockParamsCode = "ROOM";
  mockHub = null;
  mockError = null;
  mockSend.mockReset().mockResolvedValue(true);
  routerPush.mockReset();
  routerReplace.mockReset();
  window.history.replaceState({}, "", "/");
});

afterEach(async () => {
  vi.useRealTimers();
  await act(async () => root.unmount());
  container.remove();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

// ---------------------------------------------------------------------------
// P2-1: Case-insensitive /tv/[code] URL and display/seat storage keys

describe("P2-1: Case-insensitive /tv/[code] and storage keys", () => {
  it("normalizes lowercase room codes in displays, seats, and lastDisplay storage helpers", () => {
    displays.set("ABCD", "disp-tok-1");
    expect(displays.get("abcd")).toBe("disp-tok-1");
    expect(displays.get("AbCd")).toBe("disp-tok-1");

    displays.set("wxyz", "disp-tok-2");
    expect(displays.get("WXYZ")).toBe("disp-tok-2");

    seats.set("ABCD", { token: "seat-tok-1", playerId: "p0" });
    expect(seats.get("abcd")).toEqual({ token: "seat-tok-1", playerId: "p0" });
    seats.clear("abcd");
    expect(seats.get("ABCD")).toBeNull();

    lastDisplay.set("efgh");
    expect(lastDisplay.get()).toBe("EFGH");
  });

  it("opens the hosted TV Display when visiting lowercase /tv/abcd for an uppercase displays key", async () => {
    const r = makeRoom(2);
    mockParamsCode = "abcd";
    displays.set("ABCD", "disp-tok-abcd");
    mockHub = { ...r.view("display"), code: "ABCD" };

    await act(async () => root.render(createElement(TvPage)));

    expect(container.textContent).not.toContain("isn't hosting room");
    expect(container.textContent).toContain("ABCD");
    expect(container.textContent).toContain("Scan to join");
  });
});

// ---------------------------------------------------------------------------
// P2-2: Sway Start button disabled with 0 decks + Crowd topic saves reliably

describe("P2-2: Sway Start button validation and Crowd topic auto-save", () => {
  it("disables the HostLobby Start button with a clear hint when Sway has 0 decks selected in classic mode", async () => {
    const r = makeRoom(3);
    r.act("p0", { type: "gameSettings", patch: { mode: "classic", decks: [] } });
    seats.set("ROOM", { token: "t0", playerId: "p0" });
    mockHub = { ...r.view("p0"), code: "ROOM" };

    await act(async () => root.render(createElement(PlayPage)));

    const startBtn = [...container.querySelectorAll("button")].find(
      (b) => b.className.includes("btn-primary") && b.className.includes("min-h-16"),
    ) as HTMLButtonElement | undefined;
    expect(startBtn).toBeDefined();
    expect(startBtn!.disabled).toBe(true);
    expect(startBtn!.textContent).toMatch(/pick at least one deck/i);

    // Re-enables as soon as a deck is selected
    r.act("p0", { type: "gameSettings", patch: { decks: ["hottakes"] } });
    mockHub = { ...r.view("p0"), code: "ROOM" };
    await act(async () => root.render(createElement(PlayPage)));

    expect(startBtn!.disabled).toBe(false);
    expect(startBtn!.textContent).toContain("Start Sway");

    // Also stays enabled in Crowd mode even with 0 built-in decks
    r.act("p0", { type: "gameSettings", patch: { mode: "crowd", decks: [] } });
    mockHub = { ...r.view("p0"), code: "ROOM" };
    await act(async () => root.render(createElement(PlayPage)));

    expect(startBtn!.disabled).toBe(false);
    expect(startBtn!.textContent).toContain("Start Sway");
  });

  it("saves the Crowd topic via debounced typing (without needing blur) and flushes immediately on Enter", async () => {
    vi.useFakeTimers();
    const r = makeRoom(3);
    r.act("p0", { type: "gameSettings", patch: { mode: "crowd" } });
    const hub = r.view("p0");
    const sendHub = vi.fn(async () => true);

    await act(async () =>
      root.render(createElement(SwaySettings, { hub, settings: hub.settings, sendHub })),
    );

    const topicInput = container.querySelector('input[placeholder*="superheroes"]') as HTMLInputElement;
    expect(topicInput).not.toBeNull();

    // Type without blurring -> debounced auto-save fires
    await act(async () => {
      setInputValue(topicInput, "superheroes");
    });
    expect(sendHub).not.toHaveBeenCalled();

    await act(async () => {
      await vi.advanceTimersByTimeAsync(350);
    });
    expect(sendHub).toHaveBeenCalledTimes(1);
    expect(sendHub).toHaveBeenCalledWith({
      type: "gameSettings",
      patch: { crowd: { topic: "superheroes" } },
    });

    // Subsequent blur does NOT double-send the already-saved topic
    await act(async () => {
      topicInput.dispatchEvent(new FocusEvent("blur", { bubbles: true }));
    });
    expect(sendHub).toHaveBeenCalledTimes(1);

    // Typing a new topic and pressing Enter flushes immediately without waiting for debounce
    await act(async () => {
      setInputValue(topicInput, "movies");
    });
    await act(async () => {
      topicInput.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
    });
    expect(sendHub).toHaveBeenCalledTimes(2);
    expect(sendHub).toHaveBeenLastCalledWith({
      type: "gameSettings",
      patch: { crowd: { topic: "movies" } },
    });

    // Advancing past debounce does not re-send
    await act(async () => {
      await vi.advanceTimersByTimeAsync(500);
    });
    expect(sendHub).toHaveBeenCalledTimes(2);
  });
});

// ---------------------------------------------------------------------------
// P2-3: SwayTv tie-aware ranks in Scoreboard and Final scores

describe("P2-3: SwayTv tie-aware ranks match podium", () => {
  function swayWithTiedScores(phase: "result" | "recap") {
    const r = makeRoom(3);
    r.act("p0", { type: "startGame" });
    const s = r.state<SwayState>();
    s.stats = {
      p0: { score: 4, persuasion: 3, openness: 1 },
      p1: { score: 4, persuasion: 4, openness: 0 },
      p2: { score: 1, persuasion: 0, openness: 1 },
    };
    if (phase === "result") {
      s.phase = "result";
      s.round!.result = {
        openingA: 2,
        openingB: 1,
        finalA: 3,
        finalB: 0,
        movedToA: 1,
        movedToB: 0,
        awards: {
          p0: { persuasion: 1, openness: 0 },
          p1: { persuasion: 1, openness: 0 },
          p2: { persuasion: 0, openness: 1 },
        },
      };
    } else {
      s.phase = "recap";
      s.round = null;
    }
    const hub = r.view("display");
    return { hub, game: hub.game!.view as SwayView };
  }

  it("renders tie-aware ranks (1, 1, 3) in SwayTv Final scores matching its podium", async () => {
    const { hub, game } = swayWithTiedScores("recap");
    await act(async () =>
      root.render(createElement(SwayTv, { hub, game, seconds: 0, paused: false })),
    );

    const aside = container.querySelector("aside")!;
    expect(aside.textContent).toContain("Final scores");
    const rankCells = [...aside.querySelectorAll(":scope > div > span:first-child")].map((el) =>
      el.textContent?.trim(),
    );
    expect(rankCells).toEqual(["1", "1", "3"]);
  });

  it("renders tie-aware ranks (1, 1, 3) in SwayTv Result Scoreboard", async () => {
    vi.useFakeTimers();
    const { hub, game } = swayWithTiedScores("result");
    await act(async () =>
      root.render(createElement(SwayTv, { hub, game, seconds: 0, paused: false })),
    );
    // Advance past the 1300ms Before -> After reveal transition
    await act(async () => {
      await vi.advanceTimersByTimeAsync(1500);
    });

    const aside = container.querySelector("aside")!;
    expect(aside.textContent).toContain("Scores");
    const rankCells = [...aside.querySelectorAll("[data-flip] > span:first-child")].map((el) =>
      el.textContent?.trim(),
    );
    expect(rankCells).toEqual(["1", "1", "3"]);
  });

  it("renders tie-aware ranks (1, 1, 1, 4) for a 3-way tie in both Final scores and Result Scoreboard", async () => {
    vi.useFakeTimers();
    const r = makeRoom(4);
    r.act("p0", { type: "startGame" });
    const s = r.state<SwayState>();
    s.stats = {
      p0: { score: 5, persuasion: 4, openness: 1 },
      p1: { score: 5, persuasion: 5, openness: 0 },
      p2: { score: 5, persuasion: 3, openness: 2 },
      p3: { score: 2, persuasion: 1, openness: 1 },
    };

    // Result Scoreboard
    s.phase = "result";
    s.round!.result = {
      openingA: 2,
      openingB: 2,
      finalA: 3,
      finalB: 1,
      movedToA: 1,
      movedToB: 0,
      awards: {
        p0: { persuasion: 1, openness: 0 },
        p1: { persuasion: 1, openness: 0 },
        p2: { persuasion: 1, openness: 0 },
        p3: { persuasion: 0, openness: 1 },
      },
    };
    const resultHub = r.view("display");
    await act(async () =>
      root.render(
        createElement(SwayTv, {
          hub: resultHub,
          game: resultHub.game!.view as SwayView,
          seconds: 0,
          paused: false,
        }),
      ),
    );
    await act(async () => {
      await vi.advanceTimersByTimeAsync(1500);
    });
    const resultRanks = [
      ...container.querySelectorAll("aside [data-flip] > span:first-child"),
    ].map((el) => el.textContent?.trim());
    expect(resultRanks).toEqual(["1", "1", "1", "4"]);

    // Recap Final scores + headline
    s.phase = "recap";
    s.round = null;
    const recapHub = r.view("display");
    await act(async () =>
      root.render(
        createElement(SwayTv, {
          hub: recapHub,
          game: recapHub.game!.view as SwayView,
          seconds: 0,
          paused: false,
        }),
      ),
    );
    expect(container.textContent).toContain("It's a 3-way tie!");
    const finalRanks = [
      ...container.querySelectorAll("aside > div > span:first-child"),
    ].map((el) => el.textContent?.trim());
    expect(finalRanks).toEqual(["1", "1", "1", "4"]);
  });
});

// ---------------------------------------------------------------------------
// P2-4: Two Truths copy edges (missing author + final reveal button label)

describe("P2-4: Two Truths copy edges", () => {
  it("never renders broken possessive 'Which is 's lie?' when the author is missing from hub.players", async () => {
    const r = makeRoom(3, (h) => {
      h.selectedGame = "twotruths";
    });
    r.act("p0", { type: "startGame" });
    for (const id of ["p0", "p1", "p2"]) {
      r.game(id, { type: "write", statements: ["T1", "T2", "Lie"], lie: 2 });
    }
    const s = r.state<TwoTruthsState>();
    s.order = ["p1", "p2", "p0"];
    s.turn = 0;

    const hub = r.view("p0");
    // Simulate missing author in hub.players
    const hubWithoutAuthor: HubView = {
      ...hub,
      players: hub.players.filter((p) => p.id !== "p1"),
    };
    const gv = hub.game!.view as TwoTruthsView;

    await act(async () =>
      root.render(
        createElement(TwoTruthsPhone, {
          hub: hubWithoutAuthor,
          game: gv,
          sendGame: mockSend,
          seconds: 15,
        }),
      ),
    );

    const heading = container.querySelector("h1")?.textContent ?? "";
    expect(heading).not.toContain("'s lie?");
    expect(heading).toBe("Which one is the lie?");
  });

  it("labels the host reveal button 'Next player' on earlier turns and 'See final scores' on the final reveal", async () => {
    const r = makeRoom(3, (h) => {
      h.selectedGame = "twotruths";
    });
    r.act("p0", { type: "startGame" });
    for (const id of ["p0", "p1", "p2"]) {
      r.game(id, { type: "write", statements: ["T1", "T2", "Lie"], lie: 2 });
    }
    const s = r.state<TwoTruthsState>();
    s.order = ["p1", "p2", "p0"];
    s.turn = 0;

    // Turn 1 of 3 -> reveal
    r.game("p0", { type: "advance", phaseId: s.phaseId });
    const hub1 = r.view("p0");
    await act(async () =>
      root.render(
        createElement(TwoTruthsPhone, {
          hub: hub1,
          game: hub1.game!.view as TwoTruthsView,
          sendGame: mockSend,
          seconds: null,
        }),
      ),
    );
    expect(container.textContent).toContain("Next player");
    expect(container.textContent).not.toContain("See final scores");

    // Advance to final turn (Turn 3 of 3) -> reveal
    r.game("p0", { type: "advance", phaseId: s.phaseId }); // -> turn 2 guess
    r.game("p0", { type: "advance", phaseId: s.phaseId }); // -> turn 2 reveal
    r.game("p0", { type: "advance", phaseId: s.phaseId }); // -> turn 3 guess
    r.game("p0", { type: "advance", phaseId: s.phaseId }); // -> turn 3 reveal
    const hubLast = r.view("p0");
    await act(async () =>
      root.render(
        createElement(TwoTruthsPhone, {
          hub: hubLast,
          game: hubLast.game!.view as TwoTruthsView,
          sendGame: mockSend,
          seconds: null,
        }),
      ),
    );
    expect(container.textContent).toContain("See final scores");
    expect(container.textContent).not.toContain("Next player");
  });

  it("sets meta.hostCue to 'show the next player' on non-final reveals and 'show the final scores' on the final reveal", () => {
    const r = makeRoom(3, (h) => {
      h.selectedGame = "twotruths";
    });
    r.act("p0", { type: "startGame" });
    for (const id of ["p0", "p1", "p2"]) {
      r.game(id, { type: "write", statements: ["T1", "T2", "Lie"], lie: 2 });
    }
    const s = r.state<TwoTruthsState>();
    s.order = ["p1", "p2", "p0"];
    s.turn = 0;

    // Turn 1 of 3 -> reveal (non-final)
    r.game("p0", { type: "advance", phaseId: s.phaseId });
    expect((r.view("display").game!.view as TwoTruthsView).meta.hostCue).toBe("show the next player");
    expect((r.view("p1").game!.view as TwoTruthsView).meta.hostCue).toBe("show the next player");

    // Advance to Turn 3 of 3 -> reveal (final)
    r.game("p0", { type: "advance", phaseId: s.phaseId }); // -> turn 2 guess
    r.game("p0", { type: "advance", phaseId: s.phaseId }); // -> turn 2 reveal
    r.game("p0", { type: "advance", phaseId: s.phaseId }); // -> turn 3 guess
    r.game("p0", { type: "advance", phaseId: s.phaseId }); // -> turn 3 reveal
    expect((r.view("display").game!.view as TwoTruthsView).meta.hostCue).toBe("show the final scores");
    expect((r.view("p1").game!.view as TwoTruthsView).meta.hostCue).toBe("show the final scores");
  });
});

// ---------------------------------------------------------------------------
// P2-5: Close Call Betting taps after 2 chips + RoundTv multi-highlight recap

describe("P2-5: Close Call Betting chip replacement and RoundTv rich highlights", () => {
  it("moves/stacks/un-stacks chips instead of silently ignoring taps once 2 chips are placed", async () => {
    const r = makeRoom(3, (h) => {
      h.selectedGame = "closecall";
    });
    r.act("p0", { type: "startGame" });
    const s = r.state<RoundState>();
    r.game("p0", { type: "answer", phaseId: s.phaseId, text: "100" });
    r.game("p1", { type: "answer", phaseId: s.phaseId, text: "200" });
    r.game("p2", { type: "answer", phaseId: s.phaseId, text: "300" });
    expect(s.phase).toBe("bet");

    const hub = r.view("p0");
    const gv = hub.game!.view as RoundView;
    await act(async () =>
      root.render(
        createElement(RoundPhone, {
          hub,
          game: gv,
          sendGame: mockSend,
          seconds: 25,
        }),
      ),
    );

    const optBtn = (label: string) =>
      [...container.querySelectorAll("button")].find((b) => b.textContent?.includes(label))!;

    // Place 2 chips on 100 and 200
    await act(async () => optBtn("100").click());
    await act(async () => optBtn("200").click());
    expect(optBtn("100").textContent).toContain("1 ●");
    expect(optBtn("200").textContent).toContain("1 ●");

    // 3rd tap on 300 moves the oldest chip (100 -> 300), never silently ignored
    await act(async () => optBtn("300").click());
    expect(optBtn("100").textContent).not.toContain("●");
    expect(optBtn("200").textContent).toContain("1 ●");
    expect(optBtn("300").textContent).toContain("1 ●");

    // Tapping 200 while 1 chip is on 200 and 1 on 300 stacks both onto 200
    await act(async () => optBtn("200").click());
    expect(optBtn("200").textContent).toContain("2 ●");
    expect(optBtn("300").textContent).not.toContain("●");

    // Tapping 200 when both chips are already stacked there lifts 1 chip off
    await act(async () => optBtn("200").click());
    expect(optBtn("200").textContent).toContain("1 ●");
  });

  it("renders multiple specific highlight tiles on RoundTv recap instead of 1 generic highlight", async () => {
    const r = makeRoom(3, (h) => {
      h.selectedGame = "closecall";
    });
    r.act("p0", { type: "startGame" });
    const s = r.state<RoundState>();
    s.phase = "recap";
    s.scores = { p0: 14, p1: 6, p2: 0 };
    s.history = [
      { prompt: "Height of the Eiffel Tower in feet", answer: 1083, gains: { p0: 10, p1: 4 } },
      { prompt: "Year the first iPhone launched", answer: 2007, gains: { p0: 4, p1: 2 } },
      { prompt: "Steps to the top of the Statue of Liberty", answer: 354, gains: {} },
    ];
    const hub = r.view("display");
    const gv = hub.game!.view as RoundView;

    await act(async () =>
      root.render(createElement(RoundTv, { hub, game: gv, seconds: 0, paused: false })),
    );

    const tiles = [...container.querySelectorAll(".tv-tiles > div")];
    expect(tiles.length).toBeGreaterThanOrEqual(3);
    expect(container.textContent).not.toContain("A good night together");
    expect(container.textContent).toContain("Biggest payday");
    expect(container.textContent).toContain("P0");
    expect(container.textContent).toContain("Steadiest bettor");
    expect(container.textContent).toContain("Stumped the whole room");
  });

  it("shows all tied player names in Biggest payday when multiple players tie", async () => {
    const r = makeRoom(3, (h) => {
      h.selectedGame = "closecall";
    });
    r.act("p0", { type: "startGame" });
    const s = r.state<RoundState>();
    s.phase = "recap";
    s.scores = { p0: 10, p1: 10, p2: 10 };
    s.history = [
      { prompt: "Height of the Eiffel Tower in feet", answer: 1083, gains: { p0: 10, p1: 10, p2: 10 } },
    ];
    const hub = r.view("display");
    await act(async () =>
      root.render(createElement(RoundTv, { hub, game: hub.game!.view as RoundView, seconds: 0, paused: false })),
    );

    const paydayTile = [...container.querySelectorAll(".tv-tiles > div")].find((el) =>
      el.textContent?.includes("Biggest payday"),
    );
    expect(paydayTile).toBeDefined();
    expect(paydayTile!.textContent).toContain("P0");
    expect(paydayTile!.textContent).toContain("P1");
    expect(paydayTile!.textContent).toContain("P2");

    // Also handles ties across different rounds without attributing to only one prompt
    s.history = [
      { prompt: "Height of the Eiffel Tower in feet", answer: 1083, gains: { p0: 8 } },
      { prompt: "Year the first iPhone launched", answer: 2007, gains: { p1: 8 } },
    ];
    const hub2 = r.view("display");
    await act(async () =>
      root.render(createElement(RoundTv, { hub: hub2, game: hub2.game!.view as RoundView, seconds: 0, paused: false })),
    );
    const paydayTile2 = [...container.querySelectorAll(".tv-tiles > div")].find((el) =>
      el.textContent?.includes("Biggest payday"),
    );
    expect(paydayTile2!.textContent).toContain("P0");
    expect(paydayTile2!.textContent).toContain("P1");
    expect(paydayTile2!.textContent).not.toContain("Eiffel Tower");
  });
});

// ---------------------------------------------------------------------------
// P2-7: Transient Wi-Fi hiccup in AutoHost.resumable() must not orphan active TV room

describe("P2-7: AutoHost retries transient network/5xx errors without orphaning active room", () => {
  it("retries GET /api/rooms/ABCD on network failure and resumes without calling POST /api/rooms", async () => {
    vi.useFakeTimers();
    displays.set("ABCD", "tok-abcd");
    lastDisplay.set("ABCD");

    const fetchSpy = vi
      .fn<typeof fetch>()
      .mockRejectedValueOnce(new TypeError("Failed to fetch"))
      .mockResolvedValueOnce(new Response("{}", { status: 200 }));
    vi.stubGlobal("fetch", fetchSpy);

    await act(async () => {
      root.render(createElement(AutoHost));
      await Promise.resolve();
    });

    // Must NOT fall through to POST /api/rooms on a fetch exception
    expect(fetchSpy).toHaveBeenCalledTimes(1);
    expect(fetchSpy.mock.calls[0][0]).toBe("/api/rooms/ABCD");
    expect(lastDisplay.get()).toBe("ABCD");
    expect(container.textContent).toContain("Retrying");
    expect(routerReplace).not.toHaveBeenCalled();

    // After RETRY_MS, retries GET and resumes the active room
    await act(async () => {
      await vi.advanceTimersByTimeAsync(5000);
    });
    expect(fetchSpy).toHaveBeenCalledTimes(2);
    expect(fetchSpy.mock.calls[1][0]).toBe("/api/rooms/ABCD");
    expect(routerReplace).toHaveBeenCalledWith("/tv/ABCD");
  });

  it("treats 503 as transient retry, and creates a new room only on 404/401", async () => {
    vi.useFakeTimers();
    displays.set("ABCD", "tok-abcd");
    lastDisplay.set("ABCD");

    const fetchSpy = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(new Response("Unavailable", { status: 503 }))
      .mockResolvedValueOnce(new Response("Not found", { status: 404 }))
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ code: "WXYZ", displayToken: "tok-wxyz" }), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        }),
      );
    vi.stubGlobal("fetch", fetchSpy);

    await act(async () => {
      root.render(createElement(AutoHost));
      await Promise.resolve();
    });
    expect(fetchSpy).toHaveBeenCalledTimes(1);
    expect(routerReplace).not.toHaveBeenCalled();

    // Next retry sees 404 -> now legitimately creates a new room
    await act(async () => {
      await vi.advanceTimersByTimeAsync(5000);
    });
    expect(fetchSpy).toHaveBeenCalledTimes(3);
    expect(fetchSpy.mock.calls[2][0]).toBe("/api/rooms");
    expect(routerReplace).toHaveBeenCalledWith("/tv/WXYZ");
  });

  it("shows a server-error message on 500 and falls back to creating a new room after 6 retries", async () => {
    vi.useFakeTimers();
    displays.set("ABCD", "tok-abcd");
    lastDisplay.set("ABCD");

    const fetchSpy = vi.fn<typeof fetch>().mockImplementation(async (input) => {
      if (input === "/api/rooms") {
        return new Response(JSON.stringify({ code: "NEW1", displayToken: "tok-new1" }), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        });
      }
      return new Response("Internal Server Error", { status: 500 });
    });
    vi.stubGlobal("fetch", fetchSpy);

    await act(async () => {
      root.render(createElement(AutoHost));
      await Promise.resolve();
    });

    expect(fetchSpy).toHaveBeenCalledTimes(1);
    expect(container.textContent).not.toContain("Can't reach the server");
    expect(container.textContent).toContain("Retrying");
    expect(routerReplace).not.toHaveBeenCalled();

    // Advance through 5 retries -> still retrying GET, no POST yet
    for (let i = 0; i < 5; i++) {
      await act(async () => {
        await vi.advanceTimersByTimeAsync(5000);
      });
    }
    expect(fetchSpy.mock.calls.every((c) => c[0] === "/api/rooms/ABCD")).toBe(true);
    expect(routerReplace).not.toHaveBeenCalled();

    // 6th retry still gets 500 -> falls back to POST /api/rooms
    await act(async () => {
      await vi.advanceTimersByTimeAsync(5000);
    });
    expect(fetchSpy.mock.calls.some((c) => c[0] === "/api/rooms")).toBe(true);
    expect(routerReplace).toHaveBeenCalledWith("/tv/NEW1");
  });

  it("treats non-retryable 4xx (e.g. 410) as none, while retrying 408 and 429", async () => {
    vi.useFakeTimers();
    displays.set("ABCD", "tok-abcd");
    lastDisplay.set("ABCD");

    const fetchSpy = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(new Response("Timeout", { status: 408 }))
      .mockResolvedValueOnce(new Response("Too Many Requests", { status: 429 }))
      .mockResolvedValueOnce(new Response("Gone", { status: 410 }))
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ code: "NEW2", displayToken: "tok-new2" }), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        }),
      );
    vi.stubGlobal("fetch", fetchSpy);

    await act(async () => {
      root.render(createElement(AutoHost));
      await Promise.resolve();
    });
    // 408 retries
    expect(fetchSpy).toHaveBeenCalledTimes(1);
    expect(routerReplace).not.toHaveBeenCalled();

    // 429 retries
    await act(async () => {
      await vi.advanceTimersByTimeAsync(5000);
    });
    expect(fetchSpy).toHaveBeenCalledTimes(2);
    expect(routerReplace).not.toHaveBeenCalled();

    // 410 -> none -> creates a fresh room
    await act(async () => {
      await vi.advanceTimersByTimeAsync(5000);
    });
    expect(fetchSpy).toHaveBeenCalledTimes(4);
    expect(fetchSpy.mock.calls[3][0]).toBe("/api/rooms");
    expect(routerReplace).toHaveBeenCalledWith("/tv/NEW2");
  });
});

// ---------------------------------------------------------------------------
// P2-8: Host awayHostId snap-back + HostMenu preservation + wakeLock hidden guard

describe("P2-8: Stand-in host snap-back protection and wakeLock visibility guard", () => {
  it("clears awayHostId when stand-in host uses HostMenu actions (sound, lateJoin, removePlayer, endGame, backToLobby)", () => {
    const scenarios: Array<{ label: string; actAsStandIn: (r: ReturnType<typeof makeRoom>) => void }> = [
      {
        label: "sound",
        actAsStandIn: (r) => r.act("p1", { type: "sound", patch: { muted: true } }, r.present(["p0"])),
      },
      {
        label: "lateJoin",
        actAsStandIn: (r) => r.act("p1", { type: "lateJoin", allow: false }, r.present(["p0"])),
      },
      {
        label: "removePlayer",
        actAsStandIn: (r) => r.act("p1", { type: "removePlayer", playerId: "p2" }, r.present(["p0"])),
      },
      {
        label: "endGame",
        actAsStandIn: (r) => {
          r.act("p1", { type: "endGame" }, r.present(["p0"]));
        },
      },
      {
        label: "backToLobby",
        actAsStandIn: (r) => {
          r.act("p1", { type: "backToLobby" }, r.present(["p0"]));
        },
      },
    ];

    for (const sc of scenarios) {
      const r = makeRoom(3);
      const inGame = sc.label === "endGame" || sc.label === "backToLobby";
      if (inGame) {
        r.act("p0", { type: "startGame" });
      }
      r.tick(CONNECTED_MS + 1, ["p0"]);
      r.tick(inGame ? HOST_GRACE_PLAYING_MS : HOST_GRACE_MS, ["p0"]);
      expect(r.hub.hostId, sc.label).toBe("p1");
      expect(r.hub.awayHostId, sc.label).toBe("p0");

      sc.actAsStandIn(r);
      expect(r.hub.awayHostId, sc.label).toBeNull();

      // Original host p0 returns -> p1 remains host
      r.tick(1000);
      expect(r.hub.hostId, sc.label).toBe("p1");
    }
  });

  it("keeps HostMenu mounted with a clear handoff notice instead of unmounting mid-tap if host snaps back", async () => {
    const r = makeRoom(3);
    r.tick(CONNECTED_MS + 1, ["p0"]);
    r.tick(HOST_GRACE_MS, ["p0"]);
    expect(r.hub.hostId).toBe("p1");

    seats.set("ROOM", { token: "t1", playerId: "p1" });
    mockHub = { ...r.view("p1"), code: "ROOM" };
    await act(async () => root.render(createElement(PlayPage)));

    // Stand-in host opens HostMenu
    const gearBtn = container.querySelector('button[aria-label="Host menu"]') as HTMLButtonElement;
    expect(gearBtn).not.toBeNull();
    await act(async () => gearBtn.click());
    expect(container.querySelector('[role="dialog"][aria-label="Host menu"]')).not.toBeNull();

    // Original host p0 reconnects and snaps host back while p1 has HostMenu open
    r.tick(1000);
    expect(r.hub.hostId).toBe("p0");
    mockHub = { ...r.view("p1"), code: "ROOM" };
    await act(async () => root.render(createElement(PlayPage)));

    // Dialog stays up with a handoff notice (no abrupt disappearance mid-tap)
    const dialog = container.querySelector('[role="dialog"][aria-label="Host menu"]');
    expect(dialog).not.toBeNull();
    expect(dialog!.textContent).toContain("P0 is host now");

    // Dismissing cleans up menuOpen so becoming host again later does NOT auto-pop HostMenu
    const gotIt = [...dialog!.querySelectorAll("button")].find((b) => b.textContent?.includes("Got it"))!;
    await act(async () => gotIt.click());
    expect(container.querySelector('[role="dialog"][aria-label="Host menu"]')).toBeNull();

    r.act("p0", { type: "passHost", playerId: "p1" });
    mockHub = { ...r.view("p1"), code: "ROOM" };
    await act(async () => root.render(createElement(PlayPage)));
    expect(container.querySelector('[role="dialog"][aria-label="Host menu"]')).toBeNull();
  });

  it("clears an open confirm dialog when host is lost so it does not reappear if host returns", async () => {
    const r = makeRoom(3);
    r.act("p0", { type: "startGame" });
    seats.set("ROOM", { token: "t0", playerId: "p0" });
    mockHub = { ...r.view("p0"), code: "ROOM" };
    await act(async () => root.render(createElement(PlayPage)));

    // Host opens HostMenu and opens the "End this game?" confirm dialog
    const gearBtn = container.querySelector('button[aria-label="Host menu"]') as HTMLButtonElement;
    await act(async () => gearBtn.click());
    const endBtn = [...container.querySelectorAll("button")].find((b) =>
      b.textContent?.includes("End now and crown the leader"),
    )!;
    await act(async () => endBtn.click());
    expect(document.body.querySelector('[role="alertdialog"]')?.textContent).toContain("End this game?");

    // Host passes to p1 while p0 keeps HostMenu open -> confirm dialog is hidden and cleared
    r.act("p0", { type: "passHost", playerId: "p1" });
    mockHub = { ...r.view("p0"), code: "ROOM" };
    await act(async () => root.render(createElement(PlayPage)));
    expect(container.textContent).toContain("P1 is host now");
    expect(document.body.querySelector('[role="alertdialog"]')).toBeNull();

    // Host returns to p0 while HostMenu is still open -> stale confirm dialog must NOT reappear
    r.act("p1", { type: "passHost", playerId: "p0" });
    mockHub = { ...r.view("p0"), code: "ROOM" };
    await act(async () => root.render(createElement(PlayPage)));
    expect(container.querySelector('[role="dialog"][aria-label="Host menu"]')).not.toBeNull();
    expect(document.body.querySelector('[role="alertdialog"]')).toBeNull();
  });

  it("does not request a screen wakeLock while the tab is hidden", async () => {
    const release = vi.fn(async () => {});
    const request = vi.fn(async () => ({ release }));
    Object.defineProperty(navigator, "wakeLock", {
      value: { request },
      configurable: true,
    });

    let visState: DocumentVisibilityState = "hidden";
    Object.defineProperty(document, "visibilityState", {
      get: () => visState,
      configurable: true,
    });

    const r = makeRoom(2);
    seats.set("ROOM", { token: "t0", playerId: "p0" });
    mockHub = { ...r.view("p0"), code: "ROOM" };

    // Mounted while hidden -> must NOT request wakeLock
    await act(async () => root.render(createElement(PlayPage)));
    expect(request).not.toHaveBeenCalled();

    // Becomes visible -> requests wakeLock once
    visState = "visible";
    await act(async () => {
      document.dispatchEvent(new Event("visibilitychange"));
    });
    expect(request).toHaveBeenCalledTimes(1);

    // Transitions back to hidden -> must NOT request wakeLock again
    visState = "hidden";
    await act(async () => {
      document.dispatchEvent(new Event("visibilitychange"));
    });
    expect(request).toHaveBeenCalledTimes(1);
  });
});

// ---------------------------------------------------------------------------
// P2-9: Balanced "Top picks" 2-column grid with default selectedGame "sway"

describe("P2-9: Balanced Top picks 2-column grid including Sway", () => {
  it("renders an even number of cards (no orphan 7th card) on Top picks with default selectedGame 'sway', and keeps Sway as a top pick", async () => {
    const r = makeRoom(3);
    expect(r.hub.selectedGame).toBe("sway");
    seats.set("ROOM", { token: "t0", playerId: "p0" });
    mockHub = { ...r.view("p0"), code: "ROOM" };

    await act(async () => root.render(createElement(PlayPage)));

    const cards = [...container.querySelectorAll('[role="radiogroup"][aria-label="Games"] button[role="radio"]')];
    expect(cards.length % 2).toBe(0);
    expect(cards.some((c) => c.textContent?.includes("Sway"))).toBe(true);

    // Selecting another top pick still keeps Sway in Top picks with an even grid
    r.act("p0", { type: "selectGame", game: "trivia" });
    mockHub = { ...r.view("p0"), code: "ROOM" };
    await act(async () => root.render(createElement(PlayPage)));

    const cardsAfter = [
      ...container.querySelectorAll('[role="radiogroup"][aria-label="Games"] button[role="radio"]'),
    ];
    expect(cardsAfter.length % 2).toBe(0);
    expect(cardsAfter.some((c) => c.textContent?.includes("Sway"))).toBe(true);
  });

  it("keeps an even 2-column grid with no orphan when selectedGame is not a Top pick (twotruths)", async () => {
    const r = makeRoom(3, (h) => {
      h.selectedGame = "twotruths";
    });
    seats.set("ROOM", { token: "t0", playerId: "p0" });
    mockHub = { ...r.view("p0"), code: "ROOM" };

    await act(async () => root.render(createElement(PlayPage)));

    const gridCards = [...container.querySelectorAll('.grid-cols-2 button[role="radio"]')];
    expect(gridCards.length).toBeGreaterThan(0);
    expect(gridCards.length % 2).toBe(0);

    // Two Truths & a Lie is still visible and checked in the Games radiogroup
    const allCards = [
      ...container.querySelectorAll('[role="radiogroup"][aria-label="Games"] button[role="radio"]'),
    ];
    const selectedCard = allCards.find((c) => c.getAttribute("aria-checked") === "true");
    expect(selectedCard?.textContent).toContain("Two Truths & a Lie");
  });
});
