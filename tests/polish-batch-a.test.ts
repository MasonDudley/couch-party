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

  it("P0-5: PatternPanic separates consecutive identical lights with a dark gap and step counter", async () => {
    vi.useFakeTimers();
    const r = makeRoom(2, (hub) => {
      hub.selectedGame = "patternpanic";
    });
    r.act("p0", { type: "startGame" });
    r.tick(5000);
    const s = r.state<ArcadeState>();
    s.item.sequence = [1, 1, 2, 0, 3, 2, 1, 0, 2, 3];
    s.players.p0.level = 3;
    s.players.p0.watchAt = r.view("p0").now;

    const renderAt = async (offsetMs: number) => {
      const hub = r.view("p0");
      const view = { ...(hub.game!.view as ArcadeView), now: s.players.p0.watchAt! + offsetMs };
      await act(async () =>
        root.render(createElement(ArcadePhone, { hub, game: view, sendGame: async () => true, seconds: 60 })),
      );
    };

    const litIndices = () =>
      [...container.querySelectorAll(".pattern-pad")].flatMap((el, i) => (el.classList.contains("lit") ? [i] : []));

    // Step 0 lit window (800 + 200ms)
    await renderAt(800 + 200);
    expect(litIndices()).toEqual([1]);
    expect(container.textContent).toContain("1 / 3");

    // Step 0 off-gap (800 + 550ms -> inside 500..650ms dark gap)
    await renderAt(800 + 550);
    expect(litIndices()).toEqual([]);

    // Step 1 lit window (800 + 650 + 100ms) — same pad (1) lights up again cleanly
    await renderAt(800 + 650 + 100);
    expect(litIndices()).toEqual([1]);
    expect(container.textContent).toContain("2 / 3");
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
