"use client";

// Shared audio graph: everything is synthesized, so there is nothing to download
// and nothing to license. Routing: sfx bus + music bus → master → speakers.

let ctx: AudioContext | null = null;
let master: GainNode | null = null;
let sfxBus: GainNode | null = null;
let musicBus: GainNode | null = null;
let noise: AudioBuffer | null = null;

export interface SoundSettings {
  muted: boolean;
  music: number;
  sfx: number;
}

let settings: SoundSettings = { muted: false, music: 0.45, sfx: 0.7 };

if (typeof window !== "undefined") {
  try {
    const saved = JSON.parse(
      localStorage.getItem("cp.sound") ??
        localStorage.getItem("dp.sound") ??
        "null",
    );
    if (saved) {
      settings = {
        muted: Boolean(saved.muted),
        // Older saves only had a single "volume".
        sfx:
          typeof saved.sfx === "number"
            ? saved.sfx
            : typeof saved.volume === "number"
              ? saved.volume
              : settings.sfx,
        music: typeof saved.music === "number" ? saved.music : settings.music,
      };
    }
  } catch {}
}

export function soundSettings(): SoundSettings {
  return { ...settings };
}

export function setSound(next: Partial<SoundSettings>, opts?: { persist?: boolean }) {
  settings = { ...settings, ...next };
  if (opts?.persist !== false) {
    try {
      localStorage.setItem("cp.sound", JSON.stringify(settings));
    } catch {}
  }
  applyLevels();
}

function applyLevels() {
  if (!ctx || !master || !sfxBus || !musicBus) return;
  const t = ctx.currentTime;
  master.gain.setTargetAtTime(settings.muted ? 0 : 1, t, 0.05);
  sfxBus.gain.setTargetAtTime(settings.sfx, t, 0.05);
  musicBus.gain.setTargetAtTime(settings.music * 0.6, t, 0.05);
}

// 46-byte valid 8kHz 8-bit mono silent PCM WAV used to nudge iOS Safari (< 17,
// or where navigator.audioSession is absent) from Ambient to Playback so Web
// Audio plays even when the hardware Silent switch is on.
const SILENT_WAV_DATA_URI =
  "data:audio/wav;base64,UklGRiYAAABXQVZFZm10IBAAAAABAAEAQB8AAEAfAAABAAgAZGF0YQIAAACAgA==";

const MAX_RECOVERY_ATTEMPTS = 4;
const RECOVERY_BACKOFF_BASE_MS = 250;
const RECOVERY_RESET_WINDOW_MS = 5000;
const RECOVERY_TIMEOUT_MS = 3000;

let silentAudio: HTMLAudioElement | null = null;
let silentPrimed = false;
let playbackMode = false;
let wasInterrupted = false;
let recovering = false;
let recoveryAttempts = 0;
let lastRecoveryAt = 0;
let recoveryTimer: ReturnType<typeof setTimeout> | null = null;
let retryTimer: ReturnType<typeof setTimeout> | null = null;
let recoveryGen = 0;
let lifecycleBound = false;

function clearRecoveryTimer() {
  if (recoveryTimer !== null) {
    clearTimeout(recoveryTimer);
    recoveryTimer = null;
  }
}

function clearRetryTimer() {
  if (retryTimer !== null) {
    clearTimeout(retryTimer);
    retryTimer = null;
  }
}

function configureAudioSession(type: "playback" | "auto" = "playback") {
  if (typeof navigator === "undefined") return;
  const nav = navigator as Navigator & { audioSession?: { type?: string } };
  if (!nav.audioSession) return;
  try {
    if (nav.audioSession.type !== type) {
      nav.audioSession.type = type;
    }
  } catch {}
}

