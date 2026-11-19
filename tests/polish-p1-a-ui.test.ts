// @vitest-environment happy-dom
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { HubView } from "@/lib/hub/view";
import type { ArcadeView, State as ArcadeState } from "@/games/arcade/module";
import type { GolfState, GolfView } from "@/games/sports/golf";
import type { PoolState, PoolView } from "@/games/sports/pool";
import type { SwayView } from "@/games/sway/view";
import { makeRoom, type TestRoom } from "./helpers";

const routerPush = vi.fn();
const routerReplace = vi.fn();
const mockSend = vi.fn(async () => true);
let mockHub: HubView | null = null;
let mockCountdown: { seconds: number; paused: boolean } | null = null;
let mockSeat: { token: string; playerId: string } | null = { token: "t0", playerId: "p0" };
let mockDisplayToken: string | null = null;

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
  displays: {
    get: () => mockDisplayToken,
    set: vi.fn(),
  },
  lastDisplay: { get: () => null, set: vi.fn(), clear: vi.fn() },
  profile: { get: () => null, set: vi.fn() },
  houseKey: () => "mock-house-key-1234567890",
  clientId: () => "test-client-id",
  useStored: <T,>(fn: () => T) => fn(),
}));

vi.mock("@/lib/client/device", () => ({
  deviceKind: () => "unsure",
  isTvUserAgent: () => false,
  rememberTv: vi.fn(),
  forgetTv: vi.fn(),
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
      get: () => vi.fn(),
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

import Join from "@/app/join/page";
import { JoinForm } from "@/app/play/[code]/JoinForm";
import PlayPage from "@/app/play/[code]/page";
import { HostMenu } from "@/app/play/[code]/HostMenu";
import { ProfileSheet } from "@/app/play/[code]/ProfileSheet";
import { RoomScreen } from "@/app/play/[code]/RoomScreen";
import { Invite } from "@/app/play/[code]/InviteCard";
import TvPage from "@/app/tv/[code]/page";
import { DrawingPad } from "@/components/drawing";
import { AnswerBox } from "@/components/game";
import { HouseDeckList } from "@/components/HouseDeck";
import { PhoneRecap, TvRecap } from "@/components/recap";
import { extractRoomCode } from "@/lib/client/roomCode";
import { ArcadePhone } from "@/games/arcade/screens";
import { GolfTv, PoolPhone, PoolTv } from "@/games/sports/screens";
import { SwayTv } from "@/games/sway/Tv";

let root: Root;
let container: HTMLDivElement;

function setInputValue(input: HTMLInputElement, value: string) {
  const proto = Object.getPrototypeOf(input) as HTMLInputElement;
  const setter = Object.getOwnPropertyDescriptor(proto, "value")?.set;
  setter?.call(input, value);
  input.dispatchEvent(new Event("input", { bubbles: true }));
}

function tickPast(r: TestRoom, endsAt: number | null) {
  r.tick(Math.max(0, (endsAt ?? r.clock.now) - r.clock.now) + 100);
}

function startArcadePlay(game: "categorysprint" | "oneletter"): TestRoom {
  const r = makeRoom(2, (hub) => {
    hub.selectedGame = game;
  });
  r.act("p0", { type: "startGame" });
  const s = r.state<ArcadeState>();
  tickPast(r, s.timer.endsAt);
  return r;
}

beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
  mockHub = null;
  mockCountdown = null;
  mockSeat = { token: "t0", playerId: "p0" };
  mockDisplayToken = null;
  mockSend.mockReset();
  mockSend.mockResolvedValue(true);
  routerPush.mockReset();
  routerReplace.mockReset();
});

afterEach(async () => {
  await act(async () => root.unmount());
  container.remove();
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe("P1-1: CategorySprint and OneLetter keep input mounted and focused across submissions", () => {
  it("CategorySprint preserves the input DOM node and focus across word submissions", async () => {
    const r = startArcadePlay("categorysprint");
    const s = r.state<ArcadeState>();
    const letter = s.item.letter.toLowerCase();

    const sendGame = vi.fn(async (action: unknown) => {
      r.game("p0", action);
      return true;
    });

    const render = async () => {
      const hub = r.view("p0");
      await act(async () =>
        root.render(
          createElement(ArcadePhone, {
            hub,
            game: hub.game!.view as ArcadeView,
            sendGame,
            seconds: 40,
          }),
        ),
      );
    };

    await render();
    const inputBefore = container.querySelector("input") as HTMLInputElement;
    expect(inputBefore).not.toBeNull();
    inputBefore.focus();
    expect(document.activeElement).toBe(inputBefore);

    await act(async () => {
      setInputValue(inputBefore, `${letter}apple`);
    });
    const form = container.querySelector("form") as HTMLFormElement;
    await act(async () => {
      form.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
    });
    await render();

    const inputAfter = container.querySelector("input") as HTMLInputElement;
    expect(inputAfter).toBe(inputBefore);
    expect(document.activeElement).toBe(inputAfter);
    expect(inputAfter.value).toBe("");
    expect(container.textContent).toContain("1 answers saved");
  });

  it("OneLetter preserves the input DOM node and focus across ladder submissions", async () => {
    const r = startArcadePlay("oneletter");
    const s = r.state<ArcadeState>();
    const nextWord = s.item.ladder[1];
    expect(nextWord).toBeTruthy();

    const sendGame = vi.fn(async (action: unknown) => {
      r.game("p0", action);
      return true;
    });

    const render = async () => {
      const hub = r.view("p0");
      await act(async () =>
        root.render(
          createElement(ArcadePhone, {
            hub,
            game: hub.game!.view as ArcadeView,
            sendGame,
            seconds: 40,
          }),
        ),
      );
    };

    await render();
    const inputBefore = container.querySelector("input") as HTMLInputElement;
    expect(inputBefore).not.toBeNull();
    inputBefore.focus();
    expect(document.activeElement).toBe(inputBefore);

    await act(async () => {
      setInputValue(inputBefore, nextWord);
    });
    const form = container.querySelector("form") as HTMLFormElement;
    await act(async () => {
      form.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
    });
    await render();

    const inputAfter = container.querySelector("input") as HTMLInputElement;
    expect(inputAfter).toBe(inputBefore);
    expect(document.activeElement).toBe(inputAfter);
    expect(inputAfter.value).toBe("");
  });
});

describe("P1-3: /join invite URL paste extraction, room existence check, and JoinForm back-link", () => {
  it("extracts the room code when pasting an invite URL instead of turning into 'HTTP'", async () => {
    await act(async () => root.render(createElement(Join)));
    const input = container.querySelector("#code") as HTMLInputElement;

    await act(async () => {
      setInputValue(input, "https://masondudley.com/play/BCDF");
    });
    expect(input.value).toBe("BCDF");

    await act(async () => {
      setInputValue(input, "https://masondudley.com/tv/wxyz#v=spectator-token");
    });
    expect(input.value).toBe("WXYZ");

    await act(async () => {
      setInputValue(input, "https://masondudley.com/join");
    });
    expect(input.value).not.toBe("HTTP");
    expect(input.value).toBe("");
  });

  it("checks room existence before navigating from /join and shows an inline alert on 404", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(new Response(null, { status: 404 }))
      .mockResolvedValueOnce(new Response(null, { status: 200 }));
    vi.stubGlobal("fetch", fetchMock);

    await act(async () => root.render(createElement(Join)));
    const input = container.querySelector("#code") as HTMLInputElement;
    const form = container.querySelector("form") as HTMLFormElement;

    await act(async () => {
      setInputValue(input, "WXYZ");
    });
    await act(async () => {
      form.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
    });

    expect(fetchMock).toHaveBeenCalledWith("/api/rooms/WXYZ", expect.objectContaining({ method: "HEAD" }));
    expect(routerPush).not.toHaveBeenCalled();
    expect(container.querySelector('[role="alert"]')?.textContent).toContain("WXYZ");

    await act(async () => {
      setInputValue(input, "BCDF");
    });
    await act(async () => {
      form.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
    });
    expect(routerPush).toHaveBeenCalledWith("/play/BCDF");
  });

  it("JoinForm shows an 'Enter a different code' link back to /join when joining fails", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => new Response(JSON.stringify({ error: "Room not found." }), { status: 404 })),
    );

    await act(async () => root.render(createElement(JoinForm, { code: "WXYZ" })));
    const nameInput = container.querySelector("input") as HTMLInputElement;
    await act(async () => {
      setInputValue(nameInput, "Alice");
    });
    const form = container.querySelector("form") as HTMLFormElement;
    await act(async () => {
      form.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
    });

    const link = container.querySelector('a[href="/join"]');
    expect(link).not.toBeNull();
    expect(link!.textContent).toContain("Enter a different code");
  });
});

