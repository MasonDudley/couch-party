// @vitest-environment happy-dom
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { GolfState, GolfView } from "@/games/sports/golf";
import type { PoolView } from "@/games/sports/pool";
import type { State as MafiaState, MafiaView } from "@/games/mafia/module";
import type { RoundView, State as RoundState } from "@/games/rounds/module";
import type { ThinkView } from "@/games/thinkalike/module";
import type { TwoTruthsView } from "@/games/twotruths/module";
import { GAMES } from "@/games/catalog";
import { makeRoom, type TestRoom } from "./helpers";

const routerPush = vi.fn();
const routerReplace = vi.fn();
const mockSend = vi.fn(async () => true);
const setHouseKeySpy = vi.fn();
let mockDeviceKind: "tv" | "phone" | "unsure" = "unsure";
let mockHouseKeyValue: string | null = "existing-house-key-1234";

vi.mock("next/navigation", () => ({
  useParams: () => ({ code: "ROOM" }),
  useRouter: () => ({ push: routerPush, replace: routerReplace }),
}));

vi.mock("@/lib/client/device", () => ({
  deviceKind: () => mockDeviceKind,
  isTvUserAgent: () => mockDeviceKind === "tv",
  rememberTv: vi.fn(),
  forgetTv: vi.fn(),
}));

vi.mock("@/lib/client/storage", () => ({
  seats: {
    get: () => ({ token: "t0", playerId: "p0" }),
    set: vi.fn(),
    clear: vi.fn(),
  },
  displays: {
    get: () => null,
    set: vi.fn(),
  },
  lastDisplay: { get: () => null, set: vi.fn(), clear: vi.fn() },
  profile: { get: () => null, set: vi.fn() },
  houseKey: () => mockHouseKeyValue ?? "generated-house-key",
  readHouseKey: () => mockHouseKeyValue,
  setHouseKey: (k: string) => {
    setHouseKeySpy(k);
    mockHouseKeyValue = k;
  },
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
      get: () => vi.fn(),
    },
  ),
}));

vi.mock("@/lib/client/quickJoin", () => ({
  quickJoin: vi.fn(async () => true),
}));

import Home from "@/app/page";
import Join from "@/app/join/page";
import DeckPage from "@/app/deck/page";
import { HostMenu } from "@/app/play/[code]/HostMenu";
import { HouseDeckList } from "@/components/HouseDeck";
import { MafiaPhone } from "@/games/mafia/screens";
import { RoundPhone } from "@/games/rounds/screens";
import * as sportsScreens from "@/games/sports/screens";
import { ThinkPhone } from "@/games/thinkalike/screens";
import { TwoTruthsPhone } from "@/games/twotruths/screens";

const { GolfPhone, GolfTv, PoolPhone } = sportsScreens;

let root: Root;
let container: HTMLDivElement;

function setInputValue(input: HTMLInputElement | HTMLTextAreaElement, value: string) {
  const proto = Object.getPrototypeOf(input);
  const setter = Object.getOwnPropertyDescriptor(proto, "value")?.set;
  setter?.call(input, value);
  input.dispatchEvent(new Event("input", { bubbles: true }));
}

function tickPast(r: TestRoom, endsAt: number | null) {
  r.tick(Math.max(0, (endsAt ?? r.clock.now) - r.clock.now) + 100);
}

beforeEach(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
  routerPush.mockReset();
  routerReplace.mockReset();
  mockSend.mockReset();
  mockSend.mockResolvedValue(true);
  setHouseKeySpy.mockReset();
  mockDeviceKind = "unsure";
  mockHouseKeyValue = "existing-house-key-1234";
  localStorage.clear();
});

