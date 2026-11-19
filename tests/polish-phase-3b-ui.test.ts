// @vitest-environment happy-dom
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { buildHubView, type HubView } from "@/lib/hub/view";
import type { GolfView } from "@/games/sports/golf";
import type { PoolView } from "@/games/sports/pool";
import { makeRoom } from "./helpers";

const routerPush = vi.fn();
const routerReplace = vi.fn();
const mockSend = vi.fn(async () => true);

let mockHub: HubView | null = null;
let mockCountdown: { seconds: number; paused: boolean } | null = null;
let mockSeat: { token: string; playerId: string } | null = { token: "t0", playerId: "p0" };
let mockDisplayToken: string | null = null;
let mockAudioReady = true;

const setSoundSpy = vi.fn();
const unlockAudioSpy = vi.fn<(opts?: { playback?: boolean }) => Promise<boolean>>(async () => mockAudioReady);
const sfxSpies: Record<string, ReturnType<typeof vi.fn>> = {};
const getSfxSpy = (name: string) => (sfxSpies[name] ??= vi.fn());

const setMoodSpy = vi.fn();
const setMusicSceneSpy = vi.fn();
const setPausedSpy = vi.fn();
const setUrgentSpy = vi.fn();
const duckSpy = vi.fn();
const resumeMusicSpy = vi.fn();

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
      serverNow: () => mockHub?.game?.id === "minigolf" || mockHub?.game?.id === "pool" ? 10_000 : Date.now(),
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
  lastDisplay: {
    get: () => null,
    set: vi.fn(),
    clear: vi.fn(),
  },
  profile: { get: () => null, set: vi.fn() },
  houseKey: () => "mock-house-key",
  clientId: () => "mock-client-id",
  useStored: <T,>(fn: () => T) => fn(),
}));

vi.mock("@/lib/client/device", () => ({
  deviceKind: () => "unsure",
  isTvUserAgent: () => false,
  rememberTv: vi.fn(),
  forgetTv: vi.fn(),
}));

vi.mock("@/lib/client/sound", () => ({
  unlockAudio: (opts?: { playback?: boolean }) => unlockAudioSpy(opts),
  audioReady: () => mockAudioReady,
  audioGraph: () => null,
  onAudioStateChange: () => () => {},
  setSound: (...args: unknown[]) => setSoundSpy(...args),
  sfx: new Proxy(
    {},
    {
      get: (_target, prop: string) => getSfxSpy(prop),
    },
  ),
}));

vi.mock("@/lib/client/music", () => ({
  duck: (...args: unknown[]) => duckSpy(...args),
  resumeMusic: (...args: unknown[]) => resumeMusicSpy(...args),
  setMusicScene: (...args: unknown[]) => setMusicSceneSpy(...args),
  setMood: (...args: unknown[]) => setMoodSpy(...args),
  setPaused: (...args: unknown[]) => setPausedSpy(...args),
  setUrgent: (...args: unknown[]) => setUrgentSpy(...args),
}));

import PlayPage from "@/app/play/[code]/page";
import TvPage from "@/app/tv/[code]/page";
import Join from "@/app/join/page";
import Home from "@/app/page";
import { GolfPhone, GolfTv, PoolPhone, PoolTv } from "@/games/sports/screens";
import {
  initNoTvRoomAudio,
  resetPhoneAudioForTests,
  roomAudioMode,
} from "@/lib/client/phoneAudio";

let root: Root;
let container: HTMLDivElement;

function clearSpies() {
  setSoundSpy.mockClear();
  unlockAudioSpy.mockClear();
  setMoodSpy.mockClear();
  setMusicSceneSpy.mockClear();
  setPausedSpy.mockClear();
  setUrgentSpy.mockClear();
  duckSpy.mockClear();
  resumeMusicSpy.mockClear();
  for (const fn of Object.values(sfxSpies)) fn.mockClear();
}

beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  resetPhoneAudioForTests();
  localStorage.clear();
  window.history.replaceState(null, "", "/play/ROOM");
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
  mockHub = null;
  mockCountdown = null;
  mockSeat = { token: "t0", playerId: "p0" };
  mockDisplayToken = null;
  mockAudioReady = true;
  mockSend.mockReset().mockResolvedValue(true);
  routerPush.mockReset();
  routerReplace.mockReset();
  clearSpies();
});

afterEach(async () => {
  vi.useRealTimers();
  await act(async () => root.unmount());
  container.remove();
  document.body.style.overflow = "";
  resetPhoneAudioForTests();
  localStorage.clear();
  vi.unstubAllGlobals();
});

function makeActiveGolfRoom(noTv: boolean) {
  const r = makeRoom(2, (h) => {
    h.selectedGame = "minigolf";
    h.noTv = noTv;
  });
  r.act("p0", { type: "startGame" });
  // Advance past ready countdown into play.
  r.tick(5_000);
  const st = r.state<{ phaseId: number }>();
  r.game("p0", { type: "shoot", stroke: 0, angle: 0, power: 40, phaseId: st.phaseId });
  // Advance slightly so time >= shot.at (shot.at = now + 350).
  r.tick(400);
  return r;
}

function makeActivePoolRoom(noTv: boolean) {
  const r = makeRoom(2, (h) => {
    h.selectedGame = "pool";
    h.noTv = noTv;
  });
  r.act("p0", { type: "startGame" });
  r.tick(5_000);
  const st = r.state<{ phaseId: number }>();
  r.game("p0", { type: "shoot", angle: 0, power: 70, phaseId: st.phaseId });
  r.tick(400);
  return r;
}