describe("P1-5: safe-area insets on fixed and sticky mobile chrome", () => {
  it("applies safe-area-inset padding to TopBar, DrawingPad header, RoomScreen modal header, HostMenu, and ProfileSheet", async () => {
    const r = makeRoom(2);
    mockHub = r.view("p0");
    await act(async () => root.render(createElement(PlayPage)));

    const topBar = container.querySelector("header")!;
    expect(topBar.className).toContain("safe-area-inset-top");
    expect(topBar.className).toContain("safe-area-inset-left");
    expect(topBar.className).toContain("safe-area-inset-right");

    await act(async () =>
      root.render(
        createElement(DrawingPad, {
          draftKey: "test-pad",
          prompt: "A cat",
          seconds: 30,
          paused: false,
          onSubmit: async () => true,
        }),
      ),
    );
    const padHeader = container.querySelector('[aria-label="Whiteboard"] > div:first-child')!;
    expect(padHeader.className).toContain("safe-area-inset-top");

    await act(async () =>
      root.render(
        createElement(RoomScreen, {
          code: "ROOM",
          view: r.view("p0"),
          serverNow: () => Date.now(),
        }),
      ),
    );
    const openRoomBtn = [...container.querySelectorAll("button")].find((b) =>
      b.textContent?.includes("Room screen"),
    )!;
    await act(async () => openRoomBtn.click());
    const roomModalHeader = container.querySelector('[role="dialog"][aria-label="Room screen"] > div:first-child')!;
    expect(roomModalHeader.className).toContain("safe-area-inset-top");

    await act(async () =>
      root.render(
        createElement(HostMenu, {
          view: r.view("p0"),
          send: mockSend,
          sendGame: mockSend,
          token: "t0",
          onClose: vi.fn(),
        }),
      ),
    );
    const hostMenuDialog = container.querySelector('[role="dialog"][aria-label="Host menu"]')!;
    expect(hostMenuDialog.innerHTML).toContain("safe-area-inset-bottom");

    await act(async () =>
      root.render(
        createElement(ProfileSheet, {
          me: r.view("p0").me!,
          send: mockSend,
          onClose: vi.fn(),
          code: "ROOM",
          token: "t0",
          gameId: null,
        }),
      ),
    );
    const profileDialog = container.querySelector('[role="dialog"][aria-label="Your name and icon"]')!;
    expect(profileDialog.innerHTML).toContain("safe-area-inset-bottom");
  });
});

