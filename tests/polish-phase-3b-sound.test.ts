// @vitest-environment happy-dom
import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  audioReady,
  onAudioStateChange,
  resetAudioForTests,
  setSound,
  sfx,
  soundSettings,
  unlockAudio,
} from "@/lib/client/sound";
import { DeviceSoundControls } from "@/app/play/[code]/PhoneSound";
import {
  deviceAudioLevels,
  initNoTvRoomAudio,
  resetPhoneAudioForTests,
  resolvePhoneAudio,
  roomAudioMode,
  usePhoneAudioState,
} from "@/lib/client/phoneAudio";
import type { HubView } from "@/lib/hub/view";
import { makeRoom } from "./helpers";

interface FakeAudioHarness {
  getState: () => string;
  setState: (next: string, emit?: boolean) => void;
  resumeSpy: ReturnType<typeof vi.fn>;
  oscillatorCount: () => number;
  masterGainCalls: Array<[number, number, number]>;
  sfxGainCalls: Array<[number, number, number]>;
  musicGainCalls: Array<[number, number, number]>;
}

function installFakeAudioContext(opts?: {
  initialState?: string;
  autoResolveResume?: boolean;
}): FakeAudioHarness {
  let state = opts?.initialState ?? "suspended";
  const autoResolve = opts?.autoResolveResume ?? true;
  const listeners: Record<string, Array<() => void>> = {};
  let oscillators = 0;
  const gains: Array<Array<[number, number, number]>> = [];

  const resumeSpy = vi.fn(() => {
    if (autoResolve) {
      state = "running";
      for (const fn of listeners.statechange ?? []) fn();
    }
    return Promise.resolve();
  });

  class FakeAudioContext {
    sampleRate = 44100;
    currentTime = 1;
    destination = {};
    get state() {
      return state;
    }
    addEventListener(event: string, fn: () => void) {
      (listeners[event] ??= []).push(fn);
    }
    createGain() {
      const calls: Array<[number, number, number]> = [];
      gains.push(calls);
      return {
        gain: {
          value: 1,
          setTargetAtTime: (v: number, t: number, tc: number) => {
            calls.push([v, t, tc]);
          },
          setValueAtTime: vi.fn(),
          exponentialRampToValueAtTime: vi.fn(),
          linearRampToValueAtTime: vi.fn(),
          cancelScheduledValues: vi.fn(),
        },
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
    createOscillator() {
      oscillators++;
      return {
        type: "sine",
        frequency: { setValueAtTime: vi.fn() },
        connect() {
          return this;
        },
        start: vi.fn(),
        stop: vi.fn(),
      };
    }
    resume() {
      return resumeSpy();
    }
  }

  vi.stubGlobal("AudioContext", FakeAudioContext);

  return {
    getState: () => state,
    setState: (next: string, emit = true) => {
      state = next;
      if (emit) {
        for (const fn of listeners.statechange ?? []) fn();
      }
    },
    resumeSpy,
    oscillatorCount: () => oscillators,
    get masterGainCalls() {
      return gains[0] ?? [];
    },
    get sfxGainCalls() {
      return gains[1] ?? [];
    },
    get musicGainCalls() {
      return gains[2] ?? [];
    },
  };
}

function setDocumentVisibility(value: DocumentVisibilityState) {
  Object.defineProperty(document, "visibilityState", {
    configurable: true,
    value,
  });
}

beforeEach(() => {
  resetAudioForTests();
  resetPhoneAudioForTests();
  localStorage.clear();
  setDocumentVisibility("visible");
});

afterEach(() => {
  vi.useRealTimers();
  resetAudioForTests();
  resetPhoneAudioForTests();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  localStorage.clear();
  setDocumentVisibility("visible");
});

describe("Phase 3B Outcome 2: iOS AudioContext interrupted recovery", () => {
  it("recovers automatically via statechange when interrupted while visible", async () => {
    const fake = installFakeAudioContext({ initialState: "running" });
    expect(await unlockAudio()).toBe(true);
    expect(audioReady()).toBe(true);
    expect(fake.resumeSpy).not.toHaveBeenCalled();

    const transitions: boolean[] = [];
    const unsub = onAudioStateChange(() => transitions.push(audioReady()));

    // Simulate iOS Siri/alert interruption while page stays visible.
    fake.setState("interrupted", true);
    await Promise.resolve();

    expect(fake.resumeSpy).toHaveBeenCalledTimes(1);
    expect(audioReady()).toBe(true);
    expect(transitions).toContain(false);
    expect(transitions.at(-1)).toBe(true);
    unsub();
  });

  it("recovers on visibilitychange when interrupted while backgrounded (iOS call / app switch)", async () => {
    const fake = installFakeAudioContext({ initialState: "running" });
    expect(await unlockAudio()).toBe(true);

    // Phone goes to background / call arrives -> interrupted.
    setDocumentVisibility("hidden");
    fake.setState("interrupted", true);
    expect(audioReady()).toBe(false);
    // Should not attempt resume while hidden.
    expect(fake.resumeSpy).not.toHaveBeenCalled();

    // User returns to Safari -> visibilitychange recovers audio.
    setDocumentVisibility("visible");
    document.dispatchEvent(new Event("visibilitychange"));
    await Promise.resolve();

    expect(fake.resumeSpy).toHaveBeenCalledTimes(1);
    expect(audioReady()).toBe(true);
  });

  it("recovers when iOS transitions interrupted -> suspended after interruption ends", async () => {
    const fake = installFakeAudioContext({ initialState: "running", autoResolveResume: false });
    expect(await unlockAudio()).toBe(true);

    // Interruption starts while hidden.
    setDocumentVisibility("hidden");
    fake.setState("interrupted", true);
    expect(fake.resumeSpy).not.toHaveBeenCalled();

    // User returns to app and iOS transitions interrupted -> suspended.
    setDocumentVisibility("visible");
    fake.resumeSpy.mockImplementationOnce(() => {
      fake.setState("running", true);
      return Promise.resolve();
    });
    fake.setState("suspended", true);
    await Promise.resolve();

    expect(fake.resumeSpy).toHaveBeenCalledTimes(1);
    expect(audioReady()).toBe(true);
  });

  it("handles a rejected resume() during recovery without sticking the recovering flag", async () => {
    vi.useFakeTimers();
    const fake = installFakeAudioContext({ initialState: "running", autoResolveResume: false });
    expect(await unlockAudio()).toBe(true);

    fake.resumeSpy.mockRejectedValueOnce(new Error("NotAllowedError"));
    fake.setState("interrupted", true);
    await Promise.resolve();
    await Promise.resolve();

    expect(fake.resumeSpy).toHaveBeenCalledTimes(1);
    expect(audioReady()).toBe(false);

    // After backoff passes, a subsequent visibilitychange retries and succeeds.
    vi.advanceTimersByTime(300);
    fake.resumeSpy.mockImplementationOnce(() => {
      fake.setState("running", true);
      return Promise.resolve();
    });
    document.dispatchEvent(new Event("visibilitychange"));
    await Promise.resolve();

    expect(fake.resumeSpy).toHaveBeenCalledTimes(2);
    expect(audioReady()).toBe(true);
  });

  it("throttles and caps recoverAudio() retries when iOS flaps rapidly between running and interrupted", async () => {
    vi.useFakeTimers();
    const fake = installFakeAudioContext({ initialState: "running" });
    expect(await unlockAudio()).toBe(true);

    // Rapid synchronous flapping during a call must not fire a resume() per event.
    for (let i = 0; i < 6; i++) {
      fake.setState("interrupted", true);
      await Promise.resolve();
    }
    expect(fake.resumeSpy).toHaveBeenCalledTimes(1);

    // Even advancing past exponential backoff stops at the attempt cap (4 total).
    const waits = [300, 600, 1100, 2100, 2100];
    for (const ms of waits) {
      vi.advanceTimersByTime(ms);
      fake.setState("interrupted", true);
      await Promise.resolve();
    }
    expect(fake.resumeSpy).toHaveBeenCalledTimes(4);

    // After the quiet reset window (5s), recovery works again for a new interruption.
    vi.advanceTimersByTime(5000);
    fake.setState("interrupted", true);
    await Promise.resolve();
    expect(fake.resumeSpy).toHaveBeenCalledTimes(5);
  });

  it("clears the recovering flag on timeout if ctx.resume() never settles", async () => {
    vi.useFakeTimers();
    const fake = installFakeAudioContext({ initialState: "running", autoResolveResume: false });
    expect(await unlockAudio()).toBe(true);

    // First recovery hangs forever.
    fake.resumeSpy.mockImplementationOnce(() => new Promise<void>(() => {}));
    fake.setState("interrupted", true);
    expect(fake.resumeSpy).toHaveBeenCalledTimes(1);

    // Before the recovery timeout expires, visibilitychange is ignored.
    vi.advanceTimersByTime(1000);
    document.dispatchEvent(new Event("visibilitychange"));
    expect(fake.resumeSpy).toHaveBeenCalledTimes(1);

    // Once the timeout clears `recovering`, the next visibilitychange recovers.
    vi.advanceTimersByTime(2500);
    fake.resumeSpy.mockImplementationOnce(() => {
      fake.setState("running", true);
      return Promise.resolve();
    });
    document.dispatchEvent(new Event("visibilitychange"));
    await Promise.resolve();

    expect(fake.resumeSpy).toHaveBeenCalledTimes(2);
    expect(audioReady()).toBe(true);
  });

  it("reschedules a recovery attempt blocked by backoff once the backoff window clears", async () => {
    vi.useFakeTimers();
    const fake = installFakeAudioContext({ initialState: "running", autoResolveResume: false });
    expect(await unlockAudio()).toBe(true);

    // Attempt 1 fails immediately at t=0.
    fake.resumeSpy.mockRejectedValueOnce(new Error("NotAllowedError"));
    fake.setState("interrupted", true);
    await Promise.resolve();
    await Promise.resolve();
    expect(fake.resumeSpy).toHaveBeenCalledTimes(1);
    expect(audioReady()).toBe(false);

    // At t=100ms (inside the 250ms backoff window), iOS transitions interrupted -> suspended
    // and another visibilitychange arrives at t=120ms. Both are blocked by backoff, and a
    // single retry is scheduled for t=250ms.
    vi.advanceTimersByTime(100);
    fake.setState("suspended", true);
    vi.advanceTimersByTime(20);
    document.dispatchEvent(new Event("visibilitychange"));
    expect(fake.resumeSpy).toHaveBeenCalledTimes(1);

    fake.resumeSpy.mockImplementationOnce(() => {
      fake.setState("running", true);
      return Promise.resolve();
    });

    // Just before the backoff window clears (t=240ms), retry has not fired yet.
    vi.advanceTimersByTime(120);
    expect(fake.resumeSpy).toHaveBeenCalledTimes(1);

    // At t=250ms, the scheduled retry fires automatically without another event.
    vi.advanceTimersByTime(10);
    await Promise.resolve();
    expect(fake.resumeSpy).toHaveBeenCalledTimes(2);
    expect(audioReady()).toBe(true);

    // A scheduled retry does not fire if the page goes hidden before the backoff clears.
    vi.advanceTimersByTime(5000);
    fake.resumeSpy.mockRejectedValueOnce(new Error("NotAllowedError"));
    fake.setState("interrupted", true);
    await Promise.resolve();
    await Promise.resolve();
    expect(fake.resumeSpy).toHaveBeenCalledTimes(3);

    vi.advanceTimersByTime(100);
    fake.setState("suspended", true);
    setDocumentVisibility("hidden");
    vi.advanceTimersByTime(200);
    expect(fake.resumeSpy).toHaveBeenCalledTimes(3);
  });
});

describe("Phase 3B Outcome 3: iOS Silent-switch playback session & silent media priming", () => {
  it("sets navigator.audioSession.type = 'playback' and primes silent media only when playback: true, and re-applies on interrupted-to-visible recovery", async () => {
    const fake = installFakeAudioContext({ initialState: "running" });

    const audioSession = { type: "auto" };
    Object.defineProperty(navigator, "audioSession", {
      configurable: true,
      value: audioSession,
    });

    const createdAudios: HTMLAudioElement[] = [];
    const origCreate = document.createElement.bind(document);
    vi.spyOn(document, "createElement").mockImplementation(((tag: string) => {
      const el = origCreate(tag);
      if (tag.toLowerCase() === "audio") {
        (el as HTMLAudioElement).play = vi.fn(() => Promise.resolve());
        createdAudios.push(el as HTMLAudioElement);
      }
      return el;
    }) as typeof document.createElement);

    // Default unlockAudio() without playback: true leaves audioSession untouched.
    await unlockAudio();
    expect(audioSession.type).toBe("auto");
    expect(createdAudios.length).toBe(0);

    // Explicit playback: true switches audioSession to 'playback' and primes silent media.
    await unlockAudio({ playback: true });
    expect(audioSession.type).toBe("playback");
    expect(createdAudios.length).toBe(1);
    expect(createdAudios[0].src).toMatch(/^data:audio\/wav;base64,/);
    expect(createdAudios[0].hasAttribute("playsinline")).toBe(true);
    expect(createdAudios[0].muted).toBe(false);
    expect(createdAudios[0].play).toHaveBeenCalledTimes(1);

    // Real interrupted-to-visible recovery path re-applies audioSession.type & re-primes audio.
    audioSession.type = "ambient";
    setDocumentVisibility("hidden");
    fake.setState("interrupted", true);
    expect(fake.resumeSpy).not.toHaveBeenCalled();
    expect(audioSession.type).toBe("ambient");

    setDocumentVisibility("visible");
    document.dispatchEvent(new Event("visibilitychange"));
    await Promise.resolve();

    expect(fake.resumeSpy).toHaveBeenCalledTimes(1);
    expect(audioReady()).toBe(true);
    expect(audioSession.type).toBe("playback");
    expect(createdAudios.length).toBe(1);
    expect(createdAudios[0].play).toHaveBeenCalledTimes(2);
  });

  it("leaves navigator.audioSession.type alone on an unconfigured TV-room phone and on mount-time unlock", async () => {
    vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
    const fake = installFakeAudioContext({ initialState: "suspended" });

    const audioSession = { type: "auto" };
    Object.defineProperty(navigator, "audioSession", {
      configurable: true,
      value: audioSession,
    });

    const createdAudios: HTMLAudioElement[] = [];
    const origCreate = document.createElement.bind(document);
    vi.spyOn(document, "createElement").mockImplementation(((tag: string) => {
      const el = origCreate(tag);
      if (tag.toLowerCase() === "audio") {
        (el as HTMLAudioElement).play = vi.fn(() => Promise.resolve());
        createdAudios.push(el as HTMLAudioElement);
      }
      return el;
    }) as typeof document.createElement);

    function Harness({ code, view }: { code: string; view: HubView }) {
      usePhoneAudioState(code, view);
      return null;
    }

    const r = makeRoom(2, (h) => {
      h.noTv = false;
      h.sound = { muted: false, music: 0.45, sfx: 0.7 };
    });
    const tvView = { ...r.view("p1"), code: "ROOM" };

    const container = document.createElement("div");
    document.body.append(container);
    const root = createRoot(container);

    // Mount unconfigured TV-room phone -> mount-time unlock & taps leave audioSession untouched.
    await act(async () => {
      root.render(createElement(Harness, { code: "ROOM", view: tvView }));
    });
    expect(audioSession.type).toBe("auto");
    expect(createdAudios.length).toBe(0);

    await act(async () => {
      window.dispatchEvent(new Event("touchend"));
      window.dispatchEvent(new Event("click"));
      window.dispatchEvent(new Event("keydown"));
    });
    expect(audioSession.type).toBe("auto");
    expect(createdAudios.length).toBe(0);

    // Even after an interrupted -> visible recovery, unconfigured TV phone leaves audioSession alone.
    await act(async () => {
      setDocumentVisibility("hidden");
      fake.setState("interrupted", true);
      setDocumentVisibility("visible");
      document.dispatchEvent(new Event("visibilitychange"));
      await Promise.resolve();
    });
    expect(audioSession.type).toBe("auto");
    expect(createdAudios.length).toBe(0);

    // Explicit opt-in mode ("sfx"): mount-time unlock still does not set audioSession until a gesture.
    await act(async () => root.unmount());
    resetAudioForTests();
    installFakeAudioContext({ initialState: "suspended" });
    roomAudioMode.set("ROOM", "sfx");
    const root2 = createRoot(container);
    await act(async () => {
      root2.render(createElement(Harness, { code: "ROOM", view: tvView }));
    });
    expect(audioSession.type).toBe("auto");
    expect(createdAudios.length).toBe(0);

    await act(async () => {
      window.dispatchEvent(new Event("click"));
    });
    expect(audioSession.type).toBe("playback");
    expect(createdAudios.length).toBe(1);

    await act(async () => root2.unmount());
    container.remove();
  });

  it("restores navigator.audioSession.type to 'auto' when a TV-room phone switches back to Follow TV", async () => {
    vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
    const fake = installFakeAudioContext({ initialState: "running" });

    const audioSession = { type: "auto" };
    Object.defineProperty(navigator, "audioSession", {
      configurable: true,
      value: audioSession,
    });

    const origCreate = document.createElement.bind(document);
    vi.spyOn(document, "createElement").mockImplementation(((tag: string) => {
      const el = origCreate(tag);
      if (tag.toLowerCase() === "audio") {
        (el as HTMLAudioElement).play = vi.fn(() => Promise.resolve());
      }
      return el;
    }) as typeof document.createElement);

    function Harness({ code, view }: { code: string; view: HubView }) {
      const audio = usePhoneAudioState(code, view);
      return createElement(DeviceSoundControls, {
        code,
        noTv: view.noTv,
        blocked: audio.blocked,
      });
    }

    const r = makeRoom(2, (h) => {
      h.noTv = false;
      h.sound = { muted: false, music: 0.45, sfx: 0.7 };
    });
    const tvView = { ...r.view("p1"), code: "ROOM" };

    const container = document.createElement("div");
    document.body.append(container);
    const root = createRoot(container);

    await act(async () => {
      root.render(createElement(Harness, { code: "ROOM", view: tvView }));
    });
    expect(audioSession.type).toBe("auto");

    const findChip = (label: string) =>
      Array.from(container.querySelectorAll("button")).find((b) =>
        b.textContent?.includes(label),
      )!;

    // Pick SFX only -> enters playback session.
    await act(async () => {
      findChip("SFX only").click();
    });
    expect(roomAudioMode.get("ROOM")).toBe("sfx");
    expect(audioSession.type).toBe("playback");

    // Switch back to Follow TV -> restores audioSession.type to "auto".
    await act(async () => {
      findChip("Follow TV").click();
    });
    expect(roomAudioMode.get("ROOM")).toBeNull();
    expect(audioSession.type).toBe("auto");

    // Subsequent taps and interrupted-to-visible recovery stay in "auto".
    await act(async () => {
      window.dispatchEvent(new Event("click"));
      setDocumentVisibility("hidden");
      fake.setState("interrupted", true);
      setDocumentVisibility("visible");
      document.dispatchEvent(new Event("visibilitychange"));
      await Promise.resolve();
    });
    expect(audioSession.type).toBe("auto");

    // Same when switching Music + SFX -> Follow TV.
    await act(async () => {
      findChip("Music + SFX").click();
    });
    expect(audioSession.type).toBe("playback");

    await act(async () => {
      findChip("Follow TV").click();
    });
    expect(audioSession.type).toBe("auto");

    await act(async () => root.unmount());
    container.remove();
  });
});

describe("Phase 3B Outcomes 1, 4, 5: Per-device isolation, mute enforcement, and SFX-only policy", () => {
  it("setSound(..., { persist: false }) applies runtime levels and silences sfx.lock() without mutating localStorage['cp.sound']", async () => {
    const fake = installFakeAudioContext({ initialState: "running" });
    localStorage.setItem("cp.sound", JSON.stringify({ muted: false, music: 0.9, sfx: 0.8 }));

    await unlockAudio();
    setSound({ muted: true, music: 0, sfx: 0 }, { persist: false });

    // Global cp.sound storage must remain untouched!
    expect(JSON.parse(localStorage.getItem("cp.sound")!)).toEqual({
      muted: false,
      music: 0.9,
      sfx: 0.8,
    });
    expect(soundSettings().muted).toBe(true);

    // Muted sfx.lock() creates zero oscillators.
    sfx.lock();
    expect(fake.oscillatorCount()).toBe(0);

    // Unmuting in SFX-only mode allows sfx.lock() while keeping music at 0.
    setSound({ muted: false, music: 0, sfx: 0.6 }, { persist: false });
    sfx.lock();
    expect(fake.oscillatorCount()).toBeGreaterThan(0);
    expect(fake.musicGainCalls.at(-1)?.[0]).toBe(0);
  });

  it("resolvePhoneAudio keeps noTv non-creators off by default, creator on all, and SFX-only free of looping music", () => {
    const roomSound = { muted: false, music: 0.45, sfx: 0.7 };
    const levels = { music: 0.5, sfx: 0.8 };

    // Non-creator in noTv room -> off by default (anti-echo).
    const nonCreator = resolvePhoneAudio({ noTv: true, storedMode: null, levels, roomSound });
    expect(nonCreator).toMatchObject({
      mode: "off",
      cuesSfx: false,
      music: false,
      sportsAudio: false,
      shouldUnlock: false,
      output: { muted: true, music: 0, sfx: 0 },
    });

    // Creator initialized with initNoTvRoomAudio -> all (Music + SFX).
    initNoTvRoomAudio("ABCD");
    expect(roomAudioMode.get("ABCD")).toBe("all");
    const creator = resolvePhoneAudio({
      noTv: true,
      storedMode: roomAudioMode.get("ABCD"),
      levels,
      roomSound,
    });
    expect(creator).toMatchObject({
      mode: "all",
      cuesSfx: true,
      music: true,
      sportsAudio: true,
      shouldUnlock: true,
      output: { muted: false, music: 0.5, sfx: 0.8 },
    });

    // SFX-only mode for voice calls -> SFX & sports on, looping music off.
    const sfxOnly = resolvePhoneAudio({
      noTv: true,
      storedMode: "sfx",
      levels,
      roomSound: { muted: true, music: 0, sfx: 0 }, // ignored because per-device preference is decoupled
    });
    expect(sfxOnly).toMatchObject({
      mode: "sfx",
      cuesSfx: true,
      music: false,
      sportsAudio: true,
      shouldUnlock: true,
      output: { muted: false, music: 0, sfx: 0.8 },
    });
  });

  it("TV-room phone defaults to respecting view.sound.muted for local tap SFX while leaving room cues/music/sports to TV", () => {
    const levels = { music: 0.5, sfx: 0.8 };

    const mutedTv = resolvePhoneAudio({
      noTv: false,
      storedMode: null,
      levels,
      roomSound: { muted: true, music: 0.45, sfx: 0.7 },
    });
    expect(mutedTv).toMatchObject({
      cuesSfx: false,
      music: false,
      sportsAudio: false,
      shouldUnlock: false,
      output: { muted: true, music: 0, sfx: 0.7 },
    });

    const unmutedTv = resolvePhoneAudio({
      noTv: false,
      storedMode: null,
      levels,
      roomSound: { muted: false, music: 0.45, sfx: 0.65 },
    });
    expect(unmutedTv).toMatchObject({
      cuesSfx: false,
      music: false,
      sportsAudio: false,
      shouldUnlock: true,
      output: { muted: false, music: 0, sfx: 0.65 },
    });

    // Local device levels persist independently of cp.sound.
    deviceAudioLevels.set({ sfx: 0.35, music: 0.25 });
    expect(deviceAudioLevels.get()).toEqual({ sfx: 0.35, music: 0.25 });
    expect(localStorage.getItem("cp.sound")).toBeNull();
  });
});