afterEach(async () => {
  await act(async () => root.unmount());
  container.remove();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

// ---------------------------------------------------------------------------
// P1-2: Mini Golf perf
// ---------------------------------------------------------------------------

describe("P1-2: Mini Golf perf (no idle 30Hz re-renders, no feDropShadow, no GolfAim remount)", () => {
  function startGolfHole(holeIndex = 0) {
    const r = makeRoom(2, (h) => {
      h.selectedGame = "minigolf";
      h.gameSettings.minigolf = { holes: 9, seconds: 180, autoNext: false };
    });
    r.act("p0", { type: "startGame" });
    const st = () => r.state<GolfState>();
    for (let i = 0; i < holeIndex; i++) {
      tickPast(r, st().timer.endsAt);
      r.game("p0", { type: "advance", phaseId: st().phaseId });
      r.game("p0", { type: "advance", phaseId: st().phaseId });
    }
    tickPast(r, st().timer.endsAt); // ready -> play
    expect(st().phase).toBe("play");
    return r;
  }

  it("does not return Infinity from golfUntil or schedule 30Hz intervals when balls are stationary on a static hole", async () => {
    const r = startGolfHole(0); // Hole 1 "First Putt" has zero moving bumpers
    const hub = r.view("p0");
    const gv = hub.game!.view as GolfView;
    expect(gv.course.bumpers).toHaveLength(0);
    const computeGolfUntil = (sportsScreens as { golfUntil?: (g: GolfView) => number }).golfUntil;
    expect(computeGolfUntil).toBeTypeOf("function");
    expect(computeGolfUntil!(gv)).toBe(0);
    expect(Number.isFinite(computeGolfUntil!(gv))).toBe(true);

    const setIntervalSpy = vi.spyOn(globalThis, "setInterval");
    await act(async () => {
      root.render(createElement(GolfPhone, { hub, game: gv, sendGame: mockSend, seconds: 120 }));
    });
    expect(setIntervalSpy).not.toHaveBeenCalled();

    const tvHub = r.view("display");
    const tvGame = tvHub.game!.view as GolfView;
    await act(async () => {
      root.render(createElement(GolfTv, { hub: tvHub, game: tvGame, seconds: 120 }));
    });
    expect(setIntervalSpy).not.toHaveBeenCalled();

    // Even on Hole 5 ("Moving Day", which has moving bumpers), golfUntil stays finite
    // so GolfPhone/GolfTv do not re-render their entire tree when balls are stationary.
    const r5 = startGolfHole(4);
    const gv5 = r5.view("p0").game!.view as GolfView;
    expect(gv5.course.bumpers.some((b) => b.travel > 0)).toBe(true);
    expect(computeGolfUntil!(gv5)).toBe(0);
  });

  it("removes SVG <feDropShadow> and filter attributes from Board walls and balls", async () => {
    const r = startGolfHole(1); // Hole 2 "The Dogleg" has walls
    const hub = r.view("p0");
    const gv = hub.game!.view as GolfView;
    expect(gv.course.walls.length).toBeGreaterThan(0);

    await act(async () => {
      root.render(createElement(GolfPhone, { hub, game: gv, sendGame: mockSend, seconds: 120 }));
    });
    expect(container.querySelector("feDropShadow")).toBeNull();
    expect(container.querySelector("filter")).toBeNull();
    expect(container.querySelector("[filter]")).toBeNull();
  });

  it("keeps GolfAim mounted across putts on the same hole instead of remounting on g.me.strokes", async () => {
    const r = startGolfHole(0);
    const hub0 = r.view("p0");
    const gv0 = hub0.game!.view as GolfView;

    await act(async () => {
      root.render(createElement(GolfPhone, { hub: hub0, game: gv0, sendGame: mockSend, seconds: 120 }));
    });
    const svgBefore = container.querySelector("svg.sports-board");
    const detailsBefore = container.querySelector("details.golf-fine") as HTMLDetailsElement;
    expect(svgBefore).not.toBeNull();
    expect(detailsBefore).not.toBeNull();
    detailsBefore.open = true;

    // Take a gentle putt so strokes increments from 0 to 1 on the same hole.
    r.game("p0", { type: "shoot", angle: 0, power: 20, stroke: 0, phaseId: gv0.phaseId });
    const hub1 = r.view("p0");
    const gv1 = hub1.game!.view as GolfView;
    expect(gv1.me!.strokes).toBe(1);

    await act(async () => {
      root.render(createElement(GolfPhone, { hub: hub1, game: gv1, sendGame: mockSend, seconds: 118 }));
    });
    const svgAfter = container.querySelector("svg.sports-board");
    const detailsAfter = container.querySelector("details.golf-fine") as HTMLDetailsElement;
    expect(svgAfter).toBe(svgBefore);
    expect(detailsAfter).toBe(detailsBefore);
    expect(detailsAfter.open).toBe(true);
  });
});

// ---------------------------------------------------------------------------
// P1-4: In-app ConfirmDialog replacing native window.confirm() / window.alert()
// ---------------------------------------------------------------------------

describe("P1-4: In-app ConfirmDialog replaces window.confirm() and window.alert()", () => {
  it("HostMenu uses in-app confirm/alert dialogs with exact copy, safe cancel, and Escape isolation", async () => {
    const confirmSpy = vi.fn(() => {
      throw new Error("Native window.confirm must not be called");
    });
    const alertSpy = vi.fn(() => {
      throw new Error("Native window.alert must not be called");
    });
    vi.stubGlobal("confirm", confirmSpy);
    vi.stubGlobal("alert", alertSpy);

    const r = makeRoom(3, (h) => {
      h.selectedGame = "trivia";
    });
    r.act("p0", { type: "startGame" });
    const view = r.view("p0");
    const onClose = vi.fn();

    await act(async () => {
      root.render(
        createElement(HostMenu, {
          view,
          send: mockSend,
          sendGame: mockSend,
          token: "t0",
          onClose,
        }),
      );
    });

    // 1. End now and crown the leader -> confirm dialog -> Cancel does not send.
    const endBtn = [...container.querySelectorAll("button")].find((b) =>
      b.textContent?.includes("End now and crown the leader"),
    )!;
    await act(async () => endBtn.click());
    let dialog = document.querySelector('[role="alertdialog"]');
    expect(dialog).not.toBeNull();
    expect(dialog!.textContent).toContain("End Trivia Night now? The current leader gets the trophy.");
    expect(confirmSpy).not.toHaveBeenCalled();

    // Pressing Escape closes ONLY ConfirmDialog, NOT HostMenu!
    await act(async () => {
      window.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
    });
    expect(document.querySelector('[role="alertdialog"]')).toBeNull();
    expect(onClose).not.toHaveBeenCalled();
    expect(mockSend).not.toHaveBeenCalled();

    // Re-open and accept -> sends endGame and closes HostMenu.
    await act(async () => endBtn.click());
    dialog = document.querySelector('[role="alertdialog"]')!;
    const okBtn = [...dialog.querySelectorAll("button")].find((b) => b.textContent === "OK")!;
    await act(async () => okBtn.click());
    expect(mockSend).toHaveBeenCalledWith({ type: "endGame" });
    expect(onClose).toHaveBeenCalledTimes(1);

    // 2. Pass host -> confirm dialog with exact wording.
    mockSend.mockClear();
    const passBtn = container.querySelector('button[aria-label="Make P1 the host"]') as HTMLButtonElement;
    await act(async () => passBtn.click());
    dialog = document.querySelector('[role="alertdialog"]')!;
    expect(dialog.textContent).toContain("Make P1 the host? You'll become a regular player.");
    const confirmPass = [...dialog.querySelectorAll("button")].find((b) => b.textContent === "OK")!;
    await act(async () => confirmPass.click());
    expect(mockSend).toHaveBeenCalledWith({ type: "passHost", playerId: "p1" });

    // 3. Start a fresh room -> confirm dialog -> server error shows in-app alert dialog (not window.alert).
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => new Response(JSON.stringify({ error: "Slow down for a minute." }), { status: 429 })),
    );
    const freshBtn = [...container.querySelectorAll("button")].find((b) =>
      b.textContent?.includes("Start a fresh room"),
    )!;
    await act(async () => freshBtn.click());
    dialog = document.querySelector('[role="alertdialog"]')!;
    expect(dialog.textContent).toContain(
      "Start a brand-new room? Everyone gets a new code to join, and scores reset.",
    );
    const confirmFresh = [...dialog.querySelectorAll("button")].find((b) => b.textContent === "OK")!;
    await act(async () => confirmFresh.click());

    const alertDialog = document.querySelector('[role="alertdialog"]')!;
    expect(alertDialog).not.toBeNull();
    expect(alertDialog.textContent).toContain("Slow down for a minute.");
    // Alert has only 1 action button (OK) + backdrop button (no Cancel button).
    expect([...alertDialog.querySelectorAll("button")].some((b) => b.textContent === "Cancel")).toBe(false);
    expect(alertSpy).not.toHaveBeenCalled();

    // Dismiss alert, then verify empty server error does not repeat the title in the body.
    const alertOk = [...alertDialog.querySelectorAll("button")].find((b) => b.textContent === "OK")!;
    await act(async () => alertOk.click());
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => new Response(JSON.stringify({}), { status: 500 })),
    );
    await act(async () => freshBtn.click());
    const confirmFresh2 = [...document.querySelector('[role="alertdialog"]')!.querySelectorAll("button")].find(
      (b) => b.textContent === "OK",
    )!;
    await act(async () => confirmFresh2.click());
    const emptyErrAlert = document.querySelector('[role="alertdialog"]')!;
    const alertTitle = emptyErrAlert.querySelector("h2")!.textContent;
    const alertBody = emptyErrAlert.querySelector("p")!.textContent;
    expect(alertTitle).toBe("Couldn't start a new room");
    expect(alertBody).not.toContain("Couldn't start a new room");
  });

  it("HouseDeckList and DeckPage use in-app confirm dialogs instead of window.confirm()", async () => {
    const confirmSpy = vi.fn(() => {
      throw new Error("Native window.confirm must not be called");
    });
    vi.stubGlobal("confirm", confirmSpy);

    const fetchMock = vi.fn(async (_url: string, init?: RequestInit) => {
      if (init?.method === "DELETE") return new Response(JSON.stringify({ ok: true }), { status: 200 });
      return new Response(
        JSON.stringify({
          cards: [
            {
              houseCardId: "hc1",
              createdAt: 1,
              id: "c1",
              deck: "custom",
              format: "position",
              text: "Pineapple belongs on pizza",
              heat: 2,
            },
          ],
        }),
        { status: 200 },
      );
    });
    vi.stubGlobal("fetch", fetchMock);

    await act(async () => {
      root.render(createElement(HouseDeckList, { endpoint: "/api/rooms/ROOM/house", token: "t0" }));
    });
    const removeBtn = [...container.querySelectorAll("button")].find((b) => b.textContent === "Remove")!;
    await act(async () => removeBtn.click());
    const cardDialog = document.querySelector('[role="alertdialog"]')!;
    expect(cardDialog).not.toBeNull();
    expect(cardDialog.textContent).toContain("Remove this card from the house deck?");
    expect(confirmSpy).not.toHaveBeenCalled();

    const cancelBtn = [...cardDialog.querySelectorAll("button")].find((b) => b.textContent === "Cancel")!;
    await act(async () => cancelBtn.click());
    expect(fetchMock.mock.calls.some(([, init]) => init?.method === "DELETE")).toBe(false);

    await act(async () => removeBtn.click());
    const okDelete = [...document.querySelector('[role="alertdialog"]')!.querySelectorAll("button")].find(
      (b) => b.textContent === "OK",
    )!;
    await act(async () => okDelete.click());
    expect(fetchMock.mock.calls.some(([, init]) => init?.method === "DELETE")).toBe(true);

    // DeckPage shared deck adoption via hash
    window.history.replaceState(null, "", "/deck#key=shared-key-999");
    await act(async () => {
      root.render(createElement(DeckPage));
    });
    const deckDialog = document.querySelector('[role="alertdialog"]')!;
    expect(deckDialog).not.toBeNull();
    expect(deckDialog.textContent).toContain(
      "Use the shared house deck on this device? This device will switch to that deck.",
    );
    const okAdopt = [...deckDialog.querySelectorAll("button")].find((b) => b.textContent === "OK")!;
    await act(async () => okAdopt.click());
    expect(setHouseKeySpy).toHaveBeenCalledWith("shared-key-999");
    expect(confirmSpy).not.toHaveBeenCalled();
  });

  it("keeps focus on Confirm across parent re-renders and traps Tab inside ConfirmDialog", async () => {
    const r = makeRoom(3, (h) => {
      h.selectedGame = "trivia";
    });
    r.act("p0", { type: "startGame" });
    const onClose = vi.fn();

    await act(async () => {
      root.render(
        createElement(HostMenu, {
          view: r.view("p0"),
          send: mockSend,
          sendGame: mockSend,
          token: "t0",
          onClose,
        }),
      );
    });

    // Open confirm dialog inside HostMenu
    const endBtn = [...container.querySelectorAll("button")].find((b) =>
      b.textContent?.includes("End now and crown the leader"),
    )!;
    endBtn.focus();
    await act(async () => endBtn.click());

    const dialog = document.querySelector('[role="alertdialog"]')!;
    const cancelBtn = [...dialog.querySelectorAll("button")].find((b) => b.textContent === "Cancel")!;
    const okBtn = [...dialog.querySelectorAll("button")].find((b) => b.textContent === "OK")!;

    // Default focus starts on Cancel
    expect(document.activeElement).toBe(cancelBtn);

    // Keyboard user moves focus to OK, then HostMenu re-renders on a room update
    okBtn.focus();
    expect(document.activeElement).toBe(okBtn);
    await act(async () => {
      root.render(
        createElement(HostMenu, {
          view: { ...r.view("p0") },
          send: mockSend,
          sendGame: mockSend,
          token: "t0",
          onClose: vi.fn(),
        }),
      );
    });

    // Focus must remain on OK (must NOT snap back to Cancel)
    expect(document.activeElement).toBe(okBtn);

    // Tab from last button (OK) wraps to first button (Cancel) rather than escaping into HostMenu
    const tabForward = new KeyboardEvent("keydown", { key: "Tab", bubbles: true, cancelable: true });
    await act(async () => {
      window.dispatchEvent(tabForward);
    });
    expect(tabForward.defaultPrevented).toBe(true);
    expect(document.activeElement).toBe(cancelBtn);

    // Shift+Tab from first button (Cancel) wraps back to last button (OK)
    const tabBack = new KeyboardEvent("keydown", {
      key: "Tab",
      shiftKey: true,
      bubbles: true,
      cancelable: true,
    });
    await act(async () => {
      window.dispatchEvent(tabBack);
    });
    expect(tabBack.defaultPrevented).toBe(true);
    expect(document.activeElement).toBe(okBtn);

    // Backdrop button is excluded from Tab order
    const backdrop = dialog.querySelector('button[aria-label="Cancel"]') as HTMLButtonElement;
    expect(backdrop.tabIndex).toBe(-1);

    // Escape closes dialog and restores focus to the trigger button in HostMenu
    await act(async () => {
      window.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
    });
    expect(document.querySelector('[role="alertdialog"]')).toBeNull();
    expect(document.activeElement).toBe(endBtn);
  });
});

