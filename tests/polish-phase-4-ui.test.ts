// @vitest-environment happy-dom
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { HubView } from "@/lib/hub/view";
import type { GolfState, GolfView } from "@/games/sports/golf";
import type { PoolState, PoolView } from "@/games/sports/pool";
import { makeRoom, type TestRoom } from "./helpers";

const routerPush = vi.fn();
const routerReplace = vi.fn();
const mockSend = vi.fn(async () => true);
let mockHub: HubView | null = null;
let mockCountdown: { seconds: number; paused: boolean } | null = null;
let mockSeat: { token: string; playerId: string } | null = { token: "t0", playerId: "p0" };
const sfxSpies: Record<string, ReturnType<typeof vi.fn>> = {};
const getSfxSpy = (name: string) => (sfxSpies[name] ??= vi.fn());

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
      serverNow: () => mockHub?.now ?? Date.now(),
      joinOrigin: "https://party.test",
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
  sfx: new Proxy(
    {},
    {
      get: (_target, prop: string) => getSfxSpy(prop),
    },
  ),
}));

vi.mock("@/lib/client/music", () => ({
  duck: vi.fn(),
  resumeMusic: vi.fn(),
  setMusicScene: vi.fn(),
  setMood: vi.fn(),
  setPaused: vi.fn(),
  setUrgent: vi.fn(),
}));

import PlayPage from "@/app/play/[code]/page";
import { GolfPhone, PoolPhone } from "@/games/sports/screens";
import * as gameComponents from "@/components/game";
import { resetPhoneAudioForTests } from "@/lib/client/phoneAudio";

let root: Root;
let container: HTMLDivElement;

function stubMatchMedia(desktop: boolean, matchPxFallback = false) {
  const listeners = new Set<() => void>();
  let matches = desktop;
  const mql = {
    media: "(min-width: 64rem)",
    get matches() {
      return matches;
    },
    addEventListener: (_type: string, fn: () => void) => listeners.add(fn),
    removeEventListener: (_type: string, fn: () => void) => listeners.delete(fn),
    addListener: (fn: () => void) => listeners.add(fn),
    removeListener: (fn: () => void) => listeners.delete(fn),
    dispatchEvent: () => true,
  };
  const spy = vi.fn((query: string) => {
    if (query === "(min-width: 64rem)") return mql;
    if (query === "(min-width: 1024px)") return { ...mql, media: query, matches: matchPxFallback };
    return { ...mql, media: query, matches: false };
  });
  vi.stubGlobal("matchMedia", spy);
  return {
    spy,
    setDesktop(next: boolean) {
      matches = next;
      for (const fn of listeners) fn();
    },
  };
}

function gameAct(r: TestRoom, who: string, action: object) {
  r.game(who, { ...action, phaseId: r.state<{ phaseId: number }>().phaseId });
}

beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  resetPhoneAudioForTests();
  localStorage.clear();
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
  mockHub = null;
  mockCountdown = null;
  mockSeat = { token: "t0", playerId: "p0" };
  mockSend.mockReset().mockResolvedValue(true);
  for (const fn of Object.values(sfxSpies)) fn.mockClear();
  stubMatchMedia(true);
});

afterEach(async () => {
  await act(async () => root.unmount());
  container.remove();
  vi.unstubAllGlobals();
});

