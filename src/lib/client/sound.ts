"use client";

// Tiny synthesized sound cues: nothing to download, nothing required to play.

let ctx: AudioContext | null = null;
let volume = 0.6;
let muted = false;

if (typeof window !== "undefined") {
  try {
    const saved = JSON.parse(localStorage.getItem("dp.sound") ?? "null");
    if (saved) ({ volume, muted } = saved);
  } catch {}
}

export function soundSettings() {
  return { volume, muted };
}

export function setSound(next: { volume?: number; muted?: boolean }) {
  volume = next.volume ?? volume;
  muted = next.muted ?? muted;
  localStorage.setItem("dp.sound", JSON.stringify({ volume, muted }));
}

export function unlockAudio() {
  if (typeof window === "undefined") return;
  ctx ??= new AudioContext();
  if (ctx.state === "suspended") void ctx.resume();
}

export function audioReady() {
  return ctx?.state === "running";
}

function tone(freq: number, start: number, dur: number, type: OscillatorType = "sine", gain = 0.3) {
  if (!ctx || muted || volume === 0) return;
  const t = ctx.currentTime + start;
  const osc = ctx.createOscillator();
  const g = ctx.createGain();
  osc.type = type;
  osc.frequency.setValueAtTime(freq, t);
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(gain * volume, t + 0.02);
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  osc.connect(g).connect(ctx.destination);
  osc.start(t);
  osc.stop(t + dur + 0.05);
}

export const sfx = {
  tick: () => tone(880, 0, 0.08, "square", 0.08),
  urgent: () => tone(1320, 0, 0.12, "square", 0.12),
  lock: () => {
    tone(523, 0, 0.1, "triangle");
    tone(784, 0.07, 0.16, "triangle");
  },
  reveal: () => {
    tone(392, 0, 0.18, "sawtooth", 0.12);
    tone(523, 0.12, 0.18, "sawtooth", 0.12);
    tone(659, 0.24, 0.35, "sawtooth", 0.14);
  },
  sting: () => {
    [523, 659, 784, 1047].forEach((f, i) => tone(f, i * 0.09, 0.4, "triangle", 0.22));
  },
  join: () => tone(660, 0, 0.12, "sine", 0.2),
};