// ---------------------------------------------------------------------------
// P1-9: Timeout auto-submit across Think Alike, Bluffinitions, Close Call, Two Truths
// ---------------------------------------------------------------------------

describe("P1-9: Timeout auto-submits entered answers, statements, and placed chips", () => {
  it("auto-submits typed answer in Think Alike when timer reaches 1s", async () => {
    const r = makeRoom(3, (h) => {
      h.selectedGame = "thinkalike";
    });
    r.act("p0", { type: "startGame" });
    const hub = r.view("p1");
    const gv = hub.game!.view as ThinkView;

    await act(async () => {
      root.render(createElement(ThinkPhone, { hub, game: gv, sendGame: mockSend, seconds: 10 }));
    });
    const input = container.querySelector("input") as HTMLInputElement;
    await act(async () => setInputValue(input, "Pepperoni"));
    expect(mockSend).not.toHaveBeenCalled();

    await act(async () => {
      root.render(createElement(ThinkPhone, { hub, game: gv, sendGame: mockSend, seconds: 1 }));
    });
    expect(mockSend).toHaveBeenCalledWith({
      type: "answer",
      text: "Pepperoni",
      phaseId: gv.phaseId,
    });
  });

  it("auto-submits typed definition in Bluffinitions when timer reaches 1s", async () => {
    const r = makeRoom(3, (h) => {
      h.selectedGame = "bluff";
    });
    r.act("p0", { type: "startGame" });
    const hub = r.view("p1");
    const gv = hub.game!.view as RoundView;

    await act(async () => {
      root.render(createElement(RoundPhone, { hub, game: gv, sendGame: mockSend, seconds: 15 }));
    });
    const textarea = container.querySelector("textarea") as HTMLTextAreaElement;
    await act(async () => setInputValue(textarea, "A tiny spoon for olives"));
    expect(mockSend).not.toHaveBeenCalled();

    await act(async () => {
      root.render(createElement(RoundPhone, { hub, game: gv, sendGame: mockSend, seconds: 1 }));
    });
    expect(mockSend).toHaveBeenCalledWith({
      type: "answer",
      text: "A tiny spoon for olives",
      phaseId: gv.phaseId,
    });
  });

  it("auto-submits valid estimate and placed chips in Close Call when timer reaches 1s", async () => {
    const r = makeRoom(3, (h) => {
      h.selectedGame = "closecall";
    });
    r.act("p0", { type: "startGame" });
    const hub = r.view("p1");
    const gv = hub.game!.view as RoundView;

    await act(async () => {
      root.render(createElement(RoundPhone, { hub, game: gv, sendGame: mockSend, seconds: 15 }));
    });
    const input = container.querySelector("input") as HTMLInputElement;
    await act(async () => setInputValue(input, "1,250"));
    await act(async () => {
      root.render(createElement(RoundPhone, { hub, game: gv, sendGame: mockSend, seconds: 1 }));
    });
    expect(mockSend).toHaveBeenCalledWith({
      type: "answer",
      text: "1,250",
      phaseId: gv.phaseId,
    });

    // Move to betting phase and test chip auto-submit (1 chip placed before timeout).
    mockSend.mockClear();
    const st = r.state<RoundState>();
    for (const [i, text] of ["100", "200", "300"].entries()) {
      r.game(`p${i}`, { type: "answer", text, phaseId: st.phaseId });
    }
    const betHub = r.view("p1");
    const betView = betHub.game!.view as RoundView;
    expect(betView.phase).toBe("bet");

    await act(async () => {
      root.render(createElement(RoundPhone, { hub: betHub, game: betView, sendGame: mockSend, seconds: 15 }));
    });
    const optBtn = [...container.querySelectorAll("button")].find((b) =>
      b.textContent?.includes("200"),
    )!;
    await act(async () => optBtn.click());
    expect(mockSend).not.toHaveBeenCalled();

    await act(async () => {
      root.render(createElement(RoundPhone, { hub: betHub, game: betView, sendGame: mockSend, seconds: 1 }));
    });
    expect(mockSend).toHaveBeenCalledWith({
      type: "bet",
      bets: [{ option: "n:200", stake: 1 }],
      phaseId: betView.phaseId,
    });
  });

  it("auto-submits all 3 statements and lie choice in Two Truths when timer reaches 1s", async () => {
    const r = makeRoom(3, (h) => {
      h.selectedGame = "twotruths";
    });
    r.act("p0", { type: "startGame" });
    const hub = r.view("p1");
    const gv = hub.game!.view as TwoTruthsView;

    await act(async () => {
      root.render(createElement(TwoTruthsPhone, { hub, game: gv, sendGame: mockSend, seconds: 20 }));
    });
    const inputs = [...container.querySelectorAll("input")] as HTMLInputElement[];
    expect(inputs).toHaveLength(3);
    await act(async () => {
      setInputValue(inputs[0], "I speak three languages");
      setInputValue(inputs[1], "I once rode an ostrich");
      setInputValue(inputs[2], "I hate chocolate");
    });
    const lieButtons = [...container.querySelectorAll("button")].filter((b) =>
      b.textContent?.includes("Mark as the lie"),
    );
    await act(async () => lieButtons[1].click());
    expect(mockSend).not.toHaveBeenCalled();

    await act(async () => {
      root.render(createElement(TwoTruthsPhone, { hub, game: gv, sendGame: mockSend, seconds: 1 }));
    });
    expect(mockSend).toHaveBeenCalledWith({
      type: "write",
      statements: ["I speak three languages", "I once rode an ostrich", "I hate chocolate"],
      lie: 1,
      phaseId: gv.phaseId,
    });
  });
});