describe("Phase 4 Item 1: G9 part 2 desktop lg: split-screen layout at /play/[code]", () => {
  it("renders a scaled CSS-contained shared screen pane beside the controller on desktop in noTv rooms without an iframe, keeps single <main>, and never triggers sports audio", async () => {
    const r = makeRoom(3, (h) => {
      h.selectedGame = "minigolf";
      h.noTv = true;
    });
    r.act("p0", { type: "startGame" });
    r.tick(5000);
    // Have p1 shoot so a live golf shot exists while split-screen is open.
    gameAct(r, "p1", { type: "shoot", angle: 0, power: 50, stroke: 0 });
    const golfState = r.state<GolfState>();
    r.clock.now = golfState.players.p1.shot!.at + 100;

    mockHub = { ...r.view("p0"), code: "ROOM" };
    mockCountdown = { seconds: 90, paused: false };

    await act(async () => root.render(createElement(PlayPage)));

    const main = container.querySelector("main")!;
    expect(main.className).toContain("lg:grid");
    expect(container.querySelectorAll("main")).toHaveLength(1);
    expect(container.querySelector('[data-pane="controller"]')).not.toBeNull();

    const aside = container.querySelector('aside[aria-label="Shared room screen"]');
    expect(aside).not.toBeNull();

    // Renders directly inside a scaled 1024x640 CSS-contained stage — NO duplicate iframe app load.
    expect(aside!.querySelector("iframe")).toBeNull();
    const scaled = aside!.querySelector("[data-room-screen-scale]") as HTMLElement | null;
    expect(scaled).not.toBeNull();
    expect(scaled!.style.width).toBe("1024px");
    expect(scaled!.style.height).toBe("640px");
    expect(scaled!.style.transform).toMatch(/^scale\(/);

    const stage = scaled!.querySelector("[data-room-screen-stage]") as HTMLElement | null;
    expect(stage).not.toBeNull();
    expect(stage!.className).toContain("embedded-tv");
    expect(stage!.textContent).toContain("Mini Golf");
    expect(stage!.textContent).toContain("ROOM");

    // Must keep TV stage isolated from the phone controller (no .stage-blobs / no fixed urgent-edge bleed).
    expect(container.querySelector(".stage-blobs")).toBeNull();
    expect(container.querySelector(".urgent-edge")).toBeNull();
    // And with phone audio off by default for non-creator device, split-screen mirror passes audio={false} and does not trigger sports SFX.
    expect(getSfxSpy("putt")).not.toHaveBeenCalled();

    // User can hide split-screen and bring it back from TopBar.
    const hideBtn = aside!.querySelector('button[aria-label="Hide split screen"]') as HTMLButtonElement;
    await act(async () => hideBtn.click());
    expect(container.querySelector('aside[aria-label="Shared room screen"]')).toBeNull();
    expect(container.querySelector("main")!.className).toContain("max-w-lg");

    const showBtn = container.querySelector('button[aria-label="Show split screen"]') as HTMLButtonElement;
    expect(showBtn).not.toBeNull();
    expect(showBtn.getAttribute("aria-pressed")).toBe("false");
    await act(async () => showBtn.click());
    expect(container.querySelector('aside[aria-label="Shared room screen"] [data-room-screen-stage]')).not.toBeNull();
    expect(container.querySelector("iframe")).toBeNull();
  });

  it("does not mount the split-screen pane below 64rem (even when 1024px would match at larger root font sizes), and lets desktop TV-room players opt in", async () => {
    const media = stubMatchMedia(false, true);
    const noTvRoom = makeRoom(3, (h) => {
      h.selectedGame = "trivia";
      h.noTv = true;
    });
    noTvRoom.act("p0", { type: "startGame" });
    mockHub = { ...noTvRoom.view("p0"), code: "ROOM" };

    await act(async () => root.render(createElement(PlayPage)));
    expect(media.spy).toHaveBeenCalledWith("(min-width: 64rem)");
    expect(media.spy).not.toHaveBeenCalledWith("(min-width: 1024px)");
    expect(container.querySelector('aside[aria-label="Shared room screen"]')).toBeNull();
    expect(container.querySelector("iframe")).toBeNull();
    expect(container.querySelector("[data-room-screen-stage]")).toBeNull();
    expect(container.querySelector("main")!.className).toContain("max-w-lg");

    // Resizing up to desktop opens split-screen automatically for noTv rooms.
    await act(async () => media.setDesktop(true));
    expect(container.querySelector('aside[aria-label="Shared room screen"] [data-room-screen-stage]')).not.toBeNull();
    expect(container.querySelector("iframe")).toBeNull();

    // Switching to a TV room (noTv: false) defaults split-screen to closed, with opt-in toggle in TopBar.
    const tvRoom = makeRoom(3, (h) => {
      h.selectedGame = "trivia";
      h.noTv = false;
    });
    tvRoom.act("p0", { type: "startGame" });
    mockHub = { ...tvRoom.view("p0"), code: "ROOM" };
    await act(async () => root.render(createElement(PlayPage)));
    expect(container.querySelector('aside[aria-label="Shared room screen"]')).toBeNull();

    const showBtn = container.querySelector('button[aria-label="Show split screen"]') as HTMLButtonElement;
    await act(async () => showBtn.click());
    expect(container.querySelector('aside[aria-label="Shared room screen"] [data-room-screen-stage]')).not.toBeNull();
    expect(container.querySelector("iframe")).toBeNull();
  });
});

describe("Phase 4 Item 2: Miss #9 Mini Golf ghosted opponents on GolfPhone", () => {
  it("renders ghosted opponent balls alongside my own ball, animates live opponent shots, and keeps showing opponents after p.done", async () => {
    const r = makeRoom(3, (h) => {
      h.selectedGame = "minigolf";
      h.noTv = true;
    });
    r.act("p0", { type: "startGame" });
    r.tick(5000);

    // p1 takes a shot that is mid-flight right now; p2 stays at the tee.
    gameAct(r, "p1", { type: "shoot", angle: 0, power: 40, stroke: 0 });
    const s = r.state<GolfState>();
    const shot = s.players.p1.shot!;
    const startX = s.courseEpoch ? shot.frames[0].balls[0].x : 0;
    const endX = shot.frames.at(-1)!.balls[0].x;
    // Freeze clock mid-shot so animated() samples an in-flight position.
    r.clock.now = shot.at + Math.round((shot.duration * 1000) / 2);

    const hub = r.view("p0");
    const game = hub.game!.view as GolfView;

    await act(async () =>
      root.render(
        createElement(GolfPhone, {
          hub,
          game,
          sendGame: mockSend,
          seconds: 100,
        }),
      ),
    );

    const svg = container.querySelector("svg.golf-board")!;
    expect(svg).not.toBeNull();

    const allBallGroups = [...svg.querySelectorAll("g[data-ball-id]")];
    // 2 ghost opponents + 1 my ball = 3 balls rendered.
    expect(allBallGroups).toHaveLength(3);
    const ghosts = [...svg.querySelectorAll('g[data-ghost="true"]')];
    expect(ghosts).toHaveLength(2);
    // Ghost balls render first (underneath) and my ball (id=0) renders last (on top).
    expect(allBallGroups.at(-1)!.getAttribute("data-ball-id")).toBe("0");
    expect(allBallGroups.at(-1)!.getAttribute("data-ghost")).toBeNull();
    // Ghost balls are faded while actively aiming; p1's far-away ghost shows its label,
    // while p2's ghost sitting at the tee under p0's own ball hides its label to avoid overlap.
    expect(Number(ghosts[0].getAttribute("opacity"))).toBeLessThan(0.6);
    expect(svg.textContent).toContain("P1");
    expect(svg.textContent).not.toContain("P2");

    // Verify p1's ghost ball is at an in-flight x between startX and endX.
    const p1Ghost = ghosts.find((g) => g.textContent?.includes("P1"))!;
    const match = /translate\(([^,]+),([^)]+)\)/.exec(p1Ghost.getAttribute("transform") ?? "");
    expect(match).not.toBeNull();
    const midX = Number(match![1]);
    expect(midX).toBeGreaterThan(startX);
    expect(midX).toBeLessThan(endX);

    // Moving p2 within one ball width (<= 24 units) of p0 keeps its label hidden;
    // moving it past one ball width (> 24 units) reveals its label.
    const nearGame: GolfView = {
      ...game,
      players: {
        ...game.players,
        p2: { ...game.players.p2, ball: { x: game.me!.ball.x + 20, y: game.me!.ball.y } },
      },
    };
    await act(async () =>
      root.render(
        createElement(GolfPhone, { hub, game: nearGame, sendGame: mockSend, seconds: 100 }),
      ),
    );
    expect(container.querySelector("svg.golf-board")!.textContent).not.toContain("P2");

    const clearGame: GolfView = {
      ...game,
      players: {
        ...game.players,
        p2: { ...game.players.p2, ball: { x: game.me!.ball.x + 30, y: game.me!.ball.y } },
      },
    };
    await act(async () =>
      root.render(
        createElement(GolfPhone, { hub, game: clearGame, sendGame: mockSend, seconds: 100 }),
      ),
    );
    expect(container.querySelector("svg.golf-board")!.textContent).toContain("P2");

    // Now p0 holes out (p.done = true, time >= p.until) while p1 & p2 are still playing.
    gameAct(r, "p0", { type: "shoot", angle: 0, power: 62, stroke: 0 });
    expect(s.players.p0.holed).toBe(true);
    r.clock.now = s.players.p0.until + 100;

    const afterDoneHub = r.view("p0");
    const afterDoneGame = afterDoneHub.game!.view as GolfView;
    await act(async () =>
      root.render(
        createElement(GolfPhone, {
          hub: afterDoneHub,
          game: afterDoneGame,
          sendGame: mockSend,
          seconds: 90,
        }),
      ),
    );

    expect(container.textContent).toContain("In 1!");
    const svgAfter = container.querySelector("svg.golf-board")!;
    expect(svgAfter).not.toBeNull();
    // My ball is holed (sunk), while both opponents' ghosted balls remain visible with boosted opacity and labels.
    expect(svgAfter.querySelector('g[data-ball-id="0"]')).toBeNull();
    const ghostsAfter = [...svgAfter.querySelectorAll('g[data-ghost="true"]')];
    expect(ghostsAfter).toHaveLength(2);
    expect(Number(ghostsAfter[0].getAttribute("opacity"))).toBeGreaterThan(0.6);
    expect(svgAfter.textContent).toContain("P2");
  });

  it("shows active players' ghosted balls to a late joiner waiting for the next hole", async () => {
    const r = makeRoom(2, (h) => {
      h.selectedGame = "minigolf";
      h.noTv = true;
    });
    r.act("p0", { type: "startGame" });
    r.tick(5000);
    r.hub.players.push({ ...r.hub.players[1], id: "late", name: "Latecomer" });

    const lateHub = r.view("late");
    const lateGame = lateHub.game!.view as GolfView;

    await act(async () =>
      root.render(
        createElement(GolfPhone, {
          hub: lateHub,
          game: lateGame,
          sendGame: mockSend,
          seconds: 90,
        }),
      ),
    );

    expect(container.textContent).toContain("You're in for the next hole");
    expect(container.textContent).toContain("Watch your room screen for now.");
    const ghosts = container.querySelectorAll('svg.golf-board g[data-ghost="true"]');
    expect(ghosts).toHaveLength(2);
  });
});

