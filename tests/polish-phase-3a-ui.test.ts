// @vitest-environment happy-dom
import { act, createElement, useEffect } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { HubView } from "@/lib/hub/view";
import { buildHubView } from "@/lib/hub/view";
import {
  moveSpectatorTokenToHashUrl,
  readSpectatorTokenFromLocation,
  spectatorPath,
  spectatorUrl,
} from "@/lib/client/spectator";
import { makeRoom } from "./helpers";

const routerPush = vi.fn();
const routerReplace = vi.fn();
const mockSend = vi.fn(async () => true);
let mockParamsCode = "ROOM";
let mockHub: HubView | null = null;
let mockError: { status: number; message: string; code?: string } | null = null;
let mockSeat: { token: string; playerId: string } | null = { token: "t1", playerId: "p1" };
let mockDisplayToken: string | null = null;
const displaysSetSpy = vi.fn();
const lastDisplaySetSpy = vi.fn();
const lastDisplayClearSpy = vi.fn();
const rememberTvSpy = vi.fn();
const forgetTvSpy = vi.fn();
let mockDeviceKind: "tv" | "phone" | "unsure" = "unsure";
let mockIsTvUserAgent = false;
const useRoomCalls: Array<{ code: string; token: string | null; options?: { spectate?: boolean } }> = [];

vi.mock("next/navigation", () => ({
  useParams: () => ({ code: mockParamsCode }),
  useRouter: () => ({ push: routerPush, replace: routerReplace }),
}));

vi.mock("@/lib/client/useRoom", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/client/useRoom")>();
  return {
    ...actual,
    useRoom: (code: string, token: string | null, options?: { spectate?: boolean }) => {
      useRoomCalls.push({ code, token, options });
      return {
        view: mockHub,
        error: mockError,
        actionError: null,
        clearActionError: vi.fn(),
        offline: false,
        send: mockSend,
        refresh: vi.fn(),
        serverNow: () => Date.now(),
        joinOrigin: "https://test.example",
      };
    },
    useCountdown: () => null,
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
    set: (...args: unknown[]) => displaysSetSpy(...args),
  },
  lastDisplay: {
    get: () => null,
    set: (...args: unknown[]) => lastDisplaySetSpy(...args),
    clear: (...args: unknown[]) => lastDisplayClearSpy(...args),
  },
  profile: { get: () => null, set: vi.fn() },
  houseKey: () => "mock-house-key",
  clientId: () => "mock-client-id",
  useStored: <T,>(fn: () => T) => fn(),
}));

vi.mock("@/lib/client/device", () => ({
  deviceKind: () => mockDeviceKind,
  isTvUserAgent: () => mockIsTvUserAgent,
  rememberTv: () => rememberTvSpy(),
  forgetTv: () => forgetTvSpy(),
}));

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

import PlayPage from "@/app/play/[code]/page";
import TvPage from "@/app/tv/[code]/page";

let root: Root;
let container: HTMLDivElement;

function makeSpectatorView(code = "ROOM", extra?: Partial<HubView>): HubView {
  const r = makeRoom(3, (h) => {
    h.spectatorToken = "spec-secret-token";
  });
  return {
    ...buildHubView(r.hub, { kind: "spectator" }, r.present(), r.clock.now, 1),
    code,
    ...extra,
  };
}

beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
  window.history.replaceState(null, "", "/");
  mockParamsCode = "ROOM";
  mockHub = null;
  mockError = null;
  mockSeat = { token: "t1", playerId: "p1" };
  mockDisplayToken = null;
  mockDeviceKind = "unsure";
  mockIsTvUserAgent = false;
  useRoomCalls.length = 0;
  routerPush.mockReset();
  routerReplace.mockReset();
  mockSend.mockReset().mockResolvedValue(true);
  displaysSetSpy.mockReset();
  lastDisplaySetSpy.mockReset();
  lastDisplayClearSpy.mockReset();
  rememberTvSpy.mockReset();
  forgetTvSpy.mockReset();
});