function primeSilentMedia() {
  if (silentPrimed || typeof document === "undefined") return;
  try {
    if (!silentAudio) {
      silentAudio = document.createElement("audio");
      silentAudio.src = SILENT_WAV_DATA_URI;
      silentAudio.preload = "auto";
      silentAudio.setAttribute("playsinline", "");
      silentAudio.muted = false;
    }
    const playResult = silentAudio.play?.();
    if (playResult && typeof playResult.then === "function") {
      void playResult
        .then(() => {
          silentPrimed = true;
        })
        .catch(() => {});
    } else {
      silentPrimed = true;
    }
  } catch {}
}

const stateListeners = new Set<() => void>();

function notifyState() {
  for (const listener of stateListeners) listener();
}

function isPageVisible() {
  return typeof document === "undefined" || document.visibilityState !== "hidden";
}

function recoverAudio() {
  if (!ctx || recovering) return;
  const state = ctx.state as string;
  if (state === "running" || state === "closed") return;

  const now = Date.now();
  if (recoveryAttempts > 0 && now - lastRecoveryAt >= RECOVERY_RESET_WINDOW_MS) {
    recoveryAttempts = 0;
  }
  if (recoveryAttempts >= MAX_RECOVERY_ATTEMPTS) return;
  if (recoveryAttempts > 0) {
    const minWait = RECOVERY_BACKOFF_BASE_MS * 2 ** (recoveryAttempts - 1);
    const elapsed = now - lastRecoveryAt;
    if (elapsed < minWait) {
      if (retryTimer === null) {
        retryTimer = setTimeout(() => {
          retryTimer = null;
          if (isPageVisible()) recoverAudio();
        }, minWait - elapsed);
      }
      return;
    }
  }

  clearRetryTimer();
  recovering = true;
  recoveryAttempts++;
  lastRecoveryAt = now;
  const gen = ++recoveryGen;
  clearRecoveryTimer();
  recoveryTimer = setTimeout(() => {
    if (recoveryGen === gen) {
      recoveryTimer = null;
      recovering = false;
    }
  }, RECOVERY_TIMEOUT_MS);

  if (playbackMode && !settings.muted) {
    configureAudioSession();
    primeSilentMedia();
  }
  void ctx.resume().then(
    () => {
      if (recoveryGen !== gen) return;
      clearRecoveryTimer();
      recovering = false;
      if ((ctx?.state as string) === "running") {
        wasInterrupted = false;
        applyLevels();
      }
      notifyState();
    },
    () => {
      if (recoveryGen !== gen) return;
      clearRecoveryTimer();
      recovering = false;
    },
  );
}

function handleStateChange() {
  notifyState();
  if (!ctx) return;
  const state = ctx.state as string;
  if (state === "running") {
    clearRetryTimer();
    wasInterrupted = false;
    applyLevels();
    return;
  }
  if (state === "closed") {
    clearRetryTimer();
    return;
  }
  if (state === "interrupted") {
    wasInterrupted = true;
    silentPrimed = false;
    if (isPageVisible()) recoverAudio();
    return;
  }
  if (state === "suspended" && wasInterrupted && isPageVisible()) {
    recoverAudio();
  }
}

function handleVisibilityChange() {
  if (!isPageVisible() || !ctx) return;
  const state = ctx.state as string;
  if (state === "running" || state === "closed") return;
  recoverAudio();
}

function bindLifecycleListeners() {
  if (lifecycleBound || typeof document === "undefined") return;
  lifecycleBound = true;
  document.addEventListener("visibilitychange", handleVisibilityChange);
  window.addEventListener("pageshow", handleVisibilityChange);
}

/** Subscribe to AudioContext state transitions (e.g. suspended → running). */
export function onAudioStateChange(listener: () => void): () => void {
  stateListeners.add(listener);
  return () => {
    stateListeners.delete(listener);
  };
}