describe("P1-6: avatar buttons meet 44px touch targets on phones", () => {
  it("JoinForm and ProfileSheet do not cram 8 avatar columns onto narrow mobile widths and enforce >=44px targets", async () => {
    await act(async () => root.render(createElement(JoinForm, { code: "ROOM" })));
    const joinButtons = [...container.querySelectorAll('button[aria-label^="Icon "]')];
    expect(joinButtons.length).toBeGreaterThan(0);
    const joinGrid = joinButtons[0].parentElement!;
    expect(joinGrid.className).not.toMatch(/(?:^|\s)grid-cols-8(?:\s|$)/);
    expect(joinButtons[0].className).toContain("min-h-11");
    expect(joinButtons[0].className).toContain("min-w-11");

    const r = makeRoom(2);
    await act(async () =>
      root.render(
        createElement(ProfileSheet, {
          me: r.view("p0").me!,
          send: mockSend,
          onClose: vi.fn(),
          code: "ROOM",
          token: "t0",
          gameId: null,
        }),
      ),
    );
    const profileButtons = [...container.querySelectorAll('button[aria-label^="Icon "]')];
    expect(profileButtons.length).toBeGreaterThan(0);
    const profileGrid = profileButtons[0].parentElement!;
    expect(profileGrid.className).not.toMatch(/(?:^|\s)grid-cols-8(?:\s|$)/);
    expect(profileButtons[0].className).toContain("min-h-11");
    expect(profileButtons[0].className).toContain("min-w-11");
  });
});