// ---------------------------------------------------------------------------
// P1-10: Mafia HostBar quiet guard + ready counts + role/teammate re-check
// ---------------------------------------------------------------------------

describe("P1-10: Mafia HostBar quiet guard, ready counts, and secret role re-check", () => {
  it("marks HostBar advance buttons quiet with ready/voted counts during roles, night, and vote", async () => {
    const r = makeRoom(5, (h) => {
      h.selectedGame = "mafia";
    });
    r.act("p0", { type: "startGame" });
    const st = () => r.state<MafiaState>();
    st().roles = {
      p0: "villager",
      p1: "mafia",
      p2: "doctor",
      p3: "detective",
      p4: "villager",
    };

    // 1. Roles phase (1/5 ready)
    r.game("p1", { type: "ready", phaseId: st().phaseId });
    let hostHub = r.view("p0");
    let hostGame = hostHub.game!.view as MafiaView;
    await act(async () => {
      root.render(createElement(MafiaPhone, { hub: hostHub, game: hostGame, sendGame: mockSend, seconds: null }));
    });
    const rolesHostBtn = container.querySelector('section[aria-label="Host controls"] button')!;
    expect(rolesHostBtn.textContent).toContain("1/5 ready");
    expect(rolesHostBtn.className).not.toContain("btn-primary");

    // 2. Night phase (1/5 ready)
    r.game("p0", { type: "advance", phaseId: st().phaseId });
    r.game("p2", { type: "nightAction", target: "p0", phaseId: st().phaseId });
    hostHub = r.view("p0");
    hostGame = hostHub.game!.view as MafiaView;
    await act(async () => {
      root.render(createElement(MafiaPhone, { hub: hostHub, game: hostGame, sendGame: mockSend, seconds: 30 }));
    });
    const nightHostBtn = container.querySelector('section[aria-label="Host controls"] button')!;
    expect(nightHostBtn.textContent).toContain("Bring on the morning");
    expect(nightHostBtn.textContent).toContain("1/5 ready");
    expect(nightHostBtn.className).not.toContain("btn-primary");

    // 3. Vote phase (2/5 voted)
    r.game("p0", { type: "advance", phaseId: st().phaseId }); // dawn
    r.game("p0", { type: "advance", phaseId: st().phaseId }); // discuss
    r.game("p0", { type: "advance", phaseId: st().phaseId }); // vote
    r.game("p0", { type: "vote", target: "p1", phaseId: st().phaseId });
    r.game("p2", { type: "vote", target: "p1", phaseId: st().phaseId });
    hostHub = r.view("p0");
    hostGame = hostHub.game!.view as MafiaView;
    await act(async () => {
      root.render(createElement(MafiaPhone, { hub: hostHub, game: hostGame, sendGame: mockSend, seconds: 20 }));
    });
    const voteHostBtn = container.querySelector('section[aria-label="Host controls"] button')!;
    expect(voteHostBtn.textContent).toContain("Reveal the vote");
    expect(voteHostBtn.textContent).toContain("2/5 voted");
    expect(voteHostBtn.className).not.toContain("btn-primary");
  });

  it("lets living players privately re-check their role card and Mafia teammates after roles phase, auto-hiding on phase change", async () => {
    const r = makeRoom(8, (h) => {
      h.selectedGame = "mafia";
    });
    r.act("p0", { type: "startGame" });
    const st = () => r.state<MafiaState>();
    const [m1, m2] = Object.keys(st().roles).filter((id) => st().roles[id] === "mafia");
    const m2Name = r.hub.players.find((p) => p.id === m2)!.name;

    // Advance to Day 1 discuss phase.
    r.game("p0", { type: "advance", phaseId: st().phaseId }); // night
    r.game("p0", { type: "advance", phaseId: st().phaseId }); // dawn
    r.game("p0", { type: "advance", phaseId: st().phaseId }); // discuss

    const m1Hub = r.view(m1);
    const m1Game = m1Hub.game!.view as MafiaView;
    await act(async () => {
      root.render(createElement(MafiaPhone, { hub: m1Hub, game: m1Game, sendGame: mockSend, seconds: 80 }));
    });

    // Hidden by default so onlookers cannot see role/teammates.
    expect(container.textContent).not.toContain(`Your Mafia: ${m2Name}`);
    const peekBtn = [...container.querySelectorAll("button")].find((b) =>
      b.textContent?.includes("Peek at my secret role"),
    )!;
    expect(peekBtn).toBeTruthy();

    // Tap to reveal role card and Mafia teammate list.
    await act(async () => peekBtn.click());
    const reminder = container.querySelector('section[aria-label="Secret role reminder"]')!;
    expect(reminder.textContent).toContain("Mafia");
    expect(reminder.textContent).toContain(`Your Mafia: ${m2Name}`);

    // Advancing to vote phase automatically hides the role card again.
    r.game("p0", { type: "advance", phaseId: st().phaseId }); // vote
    const voteHub = r.view(m1);
    const voteGame = voteHub.game!.view as MafiaView;
    await act(async () => {
      root.render(createElement(MafiaPhone, { hub: voteHub, game: voteGame, sendGame: mockSend, seconds: 25 }));
    });
    expect(container.textContent).not.toContain(`Your Mafia: ${m2Name}`);
    expect(
      [...container.querySelectorAll("button")].some((b) =>
        b.textContent?.includes("Peek at my secret role"),
      ),
    ).toBe(true);
  });
});

