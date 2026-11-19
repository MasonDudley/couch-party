// @vitest-environment happy-dom
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { HubView } from "@/lib/hub/view";
import { makeRoom } from "./helpers";

const routerPush = vi.fn();
const routerReplace = vi.fn();
const mockSend = vi.fn(async () => true);
let mockHub: HubView | null = null;
let mockError: { status: number; message: string; code?: string } | null = null;
let mockSeat: { token: string; playerId: string } | null = { token: "t0", playerId: "p0" };
let mockDisplayToken: string | null = "display-token-1";
const rememberTvSpy = vi.fn();
const forgetTvSpy = vi.fn();
let mockDeviceKind: "tv" | "phone" | "unsure" = "unsure";
let mockIsTvUserAgent = false;
const unlockAudioSpy = vi.fn(async () => true);
let mockAudioReady = true;
const audioStateListeners = new Set<() => void>();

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
  lastDisplay: {
    get: () => null,
    set: vi.fn(),
    clear: vi.fn(),
  },
  profile: { get: () => null, set: vi.fn() },
  houseKey: () => "mock-house-key-1234567890",
  clientId: () => "test-client-id",
  useStored: <T,>(fn: () => T) => fn(),
}));

vi.mock("@/lib/client/device", () => ({
  deviceKind: () => mockDeviceKind,
  isTvUserAgent: () => mockIsTvUserAgent,
  rememberTv: () => rememberTvSpy(),
  forgetTv: () => forgetTvSpy(),
}));