describe("P1-7: TV Lobby, PlayerStrip, and SwayTv Scoreboard do not clip 12 players", () => {
  it("TV Lobby right column is vertically scrollable and renders all 12 players", async () => {
    const r = makeRoom(12);
    mockDisplayToken = "disp-tok";
    mockHub = r.view("display");
    await act(async () => root.render(createElement(TvPage)));

    const lobby = container.querySelector(".tv-lobby")!;
    expect(lobby).not.toBeNull();
    const rightCol = lobby.children[1] as HTMLElement;
    expect(rightCol.className).toContain("overflow-y-auto");
    expect(rightCol.textContent).toContain("P11");
  });

  it("TV PlayerStrip wraps and allows horizontal overflow with 12 players", async () => {
    const r = makeRoom(12, (hub) => {
      hub.selectedGame = "trivia";
    });
    r.act("p0", { type: "startGame" });
    mockDisplayToken = "disp-tok";
    mockHub = r.view("display");
    await act(async () => root.render(createElement(TvPage)));

    const strip = container.querySelector("footer")!;
    expect(strip).not.toBeNull();
    expect(strip.className).toContain("flex-wrap");
    expect(strip.className).toContain("overflow-x-auto");
    expect(strip.textContent).toContain("P11");
  });

  it("SwayTv Scoreboard uses overflow-y-auto instead of overflow-hidden so all 12 players remain reachable", async () => {
    const r = makeRoom(12, (hub) => {
      hub.selectedGame = "sway";
    });
    r.act("p0", { type: "startGame" });
    const swayPhaseId = () => r.state<{ phaseId: number }>().phaseId;
    // Advance sway to result phase via opening votes -> discussion -> final votes
    const openPhase = swayPhaseId();
    for (let i = 0; i < 12; i++) r.game(`p${i}`, { type: "vote", side: i % 2 ? "A" : "B", phaseId: openPhase });
    const swayEndsAt = () => r.state<{ timer: { endsAt: number | null } }>().timer.endsAt;
    tickPast(r, swayEndsAt()); // split -> discussion
    tickPast(r, swayEndsAt()); // discussion -> final_vote
    const finalPhase = swayPhaseId();
    for (let i = 0; i < 12; i++) r.game(`p${i}`, { type: "vote", side: "A", phaseId: finalPhase });

    const hub = r.view("display");
    const swayView = hub.game!.view as SwayView;
    expect(swayView.phase).toBe("result");

    await act(async () =>
      root.render(createElement(SwayTv, { hub, game: swayView, seconds: 0, paused: false })),
    );

    const aside = container.querySelector("aside")!;
    expect(aside).not.toBeNull();
    expect(aside.className).toContain("overflow-y-auto");
    expect(aside.className).not.toContain("overflow-hidden");
    expect(aside.textContent).toContain("P11");
  });

  it("shrinks SwayTv Scoreboard rows and TV Lobby player cards into compact mode for >8 players so 12 fit at 720p", async () => {
    // Helper to advance Sway to result phase for N players
    const renderSwayResult = async (count: number) => {
      const r = makeRoom(count, (hub) => {
        hub.selectedGame = "sway";
      });
      r.act("p0", { type: "startGame" });
      const swayPhaseId = () => r.state<{ phaseId: number }>().phaseId;
      const swayEndsAt = () => r.state<{ timer: { endsAt: number | null } }>().timer.endsAt;
      const openPhase = swayPhaseId();
      for (let i = 0; i < count; i++) r.game(`p${i}`, { type: "vote", side: i % 2 ? "A" : "B", phaseId: openPhase });
      tickPast(r, swayEndsAt());
      tickPast(r, swayEndsAt());
      const finalPhase = swayPhaseId();
      for (let i = 0; i < count; i++) r.game(`p${i}`, { type: "vote", side: "A", phaseId: finalPhase });
      const hub = r.view("display");
      const swayView = hub.game!.view as SwayView;
      await act(async () =>
        root.render(createElement(SwayTv, { hub, game: swayView, seconds: 0, paused: false })),
      );
    };

    // 4 players -> spacious (non-compact) Sway Scoreboard
    await renderSwayResult(4);
    const aside4 = container.querySelector("aside")!;
    const firstRow4 = aside4.querySelector("[data-flip]")!;
    const avatar4 = firstRow4.querySelector<HTMLElement>('div[style*="width"]')!;
    const avatarSize4 = parseInt(avatar4.style.height, 10);
    expect(avatarSize4).toBe(40);
    expect(aside4.getAttribute("data-compact")).toBeNull();

    // 12 players -> compact Sway Scoreboard (smaller avatar, text, padding, gap)
    await renderSwayResult(12);
    const aside12 = container.querySelector("aside")!;
    const rows12 = [...aside12.querySelectorAll("[data-flip]")];
    expect(rows12).toHaveLength(12);
    const avatar12 = rows12[0].querySelector<HTMLElement>('div[style*="width"]')!;
    const avatarSize12 = parseInt(avatar12.style.height, 10);
    expect(avatarSize12).toBeLessThan(avatarSize4);
    expect(avatarSize12).toBeLessThanOrEqual(32);
    expect(aside12.getAttribute("data-compact")).toBe("true");
    expect(aside12.className).toContain("p-4");
    expect(rows12[0].parentElement!.className).toContain("gap-1.5");
    expect(aside12.textContent).toContain("P11");

    // 4 players -> spacious (non-compact) TV Lobby
    const rLobby4 = makeRoom(4);
    mockDisplayToken = "disp-tok";
    mockHub = rLobby4.view("display");
    await act(async () => root.render(createElement(TvPage)));
    const lobbyRight4 = container.querySelector(".tv-lobby")!.children[1] as HTMLElement;
    expect(lobbyRight4.getAttribute("data-compact")).toBeNull();
    const lobbyAvatar4 = lobbyRight4.querySelector<HTMLElement>('.grid div[style*="width"]')!;
    const lobbyAvatarSize4 = parseInt(lobbyAvatar4.style.height, 10);
    expect(lobbyAvatarSize4).toBe(52);

    // 12 players -> compact TV Lobby (denser grid, smaller avatars, tighter gaps)
    const rLobby12 = makeRoom(12);
    mockHub = rLobby12.view("display");
    await act(async () => root.render(createElement(TvPage)));
    const lobbyRight12 = container.querySelector(".tv-lobby")!.children[1] as HTMLElement;
    expect(lobbyRight12.getAttribute("data-compact")).toBe("true");
    expect(lobbyRight12.className).toContain("gap-3");
    const lobbyGrid12 = lobbyRight12.querySelector(".grid")!;
    expect(lobbyGrid12.className).toContain("xl:grid-cols-4");
    const lobbyAvatar12 = lobbyGrid12.querySelector<HTMLElement>('div[style*="width"]')!;
    const lobbyAvatarSize12 = parseInt(lobbyAvatar12.style.height, 10);
    expect(lobbyAvatarSize12).toBeLessThan(lobbyAvatarSize4);
    expect(lobbyAvatarSize12).toBeLessThanOrEqual(40);
    expect(lobbyGrid12.textContent).toContain("P11");
  });
});

