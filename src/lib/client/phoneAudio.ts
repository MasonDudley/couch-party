"use client";

// Per-device phone audio preferences, decoupled from room-wide `view.sound`
// and from transient `isHost` succession.

import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import type { HubView } from "@/lib/hub/view";
import { audioReady, onAudioStateChange, setSound, unlockAudio, type SoundSettings } from "@/lib/client/sound";
import { resumeMusic, setMood } from "@/lib/client/music";

export type DeviceAudioMode = "off" | "sfx" | "all";

export interface DeviceAudioLevels {
  music: number;
  sfx: number;
}

export interface ResolvedPhoneAudio {
  /** Effective audio mode for UI display on this device. */
  mode: DeviceAudioMode;
  /** Whether the user (or room creation) explicitly chose a mode for this room. */
  explicit: boolean;
  /** Run room sound cues (stage cues, join/done pops, countdown ticks). */
  cuesSfx: boolean;
  /** Run procedural looping background music. */
  music: boolean;
  /** Run sports physics audio (Golf / Pool) on this device. */
  sportsAudio: boolean;
  /** Effective Web Audio output settings applied locally without persisting to cp.sound. */
  output: SoundSettings;
  /** Whether this device wants audio unlocked on user gesture. */
  shouldUnlock: boolean;
  /** Whether gestures should request iOS playback audioSession (explicit sfx/all only). */
  playback: boolean;
}

const DEFAULT_LEVELS: DeviceAudioLevels = { music: 0.45, sfx: 0.7 };
const CHANGE = "cp-phone-audio";
const ROOM_PREFIX = "cp.phoneAudio.room.";
const LEVELS_KEY = "cp.phoneAudio.levels";

const memory = new Map<string, string>();

function clamp01(value: unknown, fallback: number): number {
  return typeof value === "number" && Number.isFinite(value) ? Math.max(0, Math.min(1, value)) : fallback;
}

function isMode(value: unknown): value is DeviceAudioMode {
  return value === "off" || value === "sfx" || value === "all";
}

