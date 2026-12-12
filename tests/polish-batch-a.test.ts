// @vitest-environment happy-dom
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ArcadePhone } from "@/games/arcade/screens";
import type { ArcadeView, State as ArcadeState } from "@/games/arcade/module";
import { DrawingPad } from "@/components/drawing";
import { makeRoom } from "./helpers";
import type { HubView } from "@/lib/hub/view";

let mockHub: HubView | null = null;
const mockSend = vi.fn(async () => true);

vi.mock("next/navigation", () => ({
  useParams: () => ({ code: "ROOM" }),
  useRouter: () => ({ push: vi.fn(), replace: vi.fn() }),
}));

vi.mock("@/lib/client/useRoom", () => ({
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
  useCountdown: () => null,
}));

vi.mock("@/lib/client/storage", () => ({
  seats: { get: () => ({ token: "t1", playerId: "p0" }), set: vi.fn(), clear: vi.fn() },
  profile: { get: () => null, set: vi.fn() },
  useStored: <T,>(fn: () => T) => fn(),
}));

import PlayPage from "@/app/play/[code]/page";

let root: Root;
let container: HTMLDivElement;

beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
  mockHub = null;
  mockSend.mockClear();
});

afterEach(async () => {
  await act(async () => root.unmount());
  container.remove();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("Batch A P0 fixes", () => {
  it("P0-1: selecting a game in HostLobby keeps the active category tab and scrolls details into view", async () => {
    const scrollIntoView = vi.fn();
    Element.prototype.scrollIntoView = scrollIntoView;
    const r = makeRoom(3);
    mockHub = r.view("p0");
    await act(async () => root.render(createElement(PlayPage)));

    const quizTab = [...container.querySelectorAll("button")].find((b) => b.textContent === "Quiz")!;
    await act(async () => quizTab.click());
    expect(quizTab.getAttribute("aria-pressed")).toBe("true");
    expect(scrollIntoView).not.toHaveBeenCalled();

    r.act("p0", { type: "selectGame", game: "closecall" });
    mockHub = r.view("p0");
    await act(async () => root.render(createElement(PlayPage)));

    const quizTabAfter = [...container.querySelectorAll("button")].find((b) => b.textContent === "Quiz")!;
    expect(quizTabAfter.getAttribute("aria-pressed")).toBe("true");
    expect(scrollIntoView).toHaveBeenCalledTimes(1);
  });

  it("P0-4: finished games show no auto-popup feedback sticker or personal copy, while menus offer subtle feedback", async () => {
    const r = makeRoom(3, (hub) => {
      hub.selectedGame = "trivia";
    });
    r.act("p0", { type: "startGame" });
    r.act("p0", { type: "endGame" });
    mockHub = r.view("p0");
    await act(async () => root.render(createElement(PlayPage)));

    expect(container.querySelector(".feedback-sticker")).toBeNull();
    expect(container.textContent).not.toContain("Sent to Mason");
    expect(container.textContent).not.toContain("How was Trivia Night?");

    const profileBtn = container.querySelector('button[aria-label="Change your name or icon"]') as HTMLButtonElement;
    await act(async () => profileBtn.click());
    expect(container.textContent).toContain("Send feedback / Report an issue");
    expect(container.textContent).not.toContain("Sent to Mason");
  });

  it("P0-4 nit: lobby hides feedback before any game is played and tags lobby feedback with the last finished game", async () => {
    const fetchMock = vi.fn(async () => new Response(JSON.stringify({ ok: true }), { status: 200 }));
    vi.stubGlobal("fetch", fetchMock);

    // Fresh lobby (default selectedGame is "sway", nothing played yet): no feedback panel in either menu.
    const r = makeRoom(3);
    mockHub = r.view("p0");
    expect(mockHub.selectedGame).toBe("sway");
    expect(mockHub.game).toBeNull();
    await act(async () => root.render(createElement(PlayPage)));

    const profileBtn = container.querySelector('button[aria-label="Change your name or icon"]') as HTMLButtonElement;
    await act(async () => profileBtn.click());
    expect(container.textContent).not.toContain("Send feedback / Report an issue");
    const cancelBtn = [...container.querySelectorAll("button")].find((b) => b.textContent === "Cancel")!;
    await act(async () => cancelBtn.click());

    const hostMenuBtn = container.querySelector('button[aria-label="Host menu"]') as HTMLButtonElement;
    await act(async () => hostMenuBtn.click());
    expect(container.textContent).not.toContain("Send feedback / Report an issue");
    const doneBtn = [...container.querySelectorAll("button")].find((b) => b.textContent === "Done")!;
    await act(async () => doneBtn.click());

    // Finish a Trivia game, then return to lobby and select Pool.
    r.act("p0", { type: "selectGame", game: "trivia" });
    r.act("p0", { type: "startGame" });
    r.act("p0", { type: "endGame" });
    mockHub = r.view("p0");
    await act(async () => root.render(createElement(PlayPage)));

    r.act("p0", { type: "backToLobby" });
    r.act("p0", { type: "selectGame", game: "pool" });
    mockHub = r.view("p0");
    expect(mockHub.game).toBeNull();
    expect(mockHub.selectedGame).toBe("pool");
    await act(async () => root.render(createElement(PlayPage)));

    // Submitting feedback from HostMenu in lobby tags the finished game ("trivia"), not selectedGame ("pool").
    await act(async () => (container.querySelector('button[aria-label="Host menu"]') as HTMLButtonElement).click());
    const openBtn = [...container.querySelectorAll("button")].find((b) => b.textContent === "Send feedback / Report an issue")!;
    await act(async () => openBtn.click());
    const bugBtn = [...container.querySelectorAll<HTMLButtonElement>('button[role="radio"]')].find((b) => b.textContent?.includes("Bug"))!;
    await act(async () => bugBtn.click());
    const submitBtn = [...container.querySelectorAll<HTMLButtonElement>('button[type="submit"]')].find((b) => b.textContent === "Send feedback")!;
    await act(async () => submitBtn.click());

    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [, hostInit] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(JSON.parse(String(hostInit.body))).toMatchObject({ game: "trivia", category: "bug" });

    // Close HostMenu and verify ProfileSheet in lobby also tags the finished game ("trivia"), not selectedGame ("pool").
    const closeHostBtn = [...container.querySelectorAll("button")].find((b) => b.textContent === "Done")!;
    await act(async () => closeHostBtn.click());
    await act(async () => (container.querySelector('button[aria-label="Change your name or icon"]') as HTMLButtonElement).click());
    const openProfileFeedback = [...container.querySelectorAll("button")].find((b) => b.textContent === "Send feedback / Report an issue")!;
    await act(async () => openProfileFeedback.click());
    const impBtn = [...container.querySelectorAll<HTMLButtonElement>('button[role="radio"]')].find((b) => b.textContent?.includes("Improvement"))!;
    await act(async () => impBtn.click());
    const submitProfileFeedback = [...container.querySelectorAll<HTMLButtonElement>('button[type="submit"]')].find((b) => b.textContent === "Send feedback")!;
    await act(async () => submitProfileFeedback.click());

    expect(fetchMock).toHaveBeenCalledTimes(2);
    const [, profileInit] = fetchMock.mock.calls[1] as unknown as [string, RequestInit];
    expect(JSON.parse(String(profileInit.body))).toMatchObject({ game: "trivia", category: "improvement" });
  });

  it("P0-5: PatternPanic separates consecutive identical lights with a dark gap and step counter using exact boundary timeouts (zero polling intervals)", async () => {
    vi.useFakeTimers();
    const intervalSpy = vi.spyOn(globalThis, "setInterval");

    // TapTarget schedules exact per-target boundary timeouts (no 50ms/100ms polling setInterval).
    const tapRoom = makeRoom(2, (hub) => {
      hub.selectedGame = "taptarget";
    });
    tapRoom.act("p0", { type: "startGame" });
    tapRoom.tick(5000);
    const tapHub = tapRoom.view("p0");
    await act(async () =>
      root.render(createElement(ArcadePhone, { hub: tapHub, game: tapHub.game!.view as ArcadeView, sendGame: async () => true, seconds: 60 })),
    );
    expect(intervalSpy.mock.calls.map(([, ms]) => ms)).not.toContain(100);
    expect(intervalSpy.mock.calls.map(([, ms]) => ms)).not.toContain(50);

    // PatternPanic schedules exact boundary timeouts so 500ms lit / 150ms dark edges land crisply with zero polling intervals.
    intervalSpy.mockClear();
    const r = makeRoom(2, (hub) => {
      hub.selectedGame = "patternpanic";
    });
    r.act("p0", { type: "startGame" });
    r.tick(5000);
    const s = r.state<ArcadeState>();
    s.item.sequence = [1, 1, 2, 0, 3, 2, 1, 0, 2, 3];
    s.players.p0.level = 3;
    s.players.p0.watchAt = r.view("p0").now;
    const hub = r.view("p0");
    const view = { ...(hub.game!.view as ArcadeView), now: s.players.p0.watchAt! };

    await act(async () =>
      root.render(createElement(ArcadePhone, { hub, game: view, sendGame: async () => true, seconds: 60 })),
    );
    expect(intervalSpy.mock.calls.map(([, ms]) => ms)).not.toContain(50);

    const litIndices = () =>
      [...container.querySelectorAll(".pattern-pad")].flatMap((el, i) => (el.classList.contains("lit") ? [i] : []));

    // 800ms intro delay: still dark at 750ms, lights up at 800ms.
    await act(async () => vi.advanceTimersByTime(750));
    expect(litIndices()).toEqual([]);
    await act(async () => vi.advanceTimersByTime(50));
    expect(litIndices()).toEqual([1]);
    expect(container.textContent).toContain("1 / 3");

    // Step 0 stays lit through 1250ms, then drops dark right at 1300ms (800 + 500ms).
    await act(async () => vi.advanceTimersByTime(450));
    expect(litIndices()).toEqual([1]);
    await act(async () => vi.advanceTimersByTime(50));
    expect(litIndices()).toEqual([]);

    // 150ms dark gap: stays dark at 1400ms, then step 1 lights pad 1 again right at 1450ms (800 + 650ms).
    await act(async () => vi.advanceTimersByTime(100));
    expect(litIndices()).toEqual([]);
    await act(async () => vi.advanceTimersByTime(50));
    expect(litIndices()).toEqual([1]);
    expect(container.textContent).toContain("2 / 3");

    // Step 1 drops dark at 1950ms and step 2 lights pad 2 at 2100ms.
    await act(async () => vi.advanceTimersByTime(500));
    expect(litIndices()).toEqual([]);
    await act(async () => vi.advanceTimersByTime(150));
    expect(litIndices()).toEqual([2]);
    expect(container.textContent).toContain("3 / 3");
    intervalSpy.mockRestore();
  });

  it("P0-6: DrawingPad eraser button renders dark glyph and visible border on white background", async () => {
    await act(async () =>
      root.render(
        createElement(DrawingPad, {
          draftKey: "test.draft",
          prompt: "A cat",
          seconds: 30,
          paused: false,
          onSubmit: async () => true,
        }),
      ),
    );
    const eraser = container.querySelector('button[aria-label="Eraser"]') as HTMLButtonElement;
    expect(eraser).not.toBeNull();
    expect(eraser.textContent).toBe("⌫");
    expect(eraser.className).toContain("text-[#20242f]");
    expect(eraser.className).toContain("border-line");
  });
});