describe("P1-8: PhoneRecap matches TvRecap for removed players, 6+ ties, and disqualified black sheep", () => {
  it("ignores removed players in scores and winnerIds, includes 6th+ tied player, and excludes disqualified players on both PhoneRecap and TvRecap", async () => {
    // 1. Removed player with huge score + 6 active players all tied for #1
    const r6 = makeRoom(6);
    const scores6: Record<string, number> = {
      removed_ghost: 999,
      p0: 10,
      p1: 10,
      p2: 10,
      p3: 10,
      p4: 10,
      p5: 10,
    };
    const hubP5 = r6.view("p5");
    await act(async () =>
      root.render(createElement(PhoneRecap, { hub: hubP5, scores: scores6 })),
    );
    expect(container.textContent).toContain("You tied for first!");
    const rows = [...container.querySelectorAll('ol[aria-label="Final standings"] li')];
    expect(rows).toHaveLength(6);
    expect(rows[5].textContent).toContain("P5");
    expect(rows[5].querySelector("span")!.textContent?.trim()).toBe("1");

    // 2. Removed player is the only entry in winnerIds while all active players have 0 points:
    // PhoneRecap must match TvRecap ("That's a wrap") instead of showing "You finished tied for #1".
    const r2 = makeRoom(2);
    const zeroScores: Record<string, number> = { removed_ghost: 50, p0: 0, p1: 0 };
    await act(async () =>
      root.render(
        createElement(PhoneRecap, {
          hub: r2.view("p0"),
          scores: zeroScores,
          winnerIds: ["removed_ghost"],
        }),
      ),
    );
    expect(container.textContent).toContain("That's a wrap");
    expect(container.textContent).not.toContain("You finished");

    // 3. Disqualified black sheep holder with top score when winnerIds is omitted:
    // TvRecap must NOT crown the disqualified player, matching PhoneRecap.
    const r3 = makeRoom(3);
    const sheepScores: Record<string, number> = { p0: 20, p1: 12, p2: 8 };
    await act(async () =>
      root.render(
        createElement(TvRecap, {
          hub: r3.view("display"),
          scores: sheepScores,
          disqualifiedIds: ["p0"],
        }),
      ),
    );
    expect(container.querySelector("h1")!.textContent).toBe("P1 wins!");
    expect(container.querySelector("h1")!.textContent).not.toContain("P0");

    await act(async () =>
      root.render(
        createElement(PhoneRecap, {
          hub: r3.view("p0"),
          scores: sheepScores,
          disqualifiedIds: ["p0"],
        }),
      ),
    );
    expect(container.textContent).toContain("The black sheep held you back");
    const sheepRows = [...container.querySelectorAll('ol[aria-label="Final standings"] li')];
    expect(sheepRows[0].querySelector("span")!.textContent?.trim()).toBe("🐑");
    expect(sheepRows[1].querySelector("span")!.textContent?.trim()).toBe("1");
  });

  it("falls back to eligible winners on both TvRecap and PhoneRecap when winnerIds only contains a removed player", async () => {
    // Think Alike with Black Sheep OFF: top scorer ("ghost") leaves during recap,
    // so winnerIds=["ghost"] while active players have scores 6 / 4 / 2.
    const r3 = makeRoom(3);
    const scores: Record<string, number> = { ghost: 10, p0: 6, p1: 4, p2: 2 };

    await act(async () =>
      root.render(
        createElement(TvRecap, {
          hub: r3.view("display"),
          scores,
          winnerIds: ["ghost"],
          disqualifiedIds: [],
        }),
      ),
    );
    expect(container.querySelector("h1")!.textContent).toBe("P0 wins!");
    expect(container.querySelector("h1")!.textContent).not.toContain("That's a wrap");

    await act(async () =>
      root.render(
        createElement(PhoneRecap, {
          hub: r3.view("p0"),
          scores,
          winnerIds: ["ghost"],
          disqualifiedIds: [],
        }),
      ),
    );
    expect(container.textContent).toContain("You won!");
    expect(container.textContent).not.toContain("black sheep");

    await act(async () =>
      root.render(
        createElement(PhoneRecap, {
          hub: r3.view("p1"),
          scores,
          winnerIds: ["ghost"],
          disqualifiedIds: [],
        }),
      ),
    );
    expect(container.textContent).toContain("You finished #2");
  });
});