export function unlockAudio(opts?: { playback?: boolean }): Promise<boolean> {
  if (typeof window === "undefined" || typeof AudioContext === "undefined") {
    return Promise.resolve(false);
  }
  if (opts?.playback === true) {
    playbackMode = true;
    configureAudioSession("playback");
    primeSilentMedia();
  } else if (opts?.playback === false && playbackMode) {
    playbackMode = false;
    silentPrimed = false;
    configureAudioSession("auto");
  }
  if (!ctx) {
    ctx = new AudioContext();
    ctx.addEventListener?.("statechange", handleStateChange);
    bindLifecycleListeners();
    master = ctx.createGain();
    const limiter = ctx.createDynamicsCompressor();
    limiter.threshold.value = -10;
    limiter.ratio.value = 8;
    master.connect(limiter).connect(ctx.destination);
    sfxBus = ctx.createGain();
    musicBus = ctx.createGain();
    sfxBus.connect(master);
    musicBus.connect(master);
    noise = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate);
    const data = noise.getChannelData(0);
    for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
    applyLevels();
  }
  const state = ctx.state as string;
  if (state === "running") {
    clearRetryTimer();
    return Promise.resolve(true);
  }
  if (state === "closed") {
    clearRetryTimer();
    return Promise.resolve(false);
  }
  return ctx
    .resume()
    .then(() => {
      if ((ctx?.state as string) === "running") {
        clearRetryTimer();
        wasInterrupted = false;
        recoveryAttempts = 0;
        lastRecoveryAt = 0;
        applyLevels();
      }
      notifyState();
      return (ctx?.state as string) === "running";
    })
    .catch(() => false);
}

export function audioReady() {
  return (ctx?.state as string) === "running";
}

/** Internal handles for the music sequencer. */
export function audioGraph() {
  return ctx && musicBus && noise ? { ctx, musicBus, noise } : null;
}

/** Test-only helper to clear module audio state between unit tests. */
export function resetAudioForTests() {
  if (lifecycleBound && typeof document !== "undefined") {
    document.removeEventListener("visibilitychange", handleVisibilityChange);
    window.removeEventListener("pageshow", handleVisibilityChange);
  }
  clearRecoveryTimer();
  clearRetryTimer();
  recoveryGen++;
  ctx = null;
  master = null;
  sfxBus = null;
  musicBus = null;
  noise = null;
  silentAudio = null;
  silentPrimed = false;
  playbackMode = false;
  wasInterrupted = false;
  recovering = false;
  recoveryAttempts = 0;
  lastRecoveryAt = 0;
  lifecycleBound = false;
  stateListeners.clear();
  settings = { muted: false, music: 0.45, sfx: 0.7 };
}

function tone(
  freq: number,
  start: number,
  dur: number,
  type: OscillatorType = "sine",
  gain = 0.3,
) {
  if (!ctx || !sfxBus || settings.muted || settings.sfx <= 0) return;
  const t = ctx.currentTime + start;
  const osc = ctx.createOscillator();
  const g = ctx.createGain();
  osc.type = type;
  osc.frequency.setValueAtTime(freq, t);
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(gain, t + 0.02);
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  osc.connect(g).connect(sfxBus);
  osc.start(t);
  osc.stop(t + dur + 0.05);
}

function whoosh(start = 0, dur = 0.5, from = 400, to = 4000, gain = 0.12) {
  if (!ctx || !sfxBus || !noise || settings.muted || settings.sfx <= 0) return;
  const t = ctx.currentTime + start;
  const src = ctx.createBufferSource();
  src.buffer = noise;
  const bp = ctx.createBiquadFilter();
  bp.type = "bandpass";
  bp.Q.value = 1.2;
  bp.frequency.setValueAtTime(from, t);
  bp.frequency.exponentialRampToValueAtTime(to, t + dur);
  const g = ctx.createGain();
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(gain, t + dur * 0.6);
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  src.connect(bp).connect(g).connect(sfxBus);
  src.start(t);
  src.stop(t + dur + 0.05);
}