// ---------------------------------------------------------------------------
// P1-13: Pool phone table layout & HostBar separation
// ---------------------------------------------------------------------------

describe("P1-13: Pool phone table isolates sticky Controls from HostBar and adapts to landscape phones", () => {
  it("wraps Board and Controls inside .pool-stage so sticky Controls never share a sticky track with HostBar", async () => {
    const r = makeRoom(2, (h) => {
      h.selectedGame = "pool";
    });
    r.act("p0", { type: "startGame" });
    tickPast(r, (r.view("p0").game!.view as PoolView).meta.endsAt);

    const hub = r.view("p0");
    const pv = hub.game!.view as PoolView;
    expect(pv.canShoot).toBe(true);

    await act(async () => {
      root.render(createElement(PoolPhone, { hub, game: pv, sendGame: mockSend, seconds: 45 }));
    });

    const stage = container.querySelector(".pool-stage");
    const controls = container.querySelector(".sports-controls");
    const hostBar = container.querySelector('section[aria-label="Host controls"]');
    const svg = container.querySelector("svg.sports-board");

    expect(stage).not.toBeNull();
    expect(controls).not.toBeNull();
    expect(hostBar).not.toBeNull();
    expect(stage!.contains(controls!)).toBe(true);
    expect(stage!.contains(hostBar!)).toBe(false);
    expect(svg!.classList.contains("pool-board")).toBe(true);
    expect(svg!.getAttribute("viewBox")).toBe("0 0 500 1000");
  });

  it("renders Pool table horizontally (2:1) on landscape phones", async () => {
    vi.stubGlobal(
      "matchMedia",
      vi.fn((query: string) => ({
        matches: query.includes("orientation: landscape"),
        media: query,
        addEventListener: vi.fn(),
        removeEventListener: vi.fn(),
        addListener: vi.fn(),
        removeListener: vi.fn(),
      })),
    );

    const r = makeRoom(2, (h) => {
      h.selectedGame = "pool";
    });
    r.act("p0", { type: "startGame" });
    tickPast(r, (r.view("p0").game!.view as PoolView).meta.endsAt);

    const hub = r.view("p0");
    const pv = hub.game!.view as PoolView;

    await act(async () => {
      root.render(createElement(PoolPhone, { hub, game: pv, sendGame: mockSend, seconds: 45 }));
    });

    const svg = container.querySelector("svg.sports-board")!;
    expect(svg.classList.contains("pool-landscape")).toBe(true);
    expect(svg.classList.contains("phone-board")).toBe(false);
    expect(svg.getAttribute("viewBox")).toBe("0 0 1000 500");
  });
});