afterEach(async () => {
  vi.useRealTimers();
  await act(async () => root.unmount());
  container.remove();
  window.history.replaceState(null, "", "/");
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("Phase 3A: spectator URL helper", () => {
  it("parses #v= (preferred) and ?v= (fallback), handles empty values, and builds normalized URLs", () => {
    expect(spectatorPath("abcd", "tok_123")).toBe("/tv/ABCD#v=tok_123");
    expect(spectatorUrl("https://party.test/", "abcd", "tok_123")).toBe("https://party.test/tv/ABCD#v=tok_123");

    expect(readSpectatorTokenFromLocation({ hash: "#v=hashTok", search: "?v=searchTok" })).toEqual({
      present: true,
      token: "hashTok",
    });
    expect(readSpectatorTokenFromLocation({ hash: "", search: "?v=searchTok" })).toEqual({
      present: true,
      token: "searchTok",
    });
    expect(readSpectatorTokenFromLocation({ hash: "#v=", search: "" })).toEqual({
      present: true,
      token: null,
    });
    expect(readSpectatorTokenFromLocation({ hash: "", search: "" })).toEqual({
      present: false,
      token: null,
    });

    expect(
      moveSpectatorTokenToHashUrl({ pathname: "/tv/ROOM", search: "?v=tok_123", hash: "" }),
    ).toBe("/tv/ROOM#v=tok_123");
    expect(
      moveSpectatorTokenToHashUrl({ pathname: "/tv/ROOM", search: "?foo=1&v=tok_123", hash: "" }),
    ).toBe("/tv/ROOM?foo=1#v=tok_123");
    expect(
      moveSpectatorTokenToHashUrl({ pathname: "/tv/ROOM", search: "?v=queryTok", hash: "#v=hashTok" }),
    ).toBe("/tv/ROOM#v=hashTok");
    expect(
      moveSpectatorTokenToHashUrl({ pathname: "/tv/ROOM", search: "?v=", hash: "" }),
    ).toBe("/tv/ROOM#v=");
    expect(
      moveSpectatorTokenToHashUrl({ pathname: "/tv/ROOM", search: "", hash: "#v=tok_123" }),
    ).toBeNull();
  });
});

describe("Phase 3A: useRoom explicit spectate mode, read-only send, and deadline stagger", () => {
  it("supports explicit spectate mode with token or null token, blocks send(), and staggers spectator deadline fetches", async () => {
    vi.useFakeTimers();
    const { useRoom } = await vi.importActual<typeof import("@/lib/client/useRoom")>("@/lib/client/useRoom");

    const now = Date.now();
    const endsAt = now + 10_000;
    const baseSpecView = makeSpectatorView("SPEC");
    baseSpecView.now = now;
    baseSpecView.game = {
      id: "trivia",
      finished: false,
      view: {
        meta: {
          stageKey: "answer:1",
          mood: "vote",
          cue: null,
          endsAt,
          pausedMs: null,
          timerTotal: 10_000,
          scores: null,
          doneIds: null,
        },
      },
    };
    const baseDisplayView: HubView = { ...baseSpecView, code: "DISP", viewer: "display" };

    const requests: Array<{ url: string; auth: string | null }> = [];
    const fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
      if (url === "/api/host-origin") {
        return new Response(JSON.stringify({ origin: "https://test.example" }), { status: 200 });
      }
      const headers = (init?.headers ?? {}) as Record<string, string>;
      requests.push({ url, auth: headers.Authorization ?? null });
      if (url.includes("BAD404")) {
        return new Response(JSON.stringify({ error: "Room not found." }), { status: 404 });
      }
      if (url.includes("DISP")) {
        return new Response(JSON.stringify({ view: baseDisplayView }), { status: 200 });
      }
      return new Response(JSON.stringify({ view: baseSpecView }), { status: 200 });
    });
    vi.stubGlobal("fetch", fetchMock);
    vi.spyOn(Math, "random").mockReturnValue(0.5); // stagger = 300 + 0.5 * 600 = 600ms

    let latest!: ReturnType<typeof useRoom>;
    function Probe({ code, token, spectate }: { code: string; token: string | null; spectate?: boolean }) {
      const state = useRoom(code, token, spectate ? { spectate: true } : undefined);
      useEffect(() => {
        latest = state;
      }, [state]);
      return null;
    }

    // 1. Spectate mode with null token does NOT stall silently: it hits ?spectate=1 and surfaces 404.
    await act(async () => root.render(createElement(Probe, { code: "BAD404", token: null, spectate: true })));
    await act(async () => {
      await Promise.resolve();
    });
    expect(requests.some((r) => r.url === "/api/rooms/BAD404?spectate=1" && r.auth === null)).toBe(true);
    expect(latest.error?.status).toBe(404);

    // 2. Spectate mode with valid token fetches ?spectate=1 with Bearer token and blocks send().
    requests.length = 0;
    await act(async () => root.render(createElement(Probe, { code: "SPEC", token: "spec-secret-token", spectate: true })));
    await act(async () => {
      await Promise.resolve();
    });
    expect(requests[0]).toEqual({ url: "/api/rooms/SPEC?spectate=1", auth: "Bearer spec-secret-token" });
    expect(latest.view?.viewer).toBe("spectator");

    // send() must be a no-op returning false without hitting /action.
    const actionResult = await act(async () => latest.send({ type: "endGame" }));
    expect(actionResult).toBe(false);
    expect(requests.some((r) => r.url.endsWith("/action"))).toBe(false);

    // 3. Verify deadline stagger: spectator does NOT refetch at endsAt + 350ms, DOES refetch at endsAt + 350 + 600ms.
    // Pause background visibility polling so only the deadline timer triggers refreshes.
    Object.defineProperty(document, "visibilityState", { value: "hidden", configurable: true });
    requests.length = 0;
    await act(async () => {
      vi.advanceTimersByTime(10_350);
    });
    expect(requests).toHaveLength(0);
    await act(async () => {
      vi.advanceTimersByTime(600);
    });
    expect(requests).toHaveLength(1);

    // 4. Compare with true displayToken owner (stagger 0): refetches right at endsAt + 350ms!
    requests.length = 0;
    const displayNow = Date.now();
    baseDisplayView.now = displayNow;
    baseDisplayView.game!.view.meta.endsAt = displayNow + 10_000;
    await act(async () => root.render(createElement(Probe, { code: "DISP", token: "display-tok", spectate: false })));
    await act(async () => {
      await Promise.resolve();
    });
    requests.length = 0;
    await act(async () => {
      vi.advanceTimersByTime(10_350);
    });
    expect(requests).toHaveLength(1);
    Object.defineProperty(document, "visibilityState", { value: "visible", configurable: true });
  });

  it("stops spectator polling, wake listeners, and deadline fetches once view.movedTo is set", async () => {
    vi.useFakeTimers();
    const { useRoom } = await vi.importActual<typeof import("@/lib/client/useRoom")>("@/lib/client/useRoom");

    const now = Date.now();
    const movedView = makeSpectatorView("SPEC", { movedTo: "NEXT" });
    movedView.now = now;
    movedView.game = {
      id: "trivia",
      finished: false,
      view: {
        meta: {
          stageKey: "answer:1",
          mood: "vote",
          cue: null,
          endsAt: now + 5_000,
          pausedMs: null,
          timerTotal: 10_000,
          scores: null,
          doneIds: null,
        },
      },
    };

    const requests: string[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string) => {
        if (url === "/api/host-origin") {
          return new Response(JSON.stringify({ origin: "https://test.example" }), { status: 200 });
        }
        requests.push(url);
        return new Response(JSON.stringify({ view: movedView }), { status: 200 });
      }),
    );

    let latest!: ReturnType<typeof useRoom>;
    function Probe() {
      const state = useRoom("SPEC", "spec-secret-token", { spectate: true });
      useEffect(() => {
        latest = state;
      }, [state]);
      return null;
    }

    await act(async () => root.render(createElement(Probe)));
    await act(async () => {
      await Promise.resolve();
    });
    expect(requests).toEqual(["/api/rooms/SPEC?spectate=1"]);
    expect(latest.view?.movedTo).toBe("NEXT");

    // Once movedTo is received, polling, wake/focus/online listeners, and deadline timers must all stop.
    requests.length = 0;
    Object.defineProperty(document, "visibilityState", { value: "visible", configurable: true });
    await act(async () => {
      vi.advanceTimersByTime(15_000);
      window.dispatchEvent(new Event("focus"));
      window.dispatchEvent(new Event("online"));
      document.dispatchEvent(new Event("visibilitychange"));
      await Promise.resolve();
    });
    expect(requests).toHaveLength(0);
  });
});