describe("P1-14: Mini Golf TV ball labels, tie grammar, and 2-player Pool naming", () => {
  it("Mini Golf TV labels balls with player names matching GolfScores and uses plural 'win!' for ties", async () => {
    const r = makeRoom(3, (hub) => {
      hub.selectedGame = "minigolf";
      hub.players[0].name = "Alice";
      hub.players[1].name = "Bob";
      hub.players[2].name = "Cara";
    });
    r.act("p0", { type: "startGame" });
    const gs = r.state<GolfState>();
    tickPast(r, gs.timer.endsAt);

    const hub = r.view("display");
    const gv = hub.game!.view as GolfView;

    await act(async () =>
      root.render(createElement(GolfTv, { hub, game: gv, seconds: 60 })),
    );

    const ballLabels = [...container.querySelectorAll("svg text")].map((t) => t.textContent?.trim());
    expect(ballLabels).toContain("Alice");
    expect(ballLabels).toContain("Bob");
    expect(ballLabels).toContain("Cara");
    expect(ballLabels).not.toContain("1");
    expect(ballLabels).not.toContain("2");

    // Recap tie grammar: "Alice & Bob win!" (not "wins!")
    const tieRecap: GolfView = { ...gv, phase: "recap", winners: ["p0", "p1"] };
    await act(async () =>
      root.render(createElement(GolfTv, { hub, game: tieRecap, seconds: 0 })),
    );
    expect(container.querySelector("h1")!.textContent).toBe("Alice & Bob win!");

    // Single winner keeps singular: "Alice wins!"
    const soloRecap: GolfView = { ...gv, phase: "recap", winners: ["p0"] };
    await act(async () =>
      root.render(createElement(GolfTv, { hub, game: soloRecap, seconds: 0 })),
    );
    expect(container.querySelector("h1")!.textContent).toBe("Alice wins!");
  });

  it("2-player head-to-head Pool displays player names instead of 'Team 1' / 'Team 2'", async () => {
    const r = makeRoom(2, (hub) => {
      hub.selectedGame = "pool";
      hub.players[0].name = "Alice";
      hub.players[1].name = "Bob";
    });
    r.act("p0", { type: "startGame" });
    const ps = r.state<PoolState>();
    tickPast(r, ps.timer.endsAt);

    const tvHub = r.view("display");
    const pv = tvHub.game!.view as PoolView;

    // Rack win & match win on PoolTv
    const tvRecap: PoolView = { ...pv, phase: "recap", winner: 0, rackWinner: 0 };
    await act(async () =>
      root.render(createElement(PoolTv, { hub: tvHub, game: tvRecap, seconds: 0 })),
    );
    expect(container.querySelector("h1")!.textContent).toBe("Alice wins!");
    expect(container.textContent).not.toContain("Team 1");
    expect(container.textContent).not.toContain("Team 2");

    const tvRack: PoolView = { ...pv, phase: "rack", winner: null, rackWinner: 1 };
    await act(async () =>
      root.render(createElement(PoolTv, { hub: tvHub, game: tvRack, seconds: 0 })),
    );
    expect(container.querySelector("h1")!.textContent).toBe("Bob wins the rack");

    // PoolPhone head-to-head recap and rack
    const phoneHub = r.view("p0");
    await act(async () =>
      root.render(createElement(PoolPhone, { hub: phoneHub, game: tvRecap, sendGame: mockSend, seconds: 0 })),
    );
    expect(container.textContent).toContain("Alice wins!");
    expect(container.textContent).not.toContain("Team 1");

    // 4-player team Pool still uses "Team 1 wins!"
    const r4 = makeRoom(4, (hub) => {
      hub.selectedGame = "pool";
    });
    r4.act("p0", { type: "startGame" });
    const ps4 = r4.state<PoolState>();
    tickPast(r4, ps4.timer.endsAt);
    const tvHub4 = r4.view("display");
    const pv4: PoolView = { ...(tvHub4.game!.view as PoolView), phase: "recap", winner: 0, rackWinner: 0 };
    await act(async () =>
      root.render(createElement(PoolTv, { hub: tvHub4, game: pv4, seconds: 0 })),
    );
    expect(container.querySelector("h1")!.textContent).toBe("Team 1 wins!");
  });
});