describe("Phase 3B Outcome 1 & 4: No-TV phone audio, controls, and per-device isolation", () => {
  it("creator phone runs sound cues & music in noTv rooms, while non-creator stays opt-in off with hint", async () => {
    const r = makeRoom(2, (h) => {
      h.noTv = true;
      h.selectedGame = "trivia";
    });

    // Non-creator (p1): no initNoTvRoomAudio called -> defaults to off.
    mockSeat = { token: "t1", playerId: "p1" };
    mockHub = { ...r.view("p1"), code: "ROOM" };
    await act(async () => root.render(createElement(PlayPage)));

    expect(setMoodSpy).toHaveBeenLastCalledWith("off");
    expect(setSoundSpy).toHaveBeenLastCalledWith(
      { muted: true, music: 0, sfx: 0 },
      { persist: false },
    );

    // Trigger a game start stage transition -> non-creator stays silent.
    r.act("p0", { type: "startGame" });
    mockHub = { ...r.view("p1"), code: "ROOM" };
    clearSpies();
    await act(async () => root.render(createElement(PlayPage)));
    expect(getSfxSpy("go")).not.toHaveBeenCalled();
    expect(getSfxSpy("ready")).not.toHaveBeenCalled();
    expect(setMoodSpy).not.toHaveBeenCalledWith("vote");

    // Non-creator opens TopBar sound button -> sees anti-echo / voice-call opt-in hint.
    const soundBtn = container.querySelector(
      'button[aria-label="Sound on this device: Off"]',
    ) as HTMLButtonElement | null;
    expect(soundBtn).not.toBeNull();
    await act(async () => soundBtn!.click());

    const dialog = container.querySelector('[role="dialog"][aria-label="Sound on this device"]');
    expect(dialog).not.toBeNull();
    expect(dialog!.textContent).toContain("Off by default");
    expect(dialog!.textContent).toContain("SFX only");
    expect(dialog!.textContent).toContain("Music + SFX");
  });

  it("exposes per-device sound controls in HostMenu for noTv rooms without sending room-wide sound mutations", async () => {
    const r = makeRoom(2, (h) => {
      h.noTv = true;
    });
    initNoTvRoomAudio("ROOM", "all");
    mockSeat = { token: "t0", playerId: "p0" };
    mockHub = { ...r.view("p0"), code: "ROOM" };

    await act(async () => root.render(createElement(PlayPage)));
    // Creator phone starts music in lobby.
    expect(setMoodSpy).toHaveBeenLastCalledWith("lobby");
    expect(setSoundSpy).toHaveBeenLastCalledWith(
      { muted: false, music: 0.45, sfx: 0.7 },
      { persist: false },
    );

    // Open Host menu -> Sound on this device is exposed in noTv rooms.
    const hostMenuBtn = container.querySelector('button[aria-label="Host menu"]') as HTMLButtonElement;
    await act(async () => hostMenuBtn.click());

    const hostDialog = container.querySelector('[role="dialog"][aria-label="Host menu"]')!;
    expect(hostDialog.textContent).toContain("Sound on this device");
    expect(hostDialog.textContent).not.toContain("TV sound");

    // Switch to SFX only inside HostMenu.
    const sfxBtn = Array.from(hostDialog.querySelectorAll("button")).find((b) =>
      b.textContent?.includes("SFX only"),
    )!;
    await act(async () => sfxBtn.click());

    expect(roomAudioMode.get("ROOM")).toBe("sfx");
    expect(mockSend).not.toHaveBeenCalled();
    expect(setMoodSpy).toHaveBeenLastCalledWith("off");
    expect(setSoundSpy).toHaveBeenLastCalledWith(
      { muted: false, music: 0, sfx: 0.7 },
      { persist: false },
    );

    // Changing room-wide view.sound.muted externally must NOT mute this device.
    r.hub.sound.muted = true;
    mockHub = { ...r.view("p0"), code: "ROOM" };
    clearSpies();
    await act(async () => root.render(createElement(PlayPage)));
    expect(setSoundSpy).not.toHaveBeenCalledWith(
      expect.objectContaining({ muted: true }),
      expect.anything(),
    );
  });

  it("initializes creator device audio when starting a noTv room from /join or /", async () => {
    const fetchMock = vi.fn(async () => ({
      ok: true,
      json: async () => ({ code: "WXYZ" }),
    }));
    vi.stubGlobal("fetch", fetchMock);

    // /join "Start a phones-only room"
    await act(async () => root.render(createElement(Join)));
    const joinNoTvBtn = Array.from(container.querySelectorAll("button")).find((b) =>
      b.textContent?.includes("Start a phones-only room"),
    )!;
    await act(async () => joinNoTvBtn.click());

    expect(unlockAudioSpy).toHaveBeenCalledTimes(1);
    expect(unlockAudioSpy).toHaveBeenCalledWith({ playback: true });
    expect(roomAudioMode.get("WXYZ")).toBe("all");
    expect(routerPush).toHaveBeenCalledWith("/play/WXYZ");

    // / "Host & play on this device"
    resetPhoneAudioForTests();
    unlockAudioSpy.mockClear();
    fetchMock.mockResolvedValueOnce({
      ok: true,
      json: async () => ({ code: "QWER" }),
    });
    await act(async () => root.render(createElement(Home)));
    const homeHostBtn = Array.from(container.querySelectorAll("button")).find((b) =>
      b.textContent?.includes("Host & play on this device"),
    )!;
    await act(async () => homeHostBtn.click());

    expect(unlockAudioSpy).toHaveBeenCalledTimes(1);
    expect(unlockAudioSpy).toHaveBeenCalledWith({ playback: true });
    expect(roomAudioMode.get("QWER")).toBe("all");
    expect(routerPush).toHaveBeenCalledWith("/play/QWER");
  });

  it("carries roomAudioMode over to the new code when following MovedScreen", async () => {
    const r = makeRoom(2, (h) => {
      h.noTv = true;
    });
    roomAudioMode.set("ROOM", "sfx");
    mockSeat = { token: "t1", playerId: "p1" };
    mockHub = { ...r.view("p1"), code: "ROOM", movedTo: "NEWC" };

    await act(async () => root.render(createElement(PlayPage)));
    const joinNewBtn = Array.from(container.querySelectorAll("button")).find((b) =>
      b.textContent?.includes("Join room NEWC"),
    ) as HTMLButtonElement;
    expect(joinNewBtn).toBeTruthy();

    await act(async () => joinNewBtn.click());
    expect(roomAudioMode.get("NEWC")).toBe("sfx");
    expect(routerPush).toHaveBeenCalledWith("/play/NEWC");

    // If old room had no explicit override, new room remains unset.
    await act(async () => root.unmount());
    root = createRoot(container);
    resetPhoneAudioForTests();
    routerPush.mockReset();
    mockHub = { ...r.view("p1"), code: "ROOM", movedTo: "NEXT" };
    await act(async () => root.render(createElement(PlayPage)));
    const joinNextBtn = Array.from(container.querySelectorAll("button")).find((b) =>
      b.textContent?.includes("Join room NEXT"),
    ) as HTMLButtonElement;
    await act(async () => joinNextBtn.click());
    expect(roomAudioMode.get("NEXT")).toBeNull();
    expect(routerPush).toHaveBeenCalledWith("/play/NEXT");
  });
});