describe("Phase 3A: /tv/[code] spectator UI, clean 404, no rememberTv, and movedTo handling", () => {
  it("renders read-only spectator big screen for #v=<token> (and lowercase code) without rememberTv, lastDisplay, or NewRoomButton", async () => {
    mockParamsCode = "room";
    window.history.replaceState(null, "", "/tv/room#v=spec-secret-token");
    mockHub = makeSpectatorView("ROOM");

    await act(async () => root.render(createElement(TvPage)));

    expect(useRoomCalls.at(-1)).toEqual({ code: "ROOM", token: "spec-secret-token", options: { spectate: true } });
    expect(container.textContent).toContain("View only");
    expect(container.textContent).toContain("ROOM");
    expect(container.textContent).not.toContain("New room");
    expect(rememberTvSpy).not.toHaveBeenCalled();
    expect(lastDisplaySetSpy).not.toHaveBeenCalled();
    expect(displaysSetSpy).not.toHaveBeenCalled();
  });

  it("also supports ?v=<token> links cleanly and moves the token into the hash via replaceState", async () => {
    window.history.replaceState(null, "", "/tv/ROOM?v=query-spec-token");
    mockHub = makeSpectatorView("ROOM");

    await act(async () => root.render(createElement(TvPage)));

    expect(useRoomCalls.at(-1)).toEqual({ code: "ROOM", token: "query-spec-token", options: { spectate: true } });
    expect(container.textContent).toContain("View only");
    expect(rememberTvSpy).not.toHaveBeenCalled();
    expect(window.location.pathname).toBe("/tv/ROOM");
    expect(window.location.search).toBe("");
    expect(window.location.hash).toBe("#v=query-spec-token");
  });

  it("shows a clean 404 screen (never <Restart /> or /tv redirect) for bad code or bad token even when deviceKind is tv", async () => {
    vi.useFakeTimers();
    mockDeviceKind = "tv";
    mockParamsCode = "ZZZZ";
    window.history.replaceState(null, "", "/tv/ZZZZ#v=bad-token");
    mockError = { status: 404, message: "Room not found." };

    await act(async () => root.render(createElement(TvPage)));

    expect(container.textContent).toContain("Room ZZZZ not found");
    expect(container.textContent).not.toContain("Setting up a fresh room");
    expect(container.querySelector('a[href="/join"]')).not.toBeNull();
    expect(container.querySelector('a[href="/"]')).not.toBeNull();

    // Advance well past Restart's 2500ms timer: must NEVER redirect to /tv or touch TV storage.
    await act(async () => {
      vi.advanceTimersByTime(5000);
    });
    expect(routerReplace).not.toHaveBeenCalled();
    expect(rememberTvSpy).not.toHaveBeenCalled();
    expect(lastDisplaySetSpy).not.toHaveBeenCalled();
    expect(lastDisplayClearSpy).not.toHaveBeenCalled();
  });

  it("shows a clean moved notice on view.movedTo without copying tokens into displays or redirecting to /tv", async () => {
    window.history.replaceState(null, "", "/tv/ROOM#v=spec-secret-token");
    mockHub = makeSpectatorView("ROOM", { movedTo: "NEXT" });

    await act(async () => root.render(createElement(TvPage)));

    expect(container.textContent).toContain("The party moved to room NEXT");
    expect(container.querySelector('a[href="/play/NEXT"]')).not.toBeNull();
    expect(displaysSetSpy).not.toHaveBeenCalled();
    expect(lastDisplaySetSpy).not.toHaveBeenCalled();
    expect(rememberTvSpy).not.toHaveBeenCalled();
    expect(routerReplace).not.toHaveBeenCalled();
  });
});