describe("P1-15: TopBar badge preserves real phase labels for Mafia and Pool", () => {
  it("shows 'Secret roles', 'Day 1', and 'Rack 1' in TopBar without regex stripping", async () => {
    const rMafia = makeRoom(5, (hub) => {
      hub.selectedGame = "mafia";
    });
    rMafia.act("p0", { type: "startGame" });
    mockHub = rMafia.view("p0");
    await act(async () => root.render(createElement(PlayPage)));
    expect(container.querySelector("header")!.textContent).toContain("Secret roles");

    // Advance Mafia to Day 1
    rMafia.game("p0", { type: "advance", phaseId: rMafia.state<{ phaseId: number }>().phaseId }); // roles -> night
    rMafia.game("p0", { type: "advance", phaseId: rMafia.state<{ phaseId: number }>().phaseId }); // night -> dawn (Day 1)
    mockHub = rMafia.view("p0");
    await act(async () => root.render(createElement(PlayPage)));
    expect(container.querySelector("header")!.textContent).toContain("Day 1");

    const rPool = makeRoom(2, (hub) => {
      hub.selectedGame = "pool";
    });
    rPool.act("p0", { type: "startGame" });
    mockHub = rPool.view("p0");
    await act(async () => root.render(createElement(PlayPage)));
    expect(container.querySelector("header")!.textContent).toContain("Rack 1");
  });
});

describe("P1-16: user-visible fallback/error feedback in Invite, TV NewRoomButton, and HouseDeckList", () => {
  it("Invite falls back to clipboard on non-abort share error, and notifies user when all copy paths fail", async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    const share = vi.fn().mockRejectedValue(new Error("share failed"));
    Object.defineProperty(navigator, "share", { value: share, configurable: true });
    Object.defineProperty(navigator, "clipboard", { value: { writeText }, configurable: true });

    await act(async () => root.render(createElement(Invite, { code: "ABCD" })));
    const shareBtn = [...container.querySelectorAll("button")].find((b) =>
      b.textContent?.includes("Share invite link"),
    )!;
    await act(async () => shareBtn.click());
    expect(writeText).toHaveBeenCalledWith(expect.stringContaining("/play/ABCD"));
    expect(container.textContent).toContain("Link copied");

    // AbortError (user cancelled share sheet) does NOT fall back or show an error
    const abortErr = Object.assign(new Error("cancelled"), { name: "AbortError" });
    const shareAbort = vi.fn().mockRejectedValue(abortErr);
    const writeTextNever = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, "share", { value: shareAbort, configurable: true });
    Object.defineProperty(navigator, "clipboard", { value: { writeText: writeTextNever }, configurable: true });

    await act(async () => root.render(createElement(Invite, { key: "abort", code: "JKLM" })));
    const abortBtn = [...container.querySelectorAll("button")].find((b) =>
      b.textContent?.includes("Share invite link"),
    )!;
    await act(async () => abortBtn.click());
    expect(writeTextNever).not.toHaveBeenCalled();
    expect(container.querySelector('[role="alert"]')).toBeNull();

    // Now fail both share (non-abort) and clipboard (and execCommand) -> user-visible alert with the link/code
    Object.defineProperty(navigator, "share", { value: share, configurable: true });
    const writeTextFail = vi.fn().mockRejectedValue(new Error("denied"));
    Object.defineProperty(navigator, "clipboard", { value: { writeText: writeTextFail }, configurable: true });
    Object.defineProperty(document, "execCommand", { value: vi.fn(() => false), configurable: true });

    await act(async () => root.render(createElement(Invite, { key: "wxyz", code: "WXYZ" })));
    const shareBtn2 = [...container.querySelectorAll("button")].find((b) =>
      b.textContent?.includes("Share invite link"),
    )!;
    await act(async () => shareBtn2.click());
    const alert = container.querySelector('[role="alert"]');
    expect(alert).not.toBeNull();
    expect(alert!.textContent).toContain("WXYZ");
  });

  it("TV NewRoomButton displays an error alert when POST /fresh fails instead of silently resetting", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => new Response(JSON.stringify({ error: "Too many rooms created." }), { status: 429 })),
    );
    const r = makeRoom(2);
    mockDisplayToken = "disp-tok";
    mockHub = r.view("display");
    await act(async () => root.render(createElement(TvPage)));

    const newRoomBtn = [...container.querySelectorAll("button")].find((b) =>
      b.textContent?.includes("New room"),
    )!;
    // First press arms it; second press submits POST /fresh
    await act(async () => newRoomBtn.click());
    await act(async () => newRoomBtn.click());

    const alert = container.querySelector('[role="alert"]');
    expect(alert).not.toBeNull();
    expect(alert!.textContent).toContain("Too many rooms created.");
  });

  it("HouseDeckList catches network drops on edit/duplicate and displays an error alert", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            cards: [
              {
                houseCardId: "hc1",
                id: "c1",
                format: "position",
                text: "Pineapple belongs on pizza",
                heat: 1,
                deck: "custom",
                source: "house",
                createdAt: 1000,
              },
            ],
          }),
          { status: 200 },
        ),
      )
      .mockRejectedValueOnce(new TypeError("Failed to fetch"));
    vi.stubGlobal("fetch", fetchMock);

    await act(async () =>
      root.render(createElement(HouseDeckList, { endpoint: "/api/rooms/ROOM/house", token: "t0" })),
    );
    const dupBtn = [...container.querySelectorAll("button")].find((b) => b.textContent === "Duplicate")!;
    expect(dupBtn).not.toBeNull();

    await act(async () => dupBtn.click());
    const alert = container.querySelector('[role="alert"]');
    expect(alert).not.toBeNull();
    expect(alert!.textContent?.toLowerCase()).toContain("connection");
  });
});