describe("Phase 4 Item 3: G10 Pool late-joiner 'Spectating this rack' banner", () => {
  it("shows 'Spectating this rack' banner for late joiners (g.me === -1) in single-rack and 3-rack matches, and hides it for seated players", async () => {
    const r1 = makeRoom(2, (h) => {
      h.selectedGame = "pool";
      h.gameSettings.pool = { racks: 1, seconds: 45 };
    });
    r1.act("p0", { type: "startGame" });
    r1.hub.players.push({ ...r1.hub.players[1], id: "late", name: "Late" });

    // Ready phase — late joiner sees banner.
    const lateReadyHub = r1.view("late");
    await act(async () =>
      root.render(
        createElement(PoolPhone, {
          hub: lateReadyHub,
          game: lateReadyHub.game!.view as PoolView,
          sendGame: mockSend,
          seconds: 4,
        }),
      ),
    );
    expect(container.querySelector('[role="status"]')?.textContent).toContain("Spectating this rack");
    expect(container.textContent).toContain("You'll be in the next game.");

    // Turn phase — late joiner sees banner; seated player does not.
    r1.tick(5000);
    const lateTurnHub = r1.view("late");
    await act(async () =>
      root.render(
        createElement(PoolPhone, {
          hub: lateTurnHub,
          game: lateTurnHub.game!.view as PoolView,
          sendGame: mockSend,
          seconds: 40,
        }),
      ),
    );
    expect(container.querySelector('[role="status"]')?.textContent).toContain("Spectating this rack");

    const seatedHub = r1.view("p0");
    await act(async () =>
      root.render(
        createElement(PoolPhone, {
          hub: seatedHub,
          game: seatedHub.game!.view as PoolView,
          sendGame: mockSend,
          seconds: 40,
        }),
      ),
    );
    expect(container.textContent).not.toContain("Spectating this rack");

    // 3-rack match — late joiner is told they'll join a team on the next rack, and banner disappears in rack 2.
    const r3 = makeRoom(2, (h) => {
      h.selectedGame = "pool";
      h.gameSettings.pool = { racks: 3, seconds: 45 };
    });
    r3.act("p0", { type: "startGame" });
    r3.tick(5000);
    r3.hub.players.push({ ...r3.hub.players[1], id: "late", name: "Late" });

    const late3Hub = r3.view("late");
    await act(async () =>
      root.render(
        createElement(PoolPhone, {
          hub: late3Hub,
          game: late3Hub.game!.view as PoolView,
          sendGame: mockSend,
          seconds: 40,
        }),
      ),
    );
    expect(container.textContent).toContain("Spectating this rack");
    expect(container.textContent).toContain("You'll join a team on the next rack.");

    // Settle rack 1 (wins: [1, 0]) -> between racks, next rack is guaranteed -> still promises next rack.
    const ps = r3.state<PoolState>();
    ps.phase = "rolling";
    ps.pending = { foul: null, keep: false, winner: 0 };
    ps.timer = { endsAt: r3.clock.now + 1, pausedMs: null, total: 1 };
    r3.tick(1);
    expect(ps.phase).toBe("rack");
    const betweenRacksHub = r3.view("late");
    await act(async () =>
      root.render(
        createElement(PoolPhone, {
          hub: betweenRacksHub,
          game: betweenRacksHub.game!.view as PoolView,
          sendGame: mockSend,
          seconds: null,
        }),
      ),
    );
    expect(container.textContent).toContain("You'll join a team on the next rack.");

    // Host starts rack 2 -> "late" is enrolled and no longer spectating.
    gameAct(r3, "p0", { type: "advance" });
    r3.tick(5000);

    const enrolledHub = r3.view("late");
    const enrolledGame = enrolledHub.game!.view as PoolView;
    expect(enrolledGame.me).not.toBe(-1);
    await act(async () =>
      root.render(
        createElement(PoolPhone, {
          hub: enrolledHub,
          game: enrolledGame,
          sendGame: mockSend,
          seconds: 40,
        }),
      ),
    );
    expect(container.textContent).not.toContain("Spectating this rack");

    // A new late joiner arriving during rack 2 (wins: [1, 0]) sees softened copy because Team 1 can clinch now.
    r3.hub.players.push({ ...r3.hub.players[1], id: "late2", name: "Late2" });
    const rack2LateHub = r3.view("late2");
    await act(async () =>
      root.render(
        createElement(PoolPhone, {
          hub: rack2LateHub,
          game: rack2LateHub.game!.view as PoolView,
          sendGame: mockSend,
          seconds: 40,
        }),
      ),
    );
    expect(container.textContent).toContain("Spectating this rack");
    expect(container.textContent).toContain("You'll join a team if there's another rack.");
    expect(container.textContent).not.toContain("You'll join a team on the next rack.");

    // Settle rack 2 for Team 2 (wins: [1, 1]) -> start deciding rack 3 -> another late joiner arriving on rack 3
    // cannot join a next rack because this rack always decides the match.
    ps.phase = "rolling";
    ps.pending = { foul: null, keep: false, winner: 1 };
    ps.timer = { endsAt: r3.clock.now + 1, pausedMs: null, total: 1 };
    r3.tick(1);
    expect(ps.phase).toBe("rack");
    gameAct(r3, "p0", { type: "advance" });
    r3.tick(5000);
    r3.hub.players.push({ ...r3.hub.players[1], id: "late3", name: "Late3" });
    const rack3LateHub = r3.view("late3");
    await act(async () =>
      root.render(
        createElement(PoolPhone, {
          hub: rack3LateHub,
          game: rack3LateHub.game!.view as PoolView,
          sendGame: mockSend,
          seconds: 40,
        }),
      ),
    );
    expect(container.textContent).toContain("Spectating this rack");
    expect(container.textContent).toContain("You'll be in the next game.");
    expect(container.textContent).not.toContain("next rack");
  });
});