describe("Phase 3A: Seated phone sharing of the big-screen spectator link", () => {
  it("lets any seated phone (non-host and host) copy/open /tv/CODE#v=<spectatorToken> from lobby, HostMenu, and RoomScreen", async () => {
    const writeText = vi.fn(async () => {});
    Object.defineProperty(navigator, "clipboard", { value: { writeText }, configurable: true });
    Object.defineProperty(navigator, "share", { value: undefined, configurable: true });

    const r = makeRoom(3, (h) => {
      h.noTv = true;
      h.spectatorToken = "share-spec-token-99";
    });

    // 1. Non-host seated player in lobby sees the share button & link.
    mockSeat = { token: "t1", playerId: "p1" };
    mockHub = { ...r.view("p1"), code: "ROOM" };
    await act(async () => root.render(createElement(PlayPage)));

    const bigScreenBtn = [...container.querySelectorAll("button")].find((b) =>
      b.textContent?.includes("Open big screen on another device"),
    )!;
    expect(bigScreenBtn).toBeTruthy();
    const openLink = container.querySelector('a[href="/tv/ROOM#v=share-spec-token-99"]');
    expect(openLink).not.toBeNull();

    await act(async () => bigScreenBtn.click());
    expect(writeText).toHaveBeenCalledWith(`${window.location.origin}/tv/ROOM#v=share-spec-token-99`);
    expect(container.textContent).toContain("Big-screen link copied");

    // 2. Start a game: non-host can still grab the big-screen link inside the Room screen dialog.
    writeText.mockClear();
    r.act("p0", { type: "startGame", game: "trivia" });
    mockHub = { ...r.view("p1"), code: "ROOM" };
    await act(async () => root.render(createElement(PlayPage)));

    const roomScreenBtn = [...container.querySelectorAll("button")].find((b) =>
      b.textContent?.includes("Room screen"),
    )!;
    await act(async () => roomScreenBtn.click());

    const modal = container.querySelector('[role="dialog"][aria-label="Room screen"]')!;
    const modalBigScreenBtn = [...modal.querySelectorAll("button")].find((b) =>
      b.textContent?.includes("Open big screen on another device"),
    )!;
    expect(modalBigScreenBtn).toBeTruthy();
    await act(async () => modalBigScreenBtn.click());
    expect(writeText).toHaveBeenCalledWith(`${window.location.origin}/tv/ROOM#v=share-spec-token-99`);

    // 3. Host can also access it mid-game from HostMenu.
    await act(async () => root.unmount());
    root = createRoot(container);
    mockSeat = { token: "t0", playerId: "p0" };
    mockHub = { ...r.view("p0"), code: "ROOM" };
    await act(async () => root.render(createElement(PlayPage)));

    const hostMenuBtn = container.querySelector('button[aria-label="Host menu"]') as HTMLButtonElement;
    await act(async () => hostMenuBtn.click());
    const hostDialog = container.querySelector('[role="dialog"][aria-label="Host menu"]')!;
    expect(hostDialog.querySelector('a[href="/tv/ROOM#v=share-spec-token-99"]')).not.toBeNull();
  });
});