describe("P1-A cross-review optional nits", () => {
  it("AnswerBox with clearOnSubmit preserves text typed while a previous submit is still in flight", async () => {
    let resolveFirst!: (ok: boolean) => void;
    const onSubmit = vi.fn(
      () =>
        new Promise<boolean>((resolve) => {
          resolveFirst = resolve;
        }),
    );

    await act(async () =>
      root.render(
        createElement(AnswerBox, {
          label: "Word",
          submitted: null,
          onSubmit,
          clearOnSubmit: true,
        }),
      ),
    );

    const input = container.querySelector("input") as HTMLInputElement;
    const form = container.querySelector("form") as HTMLFormElement;
    await act(async () => setInputValue(input, "apple"));

    // Start submit (stays in flight)
    act(() => {
      form.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
    });

    // User begins typing the next word while first submit is in flight
    await act(async () => setInputValue(input, "apricot"));

    // First submit completes
    await act(async () => {
      resolveFirst(true);
    });

    expect(input.value).toBe("apricot");
  });

  it("GolfTv truncates player labels by code point so surrogate-pair emoji are not split", async () => {
    const r = makeRoom(2, (hub) => {
      hub.selectedGame = "minigolf";
      // 9 ASCII chars + 1 surrogate-pair emoji (2 UTF-16 code units) + extra char
      hub.players[0].name = "123456789🦊X";
      hub.players[1].name = "Bob";
    });
    r.act("p0", { type: "startGame" });
    const gs = r.state<GolfState>();
    tickPast(r, gs.timer.endsAt);

    const hub = r.view("display");
    const gv = hub.game!.view as GolfView;
    await act(async () => root.render(createElement(GolfTv, { hub, game: gv, seconds: 60 })));

    const labels = [...container.querySelectorAll("svg text")].map((t) => t.textContent?.trim() ?? "");
    expect(labels).toContain("123456789🦊");
    // No lone UTF-16 high/low surrogate in any label
    for (const label of labels) {
      expect(/[\uD800-\uDFFF]/.test(label.replace(/[\uD800-\uDBFF][\uDC00-\uDFFF]/g, ""))).toBe(false);
    }
  });

  it("JoinForm shows 'Enter a different code' on 404/409 but hides it on network and 500 errors", async () => {
    // Network failure -> no "Enter a different code" link
    vi.stubGlobal("fetch", vi.fn().mockRejectedValueOnce(new TypeError("Failed to fetch")));
    await act(async () => root.render(createElement(JoinForm, { key: "net", code: "WXYZ" })));
    await act(async () => setInputValue(container.querySelector("input") as HTMLInputElement, "Alice"));
    await act(async () => {
      container.querySelector("form")!.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
    });
    expect(container.querySelector('[role="alert"]')).not.toBeNull();
    expect(container.querySelector('a[href="/join"]')).toBeNull();

    // 409 room full -> shows "Enter a different code" link
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValueOnce(new Response(JSON.stringify({ error: "Room is full." }), { status: 409 })),
    );
    await act(async () => root.render(createElement(JoinForm, { key: "full", code: "WXYZ" })));
    await act(async () => setInputValue(container.querySelector("input") as HTMLInputElement, "Alice"));
    await act(async () => {
      container.querySelector("form")!.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
    });
    expect(container.querySelector('a[href="/join"]')).not.toBeNull();
  });

  it("extractRoomCode extracts QRST from share text 'Join my game with code QRST'", () => {
    expect(extractRoomCode("Join my game with code QRST")).toBe("QRST");
    expect(extractRoomCode("code qrst")).toBe("QRST");
    expect(extractRoomCode("CODE")).toBe("CODE");
  });

  it("shareOrCopy fallback restores focus to the trigger button after execCommand copy", async () => {
    Object.defineProperty(navigator, "share", { value: undefined, configurable: true });
    Object.defineProperty(navigator, "clipboard", { value: undefined, configurable: true });
    Object.defineProperty(document, "execCommand", { value: vi.fn(() => true), configurable: true });

    await act(async () => root.render(createElement(Invite, { code: "ABCD" })));
    const shareBtn = [...container.querySelectorAll("button")].find((b) =>
      b.textContent?.includes("Share invite link"),
    )!;
    shareBtn.focus();
    expect(document.activeElement).toBe(shareBtn);

    await act(async () => shareBtn.click());
    expect(document.activeElement).toBe(shareBtn);
  });
});