describe("Phase 3B Outcome 5: SFX-only mode for voice calls", () => {
  it("plays stage cues and countdown ticks in SFX-only mode without starting looping music", async () => {
    const r = makeRoom(2, (h) => {
      h.noTv = true;
      h.selectedGame = "trivia";
    });
    roomAudioMode.set("ROOM", "sfx");
    mockSeat = { token: "t1", playerId: "p1" };
    mockHub = { ...r.view("p1"), code: "ROOM" };
    mockCountdown = null;

    await act(async () => root.render(createElement(PlayPage)));
    expect(setMoodSpy).toHaveBeenLastCalledWith("off");
    expect(setMusicSceneSpy).not.toHaveBeenCalled();

    // Start game -> stage changes -> stage cue fires, music remains off.
    r.act("p0", { type: "startGame" });
    mockHub = { ...r.view("p1"), code: "ROOM" };
    mockCountdown = { seconds: 3, paused: false };
    clearSpies();

    await act(async () => root.render(createElement(PlayPage)));
    expect(setMoodSpy).not.toHaveBeenCalledWith("vote");
    expect(setMoodSpy).not.toHaveBeenCalledWith("lobby");
    expect(setMusicSceneSpy).not.toHaveBeenCalled();
    expect(duckSpy).not.toHaveBeenCalled();
    expect(getSfxSpy("urgent")).toHaveBeenCalledTimes(1);
  });
});

describe("Phase 3B Outcome 6: No host-succession speaker hopping", () => {
  it("does not enable audio on a non-creator phone when host succession promotes them to host", async () => {
    const r = makeRoom(2, (h) => {
      h.noTv = true;
      h.selectedGame = "trivia";
    });
    mockSeat = { token: "t1", playerId: "p1" };
    mockHub = { ...r.view("p1"), code: "ROOM" };
    expect(mockHub.me?.isHost).toBe(false);

    await act(async () => root.render(createElement(PlayPage)));
    expect(setMoodSpy).toHaveBeenLastCalledWith("off");
    expect(setSoundSpy).toHaveBeenLastCalledWith(
      { muted: true, music: 0, sfx: 0 },
      { persist: false },
    );

    // Simulate host succession: p0 goes away past grace period -> p1 promoted to host.
    r.tick(1_000, ["p0"]);
    r.tick(40_000, ["p0"]);
    mockHub = { ...r.view("p1"), code: "ROOM" };
    expect(mockHub.me?.isHost).toBe(true);

    clearSpies();
    await act(async () => root.render(createElement(PlayPage)));

    // p1 became host, but audio MUST stay off (no speaker hopping!).
    expect(roomAudioMode.get("ROOM")).toBeNull();
    expect(setMoodSpy).not.toHaveBeenCalledWith("lobby");
    expect(setSoundSpy).not.toHaveBeenCalledWith(
      expect.objectContaining({ muted: false }),
      expect.anything(),
    );
  });

  it("keeps audio running on the original speaker device if host passes to someone else", async () => {
    const r = makeRoom(2, (h) => {
      h.noTv = true;
    });
    initNoTvRoomAudio("ROOM", "all");
    mockSeat = { token: "t0", playerId: "p0" };
    mockHub = { ...r.view("p0"), code: "ROOM" };
    expect(mockHub.me?.isHost).toBe(true);

    await act(async () => root.render(createElement(PlayPage)));
    expect(setMoodSpy).toHaveBeenLastCalledWith("lobby");

    // Pass host to p1 -> p0 is no longer host, but p0 explicitly owns its local audio.
    r.act("p0", { type: "passHost", playerId: "p1" });
    mockHub = { ...r.view("p0"), code: "ROOM" };
    expect(mockHub.me?.isHost).toBe(false);

    clearSpies();
    await act(async () => root.render(createElement(PlayPage)));
    expect(setMoodSpy).not.toHaveBeenCalledWith("off");
    expect(setSoundSpy).not.toHaveBeenCalledWith(
      expect.objectContaining({ muted: true }),
      expect.anything(),
    );
  });
});