vi.mock("@/lib/client/sound", () => ({
  unlockAudio: () => unlockAudioSpy(),
  audioReady: () => mockAudioReady,
  onAudioStateChange: (fn: () => void) => {
    audioStateListeners.add(fn);
    return () => audioStateListeners.delete(fn);
  },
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

import PlayPage from "@/app/play/[code]/page";
import Home from "@/app/page";
import Join from "@/app/join/page";
import TvPage from "@/app/tv/[code]/page";
import { AutoHost } from "@/components/AutoHost";

let root: Root;
let container: HTMLDivElement;

beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
  mockHub = null;
  mockError = null;
  mockSeat = { token: "t0", playerId: "p0" };
  mockDisplayToken = "display-token-1";
  mockDeviceKind = "unsure";
  mockIsTvUserAgent = false;
  mockAudioReady = true;
  audioStateListeners.clear();
  mockSend.mockReset().mockResolvedValue(true);
  routerPush.mockReset();
  routerReplace.mockReset();
  rememberTvSpy.mockReset();
  forgetTvSpy.mockReset();
  unlockAudioSpy.mockReset().mockImplementation(async () => mockAudioReady);
});

afterEach(async () => {
  vi.useRealTimers();
  await act(async () => root.unmount());
  container.remove();
  vi.unstubAllGlobals();
});

describe("Phase 1A Item 1: Lobby blind spots", () => {
  it("renders the player list and count in HostLobby for noTv and TV rooms", async () => {
    const r = makeRoom(3, (h) => {
      h.noTv = true;
    });
    mockHub = { ...r.view("p0"), code: "ROOM" };
    await act(async () => root.render(createElement(PlayPage)));

    const roster = container.querySelector('section[aria-label="Players in room"]');
    expect(roster).not.toBeNull();
    expect(roster!.textContent).toContain("3 players in room");
    expect(roster!.textContent).toContain("P0");
    expect(roster!.textContent).toContain("P1");
    expect(roster!.textContent).toContain("P2");
  });

  it("shows meta.hostCue banner on non-host phones, hides it for the host and when paused", async () => {
    const r = makeRoom(5, (h) => {
      h.selectedGame = "mafia";
    });
    r.act("p0", { type: "startGame" });

    // Non-host sees Waiting for P0 to ...
    mockSeat = { token: "t1", playerId: "p1" };
    mockHub = { ...r.view("p1"), code: "ROOM" };
    expect(mockHub.game?.view.meta.hostCue).toBeTruthy();
    await act(async () => root.render(createElement(PlayPage)));
    expect(container.textContent).toContain(`Waiting for P0 to ${mockHub.game!.view.meta.hostCue}`);

    // Host does NOT see the non-host waiting banner.
    mockSeat = { token: "t0", playerId: "p0" };
    mockHub = { ...r.view("p0"), code: "ROOM" };
    await act(async () => root.render(createElement(PlayPage)));
    expect(container.textContent).not.toContain(`Waiting for P0 to ${mockHub.game!.view.meta.hostCue}`);

    // Non-host with pausedMs set hides the banner.
    mockSeat = { token: "t1", playerId: "p1" };
    const pausedView = r.view("p1");
    mockHub = {
      ...pausedView,
      code: "ROOM",
      game: pausedView.game
        ? {
            ...pausedView.game,
            view: { ...pausedView.game.view, meta: { ...pausedView.game.view.meta, pausedMs: 5000 } },
          }
        : null,
    };
    await act(async () => root.render(createElement(PlayPage)));
    expect(container.textContent).not.toContain("Waiting for P0 to");
  });

  it("shows a dismissible banner when a non-host is promoted to host, and never on initial host mount", async () => {
    const r = makeRoom(3);
    // Initial host mount: no promotion banner.
    mockSeat = { token: "t0", playerId: "p0" };
    mockHub = { ...r.view("p0"), code: "ROOM" };
    await act(async () => root.render(createElement(PlayPage)));
    expect(container.textContent).not.toContain("You're now the host");

    // Remount as non-host p1.
    await act(async () => root.unmount());
    root = createRoot(container);
    mockSeat = { token: "t1", playerId: "p1" };
    mockHub = { ...r.view("p1"), code: "ROOM" };
    await act(async () => root.render(createElement(PlayPage)));
    expect(container.textContent).not.toContain("You're now the host");

    // Promote p1 to host (e.g. automatic succession or handoff).
    r.act("p0", { type: "passHost", playerId: "p1" });
    mockHub = { ...r.view("p1"), code: "ROOM" };
    await act(async () => root.render(createElement(PlayPage)));
    expect(container.textContent).toContain("You're now the host");

    // Dismissing clears the banner.
    const dismissBtn = container.querySelector('button[aria-label="Dismiss host promotion notice"]') as HTMLButtonElement;
    expect(dismissBtn).not.toBeNull();
    await act(async () => dismissBtn.click());
    expect(container.textContent).not.toContain("You're now the host");

    // If host reverts to p0 and returns to p1 again, banner reappears and clears when p1 loses host.
    r.act("p1", { type: "passHost", playerId: "p0" });
    mockHub = { ...r.view("p1"), code: "ROOM" };
    await act(async () => root.render(createElement(PlayPage)));
    r.act("p0", { type: "passHost", playerId: "p1" });
    mockHub = { ...r.view("p1"), code: "ROOM" };
    await act(async () => root.render(createElement(PlayPage)));
    expect(container.textContent).toContain("You're now the host");

    r.act("p1", { type: "passHost", playerId: "p0" });
    mockHub = { ...r.view("p1"), code: "ROOM" };
    await act(async () => root.render(createElement(PlayPage)));
    expect(container.textContent).not.toContain("You're now the host");
  });
});

describe("Phase 1A Item 2: G2 Invite link & QR in all rooms", () => {
  it("renders prominent Invite card in noTv lobbies with neutral copy (no 'no TV needed')", async () => {
    const r = makeRoom(2, (h) => {
      h.noTv = true;
    });
    mockHub = { ...r.view("p0"), code: "ROOM" };
    await act(async () => root.render(createElement(PlayPage)));

    const invite = container.querySelector('section[aria-label="Invite friends"]');
    expect(invite).not.toBeNull();
    expect(invite!.textContent).toContain("Invite friends");
    expect(invite!.textContent).not.toContain("no TV needed");
    expect(invite!.textContent).toContain("ROOM");
    expect(invite!.querySelector('[role="img"][aria-label^="QR code to join"]')).not.toBeNull();
  });

  it("renders compact share + expandable QR toggle in TV lobbies and inside HostMenu mid-game", async () => {
    const r = makeRoom(3, (h) => {
      h.noTv = false;
    });
    mockHub = { ...r.view("p0"), code: "ROOM" };
    await act(async () => root.render(createElement(PlayPage)));

    // Compact invite bar in TV lobby: QR hidden until toggled.
    const invite = container.querySelector('section[aria-label="Invite friends"]')!;
    expect(invite).not.toBeNull();
    expect(invite.textContent).toContain("Share invite link (ROOM)");
    expect(invite.querySelector('[role="img"][aria-label^="QR code to join"]')).toBeNull();

    const qrToggle = [...invite.querySelectorAll("button")].find((b) => b.textContent === "QR code")!;
    expect(qrToggle.getAttribute("aria-expanded")).toBe("false");
    await act(async () => qrToggle.click());
    expect(qrToggle.getAttribute("aria-expanded")).toBe("true");
    expect(invite.querySelector('[role="img"][aria-label^="QR code to join"]')).not.toBeNull();

    // Start a game and open HostMenu: Invite share + QR is available mid-game.
    r.act("p0", { type: "startGame" });
    mockHub = { ...r.view("p0"), code: "ROOM" };
    await act(async () => root.render(createElement(PlayPage)));
    const hostMenuBtn = container.querySelector('button[aria-label="Host menu"]') as HTMLButtonElement;
    await act(async () => hostMenuBtn.click());

    const dialog = container.querySelector('[role="dialog"]')!;
    expect(dialog.textContent).toContain("Invite friends");
    expect(dialog.textContent).toContain("Share invite link (ROOM)");
    expect(dialog.textContent).not.toContain("no TV needed");
  });
});

describe("Phase 1A Item 3: G3 House Deck in noTv rooms", () => {
  it("shows House Deck in HostMenu for noTv rooms with hasHouseDeck=true and hides it for legacy rooms without houseKeyHash", async () => {
    // New noTv room with houseKeyHash -> shows House Deck with creator's device copy.
    const withDeck = makeRoom(2, (h) => {
      h.noTv = true;
      h.houseKeyHash = "hashed-key";
      h.houseCount = 4;
    });
    mockHub = { ...withDeck.view("p0"), code: "ROOM" };
    await act(async () => root.render(createElement(PlayPage)));
    const hostMenuBtn = container.querySelector('button[aria-label="Host menu"]') as HTMLButtonElement;
    await act(async () => hostMenuBtn.click());

    const dialog = container.querySelector('[role="dialog"]')!;
    expect(dialog.textContent).toContain("House deck (4)");
    expect(dialog.textContent).toContain("room creator's device");

    // Legacy noTv room with houseKeyHash = null -> hides House Deck so no broken 404 button appears.
    const legacy = makeRoom(2, (h) => {
      h.noTv = true;
      h.houseKeyHash = null;
      h.houseCount = 0;
    });
    mockHub = { ...legacy.view("p0"), code: "ROOM" };
    await act(async () => root.render(createElement(PlayPage)));
    expect(container.querySelector('[role="dialog"]')!.textContent).not.toContain("House deck");
  });

  it("Join page startWithoutTv passes houseKey in POST /api/rooms", async () => {
    const fetchMock = vi.fn(async () => new Response(JSON.stringify({ code: "WXYZ" }), { status: 200 }));
    vi.stubGlobal("fetch", fetchMock);

    await act(async () => root.render(createElement(Join)));
    const btn = [...container.querySelectorAll("button")].find((b) => b.textContent?.includes("Start a phones-only room"))!;
    await act(async () => btn.click());

    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe("/api/rooms");
    expect(JSON.parse(String(init.body))).toEqual({ noTv: true, houseKey: "mock-house-key-1234567890" });
    expect(routerPush).toHaveBeenCalledWith("/play/WXYZ");
  });
});

describe("Phase 1A Item 4: G4 TV autoplay, statechange, forgetTv escape hatch, and / Host & play", () => {
  it("Home page offers 'Host & play on this device' (no rememberTv, sends houseKey) and unlocks audio on TV click", async () => {
    const fetchMock = vi.fn(async () => new Response(JSON.stringify({ code: "PLAY" }), { status: 200 }));
    vi.stubGlobal("fetch", fetchMock);

    await act(async () => root.render(createElement(Home)));
    expect(container.textContent).toContain("Show the game on this screen");
    expect(container.textContent).toContain("Host & play on this device");
    expect(container.textContent).toContain("Join with a code");

    // Host & play creates a noTv room with houseKey and does NOT call rememberTv().
    const hostPlayBtn = [...container.querySelectorAll("button")].find((b) =>
      b.textContent?.includes("Host & play on this device"),
    )!;
    await act(async () => hostPlayBtn.click());
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(JSON.parse(String(init.body))).toEqual({ noTv: true, houseKey: "mock-house-key-1234567890" });
    expect(rememberTvSpy).not.toHaveBeenCalled();
    expect(routerPush).toHaveBeenCalledWith("/play/PLAY");

    // Clicking "Show the game on this screen" unlocks audio and remembers TV.
    unlockAudioSpy.mockClear();
    const tvBtn = [...container.querySelectorAll("button")].find((b) =>
      b.textContent?.includes("Show the game on this screen"),
    )!;
    await act(async () => tvBtn.click());
    expect(unlockAudioSpy).toHaveBeenCalledTimes(1);
    expect(rememberTvSpy).toHaveBeenCalledTimes(1);
  });

  it("Join page TV button unlocks audio before routing to /tv", async () => {
    await act(async () => root.render(createElement(Join)));
    const tvBtn = [...container.querySelectorAll("button")].find((b) =>
      b.textContent?.includes("This is the TV, show the QR code"),
    )!;
    await act(async () => tvBtn.click());
    expect(unlockAudioSpy).toHaveBeenCalledTimes(1);
    expect(rememberTvSpy).toHaveBeenCalledTimes(1);
    expect(routerReplace).toHaveBeenCalledWith("/tv");
  });

  it("TV header and AutoHost expose 'Join a game instead' calling forgetTv(), and spectator /tv/[code] never calls rememberTv()", async () => {
    // 1. TV Display lobby on a non-TV UA (even after rememberTv makes deviceKind() === 'tv') keeps 'Join a game instead'.
    const r = makeRoom(1);
    mockHub = { ...r.view("display"), code: "ROOM" };
    mockDeviceKind = "tv";
    mockIsTvUserAgent = false;
    await act(async () => root.render(createElement(TvPage)));
    expect(rememberTvSpy).toHaveBeenCalledTimes(1);

    const escapeBtn = [...container.querySelectorAll("button")].find((b) =>
      b.textContent?.includes("Join a game instead"),
    )!;
    expect(escapeBtn).toBeTruthy();
    await act(async () => escapeBtn.click());
    expect(forgetTvSpy).toHaveBeenCalledTimes(1);
    expect(routerPush).toHaveBeenCalledWith("/join");

    // 1b. TV Display header hides 'Join a game instead' on real TV user agents so a stray remote click can't leave mid-game.
    mockIsTvUserAgent = true;
    await act(async () => root.unmount());
    root = createRoot(container);
    await act(async () => root.render(createElement(TvPage)));
    const tvHeaderEscapeBtn = [...container.querySelectorAll("button")].find((b) =>
      b.textContent?.includes("Join a game instead"),
    );
    expect(tvHeaderEscapeBtn).toBeUndefined();

    // 2. Visiting /tv/[code] without a display token (unsure spectator visit) never calls rememberTv() or auto-redirects.
    vi.useFakeTimers();
    rememberTvSpy.mockClear();
    forgetTvSpy.mockClear();
    routerReplace.mockClear();
    mockDeviceKind = "unsure";
    mockIsTvUserAgent = false;
    mockDisplayToken = null;
    await act(async () => root.unmount());
    root = createRoot(container);
    await act(async () => root.render(createElement(TvPage)));
    await act(async () => {
      vi.advanceTimersByTime(5000);
    });
    expect(rememberTvSpy).not.toHaveBeenCalled();
    expect(routerReplace).not.toHaveBeenCalled();
    expect(container.textContent).toContain("This screen isn't hosting room ROOM.");

    // 2b. Visiting /tv/[code] without a display token on a TV device shows Restart (with escape hatch) and hands off to /tv after 2500ms.
    rememberTvSpy.mockClear();
    routerReplace.mockClear();
    mockDeviceKind = "tv";
    mockIsTvUserAgent = true;
    mockDisplayToken = null;
    await act(async () => root.unmount());
    root = createRoot(container);
    await act(async () => root.render(createElement(TvPage)));
    expect(container.textContent).toContain("This screen isn't hosting room ROOM.");
    expect(
      [...container.querySelectorAll("button")].find((b) => b.textContent?.includes("Join a game instead")),
    ).toBeTruthy();
    await act(async () => {
      vi.advanceTimersByTime(2499);
    });
    expect(routerReplace).not.toHaveBeenCalled();
    await act(async () => {
      vi.advanceTimersByTime(1);
    });
    expect(rememberTvSpy).not.toHaveBeenCalled();
    expect(routerReplace).toHaveBeenCalledWith("/tv");

    // 3. AutoHost also offers 'Join a game instead' calling forgetTv().
    vi.useRealTimers();
    mockDeviceKind = "unsure";
    mockIsTvUserAgent = false;
    const pendingFetch = vi.fn(() => new Promise<Response>(() => {}));
    vi.stubGlobal("fetch", pendingFetch);
    await act(async () => root.unmount());
    root = createRoot(container);
    await act(async () => root.render(createElement(AutoHost)));
    const autoEscapeBtn = [...container.querySelectorAll("button")].find((b) =>
      b.textContent?.includes("Join a game instead"),
    )!;
    expect(autoEscapeBtn).toBeTruthy();
    await act(async () => autoEscapeBtn.click());
    expect(forgetTvSpy).toHaveBeenCalledTimes(1);
    expect(routerPush).toHaveBeenCalledWith("/join");
  });

  it("isTvUserAgent() distinguishes TV user agents from desktops even after rememberTv()", async () => {
    const device = await vi.importActual<typeof import("@/lib/client/device")>("@/lib/client/device");
    const originalUa = navigator.userAgent;
    try {
      device.forgetTv();
      Object.defineProperty(navigator, "userAgent", {
        value: "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 Chrome/120.0.0.0 Safari/537.36",
        configurable: true,
      });
      expect(device.isTvUserAgent()).toBe(false);
      expect(device.deviceKind()).toBe("unsure");

      device.rememberTv();
      expect(device.deviceKind()).toBe("tv");
      expect(device.isTvUserAgent()).toBe(false);

      device.forgetTv();
      Object.defineProperty(navigator, "userAgent", {
        value: "Mozilla/5.0 (SMART-TV; LINUX; Tizen 6.5) AppleWebKit/537.36",
        configurable: true,
      });
      expect(device.isTvUserAgent()).toBe(true);
      expect(device.deviceKind()).toBe("tv");
    } finally {
      device.forgetTv();
      Object.defineProperty(navigator, "userAgent", { value: originalUa, configurable: true });
    }
  });

  it("useTvAudio clears blocked immediately on async resume / statechange without waiting 3s", async () => {
    vi.useFakeTimers();
    const r = makeRoom(1);
    mockHub = { ...r.view("display"), code: "ROOM" };
    mockAudioReady = false;

    let resolveResume!: (ready: boolean) => void;
    unlockAudioSpy.mockImplementation(
      () =>
        new Promise<boolean>((resolve) => {
          resolveResume = resolve;
        }),
    );

    await act(async () => root.render(createElement(TvPage)));

    // After 300ms first try + 150ms fallback (450ms total), blocked warning appears because resume is pending.
    await act(async () => {
      vi.advanceTimersByTime(460);
    });
    expect(container.textContent).toContain("blocking sound");

    // Now audio context transitions to running asynchronously (well before 3000ms retry).
    mockAudioReady = true;
    await act(async () => {
      for (const fn of audioStateListeners) fn();
      resolveResume(true);
      await Promise.resolve();
    });
    expect(container.textContent).not.toContain("blocking sound");
  });
});

describe("Phase 1A Item 5: Gap 3.6 voice-call badge in HostLobby", () => {
  it("shows 'Best in person or on voice call' badge on sway, mafia, and twotruths, and not on trivia or bluff", async () => {
    const r = makeRoom(3, (h) => {
      h.selectedGame = "sway";
    });
    mockHub = { ...r.view("p0"), code: "ROOM" };
    await act(async () => root.render(createElement(PlayPage)));

    // Click 'All' filter so every game card is visible.
    const allChip = [...container.querySelectorAll("button")].find((b) => b.textContent?.startsWith("All"))!;
    await act(async () => allChip.click());

    const cards = [...container.querySelectorAll('button[role="radio"]')];
    const cardFor = (name: string) => cards.find((c) => c.textContent?.includes(name))!;

    expect(cardFor("Sway").textContent).toContain("Best in person or on voice call");
    expect(cardFor("Mafia").textContent).toContain("Best in person or on voice call");
    expect(cardFor("Two Truths & a Lie").textContent).toContain("Best in person or on voice call");
    expect(cardFor("Trivia Night").textContent).not.toContain("Best in person or on voice call");
    expect(cardFor("Bluffinitions").textContent).not.toContain("Best in person or on voice call");
    expect(cardFor("Doodle Telephone").textContent).not.toContain("Best in person or on voice call");
  });
});

describe("Phase 1A sound.ts AudioContext statechange & async unlock", () => {
  it("resolves unlockAudio() asynchronously and notifies onAudioStateChange subscribers on statechange", async () => {
    const sound = await vi.importActual<typeof import("@/lib/client/sound")>("@/lib/client/sound");
    let state: AudioContextState = "suspended";
    const listeners: Record<string, Array<() => void>> = {};
    let resolveResume!: () => void;

    class FakeAudioContext {
      sampleRate = 44100;
      currentTime = 0;
      destination = {};
      get state() {
        return state;
      }
      addEventListener(event: string, fn: () => void) {
        (listeners[event] ??= []).push(fn);
      }
      createGain() {
        return {
          gain: { setTargetAtTime: vi.fn(), value: 1 },
          connect() {
            return this;
          },
        };
      }
      createDynamicsCompressor() {
        return {
          threshold: { value: 0 },
          ratio: { value: 1 },
          connect() {
            return this;
          },
        };
      }
      createBuffer(_ch: number, len: number) {
        return { getChannelData: () => new Float32Array(len) };
      }
      resume() {
        return new Promise<void>((resolve) => {
          resolveResume = () => {
            state = "running";
            for (const fn of listeners.statechange ?? []) fn();
            resolve();
          };
        });
      }
    }

    vi.stubGlobal("AudioContext", FakeAudioContext);
    const changes: boolean[] = [];
    const unsubscribe = sound.onAudioStateChange(() => changes.push(sound.audioReady()));

    const pending = sound.unlockAudio();
    expect(sound.audioReady()).toBe(false);

    resolveResume();
    expect(await pending).toBe(true);
    expect(sound.audioReady()).toBe(true);
    expect(changes.length).toBeGreaterThanOrEqual(1);
    expect(changes.at(-1)).toBe(true);

    unsubscribe();
  });
});