// ---------------------------------------------------------------------------
// P1-17: Landing / onboarding (no blank flash, 3 setups, 20-game preview)
// ---------------------------------------------------------------------------

describe("P1-17: Landing page renders immediately on phones with 3 setups and all 20 games", () => {
  it("renders the full landing view on phone devices without blank screen or client redirect to /join", async () => {
    mockDeviceKind = "phone";

    await act(async () => {
      root.render(createElement(Home));
    });

    expect(routerReplace).not.toHaveBeenCalled();
    expect(container.textContent).toContain("Couch Party");
    // Explains all three setups
    expect(container.textContent).toContain("Living-room TV");
    expect(container.textContent).toContain("Phones-only");
    expect(container.textContent).toContain("Remote with friends");
    // Previews all 20 games from catalog
    expect(GAMES).toHaveLength(20);
    for (const g of GAMES) {
      expect(container.textContent).toContain(g.name);
    }
    // Category chips filter the game preview cleanly using aria-pressed toggle buttons
    const sportsChip = [...container.querySelectorAll('button[aria-pressed]')].find((b) =>
      b.textContent?.startsWith("Sports"),
    ) as HTMLButtonElement;
    expect(sportsChip).toBeTruthy();
    expect(sportsChip.getAttribute("aria-pressed")).toBe("false");
    await act(async () => sportsChip.click());
    expect(sportsChip.getAttribute("aria-pressed")).toBe("true");
    expect(container.textContent).toContain("Mini Golf");
    expect(container.textContent).toContain("Pool");
    expect(container.textContent).not.toContain("Doodle Telephone");

    // Clear paths to join or start
    const joinLink = container.querySelector('a[href="/join"]');
    expect(joinLink).not.toBeNull();

    // Existing /join flow still works unchanged for returning users
    await act(async () => {
      root.render(createElement(Join));
    });
    expect(container.querySelector("input#code")).not.toBeNull();
    expect(container.textContent).toContain("Start a phones-only room");
    expect(container.textContent).toContain("This is the TV, show the QR code");
  });
});