describe("Phase 3B Outcome 7: useSportsAudio gated behind explicit audio prop", () => {
  it("does not run useSportsAudio on GolfTv / PoolTv / GolfPhone / PoolPhone unless audio={true}", async () => {
    const golfRoom = makeActiveGolfRoom(true);
    const golfHub = golfRoom.view("p0");
    const golfGame = golfHub.game!.view as GolfView;

    // Default (omitted audio) -> silent.
    await act(async () =>
      root.render(
        createElement(GolfTv, { hub: golfHub, game: golfGame, seconds: 60 }),
      ),
    );
    expect(getSfxSpy("putt")).not.toHaveBeenCalled();

    // Explicit audio={false} -> silent.
    await act(async () =>
      root.render(
        createElement(GolfPhone, {
          hub: golfHub,
          game: golfGame,
          sendGame: mockSend,
          seconds: 60,
          audio: false,
        }),
      ),
    );
    expect(getSfxSpy("putt")).not.toHaveBeenCalled();

    // Explicit audio={true} on GolfPhone -> emits putt SFX!
    await act(async () =>
      root.render(
        createElement(GolfPhone, {
          hub: golfHub,
          game: golfGame,
          sendGame: mockSend,
          seconds: 60,
          audio: true,
        }),
      ),
    );
    expect(getSfxSpy("putt")).toHaveBeenCalledTimes(1);

    // Same gating check for PoolTv and PoolPhone.
    clearSpies();
    const poolRoom = makeActivePoolRoom(true);
    const poolHub = poolRoom.view("p0");
    const poolGame = poolHub.game!.view as PoolView;

    await act(async () =>
      root.render(
        createElement(PoolTv, { hub: poolHub, game: poolGame, seconds: 30 }),
      ),
    );
    expect(getSfxSpy("clack")).not.toHaveBeenCalled();

    await act(async () =>
      root.render(
        createElement(PoolPhone, {
          hub: poolHub,
          game: poolGame,
          sendGame: mockSend,
          seconds: 30,
          audio: false,
        }),
      ),
    );
    expect(getSfxSpy("clack")).not.toHaveBeenCalled();

    await act(async () =>
      root.render(
        createElement(PoolPhone, {
          hub: poolHub,
          game: poolGame,
          sendGame: mockSend,
          seconds: 30,
          audio: true,
        }),
      ),
    );
    expect(getSfxSpy("clack")).toHaveBeenCalledTimes(1);
  });

  it("wires sports audio on PlayPage in noTv rooms only when the phone opted into audio, and keeps SpectatorDisplay silent", async () => {
    const poolRoom = makeActivePoolRoom(true);

    // Non-creator phone (default off) -> no Pool clack.
    mockSeat = { token: "t1", playerId: "p1" };
    mockHub = { ...poolRoom.view("p1"), code: "ROOM" };
    await act(async () => root.render(createElement(PlayPage)));
    expect(getSfxSpy("clack")).not.toHaveBeenCalled();

    // Opt into SFX-only -> PoolPhone gets audio={true} and emits clack.
    await act(async () => {
      roomAudioMode.set("ROOM", "sfx");
    });
    expect(getSfxSpy("clack")).toHaveBeenCalledTimes(1);

    // SpectatorDisplay on /tv/ROOM#v=tok never fires sports audio.
    clearSpies();
    window.history.replaceState(null, "", "/tv/ROOM#v=spec-tok");
    mockDisplayToken = null;
    mockHub = {
      ...buildHubView(poolRoom.hub, { kind: "spectator" }, poolRoom.present(), poolRoom.clock.now, 1),
      code: "ROOM",
    };
    await act(async () => root.render(createElement(TvPage)));
    expect(getSfxSpy("clack")).not.toHaveBeenCalled();

    // Real TV Display (with displayToken) passes audio={true} and emits clack.
    clearSpies();
    window.history.replaceState(null, "", "/tv/ROOM");
    mockDisplayToken = "display-secret";
    mockHub = { ...poolRoom.view("display"), code: "ROOM" };
    await act(async () => root.render(createElement(TvPage)));
    expect(getSfxSpy("clack")).toHaveBeenCalledTimes(1);
  });

  it("exposes per-device sound controls in ProfileSheet and respects view.sound.muted on TV-room phones", async () => {
    const r = makeRoom(2, (h) => {
      h.noTv = false;
      h.sound.muted = true;
    });
    mockSeat = { token: "t1", playerId: "p1" };
    mockHub = { ...r.view("p1"), code: "ROOM" };

    await act(async () => root.render(createElement(PlayPage)));
    // TV-room phone with no local override applies view.sound.muted locally without persisting.
    expect(setSoundSpy).toHaveBeenLastCalledWith(
      { muted: true, music: 0, sfx: 0.7 },
      { persist: false },
    );

    // Open ProfileSheet -> Sound on this device shows Follow TV as the honest default in TV rooms.
    const avatarBtn = container.querySelector(
      'button[aria-label="Change your name or icon"]',
    ) as HTMLButtonElement;
    await act(async () => avatarBtn.click());
    const profileDialog = container.querySelector('[role="dialog"][aria-label="Your name and icon"]')!;
    expect(profileDialog.textContent).toContain("Sound on this device");

    const findChip = (label: string) =>
      Array.from(profileDialog.querySelectorAll("button")).find((b) =>
        b.textContent?.includes(label),
      )!;
    expect(findChip("Follow TV").getAttribute("aria-pressed")).toBe("true");
    expect(findChip("Off").getAttribute("aria-pressed")).toBe("false");

    // Picking Off explicitly mutes local tap sounds with a visible state change.
    await act(async () => findChip("Off").click());
    expect(roomAudioMode.get("ROOM")).toBe("off");
    expect(findChip("Off").getAttribute("aria-pressed")).toBe("true");
    expect(findChip("Follow TV").getAttribute("aria-pressed")).toBe("false");
    expect(setSoundSpy).toHaveBeenLastCalledWith(
      { muted: true, music: 0, sfx: 0 },
      { persist: false },
    );

    // Picking Follow TV clears the explicit override back to TV-following behavior.
    await act(async () => findChip("Follow TV").click());
    expect(roomAudioMode.get("ROOM")).toBeNull();
    expect(findChip("Follow TV").getAttribute("aria-pressed")).toBe("true");
    expect(setSoundSpy).toHaveBeenLastCalledWith(
      { muted: true, music: 0, sfx: 0.7 },
      { persist: false },
    );

    // Opt into SFX only locally -> unlocks in playback mode & does NOT send room sound mutation to server.
    unlockAudioSpy.mockClear();
    await act(async () => findChip("SFX only").click());
    expect(mockSend).not.toHaveBeenCalled();
    expect(unlockAudioSpy).toHaveBeenCalledWith({ playback: true });
    expect(setSoundSpy).toHaveBeenLastCalledWith(
      { muted: false, music: 0, sfx: 0.7 },
      { persist: false },
    );
  });
});