describe("Phase 4 Item 4: Miss #11 stateless tv(noTv) replaces global mutable setNoTv()", () => {
  it("removes setNoTv and keeps copy isolated per hub.noTv when TV and no-TV views render side-by-side", async () => {
    expect("setNoTv" in gameComponents).toBe(false);
    expect(gameComponents.tv(false)).toBe("the TV");
    expect(gameComponents.tv(true)).toBe("your room screen");

    // Render two PoolPhone components simultaneously with different hub.noTv values.
    const tvRoom = makeRoom(2, (h) => {
      h.selectedGame = "pool";
      h.noTv = false;
    });
    tvRoom.act("p0", { type: "startGame" });
    tvRoom.tick(5000);

    const noTvRoom = makeRoom(2, (h) => {
      h.selectedGame = "pool";
      h.noTv = true;
    });
    noTvRoom.act("p0", { type: "startGame" });
    noTvRoom.tick(5000);

    // p1 is waiting while p0 shoots, so both render `Watch the current shooter on ${tv(noTv)}.`
    const tvHub = tvRoom.view("p1");
    const noTvHub = noTvRoom.view("p1");

    await act(async () =>
      root.render(
        createElement(
          "div",
          null,
          createElement(
            "div",
            { id: "tv-room" },
            createElement(PoolPhone, { hub: tvHub, game: tvHub.game!.view as PoolView, sendGame: mockSend, seconds: 40 }),
          ),
          createElement(
            "div",
            { id: "notv-room" },
            createElement(PoolPhone, { hub: noTvHub, game: noTvHub.game!.view as PoolView, sendGame: mockSend, seconds: 40 }),
          ),
        ),
      ),
    );

    expect(container.querySelector("#tv-room")!.textContent).toContain("Watch the current shooter on the TV.");
    expect(container.querySelector("#notv-room")!.textContent).toContain("Watch the current shooter on your room screen.");
  });
});