function readRaw(key: string): string | null {
  const mem = memory.get(key);
  if (mem !== undefined) return mem;
  if (typeof window === "undefined") return null;
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

function writeRaw(key: string, value: unknown) {
  const raw = JSON.stringify(value);
  if (typeof window === "undefined") {
    memory.set(key, raw);
    return;
  }
  try {
    localStorage.setItem(key, raw);
    if (localStorage.getItem(key) === raw) {
      memory.delete(key);
    } else {
      memory.set(key, raw);
    }
  } catch {
    memory.set(key, raw);
  }
  window.dispatchEvent(new Event(CHANGE));
}

function removeRaw(key: string) {
  memory.delete(key);
  if (typeof window === "undefined") return;
  try {
    localStorage.removeItem(key);
  } catch {}
  window.dispatchEvent(new Event(CHANGE));
}

function subscribe(onChange: () => void) {
  if (typeof window === "undefined") return () => {};
  window.addEventListener(CHANGE, onChange);
  window.addEventListener("storage", onChange);
  return () => {
    window.removeEventListener(CHANGE, onChange);
    window.removeEventListener("storage", onChange);
  };
}

function roomKey(code: string) {
  return `${ROOM_PREFIX}${code.toUpperCase()}`;
}

export const roomAudioMode = {
  get(code: string): DeviceAudioMode | null {
    const raw = readRaw(roomKey(code));
    if (!raw) return null;
    try {
      const parsed: unknown = JSON.parse(raw);
      return isMode(parsed) ? parsed : null;
    } catch {
      return null;
    }
  },
  set(code: string, mode: DeviceAudioMode) {
    writeRaw(roomKey(code), mode);
  },
  clear(code: string) {
    removeRaw(roomKey(code));
  },
};

export const deviceAudioLevels = {
  get(): DeviceAudioLevels {
    const raw = readRaw(LEVELS_KEY);
    if (!raw) return { ...DEFAULT_LEVELS };
    try {
      const parsed = JSON.parse(raw) as Partial<DeviceAudioLevels> | null;
      return {
        music: clamp01(parsed?.music, DEFAULT_LEVELS.music),
        sfx: clamp01(parsed?.sfx, DEFAULT_LEVELS.sfx),
      };
    } catch {
      return { ...DEFAULT_LEVELS };
    }
  },
  set(patch: Partial<DeviceAudioLevels>) {
    const cur = deviceAudioLevels.get();
    writeRaw(LEVELS_KEY, {
      music: clamp01(patch.music, cur.music),
      sfx: clamp01(patch.sfx, cur.sfx),
    });
  },
};

/**
 * Mark this device as the creator/speaker of a newly created noTv room.
 * Bound strictly to this device + room code (never to transient `isHost`).
 */
export function initNoTvRoomAudio(code: string, mode: DeviceAudioMode = "all") {
  roomAudioMode.set(code, mode);
}

/** Reactive per-room audio mode (`undefined` during SSR before hydration). */
export function useRoomAudioMode(code: string): DeviceAudioMode | null | undefined {
  const upper = code.toUpperCase();
  const raw = useSyncExternalStore(
    subscribe,
    () => JSON.stringify(roomAudioMode.get(upper)),
    () => undefined,
  );
  return useMemo(() => (raw === undefined ? undefined : (JSON.parse(raw) as DeviceAudioMode | null)), [raw]);
}

/** Reactive per-device volume sliders (music & sfx). */
export function useDeviceAudioLevels(): DeviceAudioLevels {
  const raw = useSyncExternalStore(
    subscribe,
    () => JSON.stringify(deviceAudioLevels.get()),
    () => JSON.stringify(DEFAULT_LEVELS),
  );
  return useMemo(() => JSON.parse(raw) as DeviceAudioLevels, [raw]);
}

/**
 * Pure policy mapping room mode + local device preference + room sound into
 * effective phone audio behavior. Never depends on `view.me.isHost`.
 */
export function resolvePhoneAudio({
  noTv,
  storedMode,
  levels,
  roomSound,
}: {
  noTv: boolean;
  storedMode: DeviceAudioMode | null;
  levels: DeviceAudioLevels;
  roomSound: SoundSettings;
}): ResolvedPhoneAudio {
  // Explicit per-device mode wins in every room (and in noTv rooms defaults to
  // "off" for anyone who didn't create the room, preventing multi-phone echo).
  if (noTv || storedMode !== null) {
    const mode: DeviceAudioMode = storedMode ?? "off";
    if (mode === "off") {
      return {
        mode,
        explicit: storedMode !== null,
        cuesSfx: false,
        music: false,
        sportsAudio: false,
        output: { muted: true, music: 0, sfx: 0 },
        shouldUnlock: false,
        playback: false,
      };
    }
    if (mode === "sfx") {
      return {
        mode,
        explicit: true,
        cuesSfx: true,
        music: false,
        sportsAudio: true,
        output: { muted: false, music: 0, sfx: levels.sfx },
        shouldUnlock: levels.sfx > 0,
        playback: levels.sfx > 0,
      };
    }
    return {
      mode: "all",
      explicit: true,
      cuesSfx: true,
      music: true,
      sportsAudio: true,
      output: { muted: false, music: levels.music, sfx: levels.sfx },
      shouldUnlock: levels.music > 0 || levels.sfx > 0,
      playback: levels.music > 0 || levels.sfx > 0,
    };
  }

  // TV room with no explicit phone override: the TV plays room music, cues,
  // and sports audio; local phone tap SFX (e.g. Sway lock, Pattern Panic pads)
  // respect the room's sound mute and SFX volume.
  return {
    mode: "off",
    explicit: false,
    cuesSfx: false,
    music: false,
    sportsAudio: false,
    output: { muted: roomSound.muted, music: 0, sfx: roomSound.sfx },
    shouldUnlock: !roomSound.muted && roomSound.sfx > 0,
    playback: false,
  };
}

export function audioModeIcon(mode: DeviceAudioMode): string {
  if (mode === "all") return "🔊";
  if (mode === "sfx") return "🔔";
  return "🔇";
}

export function audioModeLabel(mode: DeviceAudioMode): string {
  if (mode === "all") return "Music + SFX";
  if (mode === "sfx") return "SFX only";
  return "Off";
}

/**
 * Drives per-device audio settings, gesture unlock (click/touchend/keydown),
 * and music resumption on /play/[code]. Never mutates room-wide `view.sound`.
 */
export function usePhoneAudioState(code: string, view: HubView | null) {
  const storedMode = useRoomAudioMode(code);
  const levels = useDeviceAudioLevels();
  const [blocked, setBlocked] = useState(false);

  const resolved = useMemo<ResolvedPhoneAudio>(() => {
    if (!view || storedMode === undefined) {
      return {
        mode: "off",
        explicit: false,
        cuesSfx: false,
        music: false,
        sportsAudio: false,
        output: { muted: true, music: 0, sfx: 0 },
        shouldUnlock: false,
        playback: false,
      };
    }
    return resolvePhoneAudio({
      noTv: view.noTv,
      storedMode,
      levels,
      roomSound: view.sound,
    });
  }, [view, storedMode, levels]);

  const musicRef = useRef(resolved.music);
  useEffect(() => {
    musicRef.current = resolved.music;
  }, [resolved.music]);

  const viewRef = useRef(view);
  useEffect(() => {
    viewRef.current = view;
  }, [view]);

  // Apply effective local levels without writing to TV's global cp.sound key.
  useEffect(() => {
    if (!view || storedMode === undefined) return;
    setSound(resolved.output, { persist: false });
  }, [view, storedMode, resolved.output]);

  // Stop music cleanly if this phone unmounts while playing.
  useEffect(() => {
    return () => {
      setMood("off");
    };
  }, []);

  // Unlock AudioContext on reliable WebKit gestures (touchend / click / keydown)
  // only when this device actually wants audio. Only explicit sfx/all gestures
  // request playback audioSession; TV-room defaults and mount-time unlock do not.
  useEffect(() => {
    if (!resolved.shouldUnlock) {
      queueMicrotask(() => setBlocked(false));
      return;
    }
    let alive = true;
    const sync = () => {
      if (!alive) return;
      const ready = audioReady();
      setBlocked(!ready);
      if (ready && musicRef.current) resumeMusic();
    };
    const tryMountUnlock = () => {
      void unlockAudio().then(sync);
    };
    const tryGestureUnlock = () => {
      const currentView = viewRef.current;
      if (!currentView) return;
      const latest = resolvePhoneAudio({
        noTv: currentView.noTv,
        storedMode: roomAudioMode.get(code),
        levels: deviceAudioLevels.get(),
        roomSound: currentView.sound,
      });
      if (!latest.shouldUnlock) return;
      void unlockAudio(latest.playback ? { playback: true } : { playback: false }).then(sync);
    };
    const unsubscribe = onAudioStateChange(sync);
    if (audioReady()) {
      sync();
    } else {
      // Attempt immediate resume (succeeds if already unlocked from the room
      // creation click); otherwise stays blocked until the next tap/click.
      tryMountUnlock();
    }
    window.addEventListener("touchend", tryGestureUnlock, { passive: true });
    window.addEventListener("click", tryGestureUnlock);
    window.addEventListener("keydown", tryGestureUnlock);
    return () => {
      alive = false;
      unsubscribe();
      window.removeEventListener("touchend", tryGestureUnlock);
      window.removeEventListener("click", tryGestureUnlock);
      window.removeEventListener("keydown", tryGestureUnlock);
    };
  }, [code, resolved.shouldUnlock, resolved.playback]);

  return {
    ...resolved,
    blocked: resolved.shouldUnlock && blocked,
  };
}

/** Test-only helper to clear stored per-device phone audio preferences. */
export function resetPhoneAudioForTests() {
  memory.clear();
  if (typeof window === "undefined") return;
  try {
    const keys: string[] = [];
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i);
      if (k && (k === LEVELS_KEY || k.startsWith(ROOM_PREFIX))) keys.push(k);
    }
    for (const k of keys) localStorage.removeItem(k);
  } catch {}
}