export const sfx = {
  putt: () => {
    tone(340, 0, 0.035, "triangle", 0.1);
    tone(170, 0.02, 0.08, "sine", 0.08);
  },
  clack: () => {
    tone(1900, 0, 0.025, "triangle", 0.09);
    tone(700, 0.01, 0.045, "sine", 0.08);
  },
  pocket: () => {
    tone(180, 0, 0.08, "sine", 0.12);
    tone(95, 0.035, 0.13, "triangle", 0.08);
  },
  splash: () => whoosh(0, 0.35, 2200, 250, 0.1),
  menu: () => {
    tone(659, 0, 0.08, "sine", 0.08);
    tone(988, 0.07, 0.12, "sine", 0.07);
  },
  ready: () => {
    tone(392, 0, 0.12, "sine", 0.1);
    tone(523, 0.15, 0.15, "sine", 0.1);
  },
  go: () => {
    [523, 784, 1047].forEach((f, i) =>
      tone(f, i * 0.06, 0.18, "triangle", 0.12),
    );
  },
  mystery: () => {
    whoosh(0, 0.5, 1800, 180, 0.08);
    tone(146.83, 0.1, 0.5, "sine", 0.13);
    tone(155.56, 0.18, 0.4, "sine", 0.05);
  },
  scribble: () => {
    [0, 0.08, 0.18].forEach((t) => whoosh(t, 0.09, 700, 2400, 0.06));
    tone(880, 0.28, 0.12, "sine", 0.08);
  },
  chips: () => {
    [0, 0.09, 0.2].forEach((t, i) =>
      tone(1400 + i * 220, t, 0.07, "triangle", 0.09),
    );
  },
  herd: () => {
    [392, 494, 587, 784].forEach((f, i) =>
      tone(f, i * 0.075, 0.2, "sine", 0.1),
    );
  },
  truth: () => {
    tone(349, 0, 0.15, "triangle", 0.1);
    tone(440, 0.13, 0.15, "triangle", 0.1);
    tone(698, 0.26, 0.4, "sine", 0.12);
  },
  tick: () => tone(880, 0, 0.08, "square", 0.06),
  urgent: () => tone(1320, 0, 0.12, "square", 0.1),
  lock: () => {
    tone(523, 0, 0.1, "triangle");
    tone(784, 0.07, 0.16, "triangle");
  },
  pop: () => tone(660 + Math.random() * 220, 0, 0.09, "triangle", 0.12),
  pad: (index: number) => {
    const freqs = [329.63, 440, 554.37, 659.25];
    tone(freqs[index % freqs.length] ?? 440, 0, 0.22, "triangle", 0.14);
  },
  card: () => {
    whoosh(0, 0.45, 300, 3000, 0.1);
    tone(392, 0.32, 0.25, "triangle", 0.12);
    tone(587, 0.4, 0.3, "triangle", 0.12);
  },
  reveal: () => {
    whoosh(0, 0.35, 800, 5000, 0.08);
    tone(392, 0.1, 0.18, "sawtooth", 0.08);
    tone(523, 0.2, 0.18, "sawtooth", 0.08);
    tone(659, 0.3, 0.35, "sawtooth", 0.1);
  },
  sting: () => {
    [523, 659, 784, 1047].forEach((f, i) =>
      tone(f, i * 0.09, 0.4, "triangle", 0.2),
    );
    tone(1568, 0.4, 0.6, "sine", 0.08);
  },
  thud: () => {
    tone(110, 0, 0.35, "sine", 0.3);
    tone(82, 0.05, 0.4, "triangle", 0.15);
  },
  join: () => {
    tone(660, 0, 0.1, "sine", 0.15);
    tone(990, 0.08, 0.14, "sine", 0.12);
  },
  fanfare: () => {
    const notes = [523, 659, 784, 1047, 784, 1047];
    notes.forEach((f, i) =>
      tone(f, i * 0.12, i === notes.length - 1 ? 0.8 : 0.18, "triangle", 0.18),
    );
  },
};
