"use client";

// Original, procedurally played background music. A tiny step sequencer drives
// synthesized drums, bass, pads, and plucks; each game phase maps to a mood.
// Everything is generated live, so there are no files and no licensing.

import { audioGraph } from "./sound";
import { musicSelection, type MusicScene } from "./soundtracks";

export type Mood = "off" | "lobby" | "vote" | "debate" | "reveal" | "recap";

const midi = (n: number) => 440 * Math.pow(2, (n - 69) / 12);

interface Chord {
  root: number;
  notes: number[];
}

interface Song {
  bpm: number;
  chords: Chord[]; // one per bar
  /** Called for each 16th-note step. */
  step: (s: StepCtx) => void;
}

interface StepCtx {
  t: number;
  step: number; // 0-15 within the bar
  bar: number;
  chord: Chord;
  stepDur: number;
  urgent: boolean;
}

// Chord shapes (MIDI). Roots sit in the bass register.
const C = { root: 36, notes: [60, 64, 67, 71] }; // Cmaj7
const Am = { root: 33, notes: [57, 60, 64, 67] }; // Am7
const Dm = { root: 38, notes: [62, 65, 69, 72] }; // Dm7
const G = { root: 31, notes: [59, 62, 65, 67] }; // G7
const F = { root: 41 - 12, notes: [57, 60, 65, 69] }; // Fmaj7 (voiced around A3)
const Gs = { root: 31, notes: [55, 59, 62, 67] }; // G
const E = { root: 28, notes: [56, 59, 62, 64] }; // E7sus-ish, for tension

let mood: Mood = "off";
let scene: MusicScene = "menu";
let sceneSeed = "";
let transition = 0;
let song: Song | null = null;
let urgent = false;
let paused = false;
let timer: ReturnType<typeof setInterval> | null = null;
let nextTime = 0;
let stepIndex = 0;
let moodGain: GainNode | null = null;
let tone: BiquadFilterNode | null = null;

// ---------------------------------------------------------------------------
// Instruments

function out() {
  const g = audioGraph();
  if (!g) return null;
  if (!moodGain || moodGain.context !== g.ctx) {
    moodGain = g.ctx.createGain();
    moodGain.gain.value = 0;
    tone = g.ctx.createBiquadFilter();
    tone.type = "lowpass";
    tone.frequency.value = 9000;
    moodGain.connect(tone).connect(g.musicBus);
  }
  return { ...g, dest: moodGain };
}

function env(
  g: GainNode,
  t: number,
  peak: number,
  attack: number,
  release: number,
) {
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(peak, t + attack);
  g.gain.exponentialRampToValueAtTime(0.0001, t + attack + release);
}

function kick(t: number, vel = 0.9) {
  const o = out();
  if (!o) return;
  const osc = o.ctx.createOscillator();
  const g = o.ctx.createGain();
  osc.frequency.setValueAtTime(140, t);
  osc.frequency.exponentialRampToValueAtTime(42, t + 0.12);
  env(g, t, vel, 0.004, 0.28);
  osc.connect(g).connect(o.dest);
  osc.start(t);
  osc.stop(t + 0.35);
}

function noiseHit(
  t: number,
  opts: {
    type: BiquadFilterType;
    freq: number;
    q?: number;
    gain: number;
    dur: number;
  },
) {
  const o = out();
  if (!o) return;
  const src = o.ctx.createBufferSource();
  src.buffer = o.noise;
  const f = o.ctx.createBiquadFilter();
  f.type = opts.type;
  f.frequency.value = opts.freq;
  f.Q.value = opts.q ?? 0.7;
  const g = o.ctx.createGain();
  env(g, t, opts.gain, 0.002, opts.dur);
  src.connect(f).connect(g).connect(o.dest);
  src.start(t, Math.random() * 0.5);
  src.stop(t + opts.dur + 0.05);
}

const hat = (t: number, gain = 0.08, open = false) =>
  noiseHit(t, { type: "highpass", freq: 7500, gain, dur: open ? 0.18 : 0.035 });
const snare = (t: number, gain = 0.22) =>
  noiseHit(t, { type: "bandpass", freq: 1900, q: 0.8, gain, dur: 0.14 });
function clap(t: number, gain = 0.2) {
  for (let i = 0; i < 3; i++)
    noiseHit(t + i * 0.011, {
      type: "bandpass",
      freq: 1400,
      q: 1.4,
      gain: gain * (i === 2 ? 1 : 0.6),
      dur: i === 2 ? 0.16 : 0.02,
    });
}
const shaker = (t: number, gain = 0.035) =>
  noiseHit(t, { type: "bandpass", freq: 6000, q: 1.5, gain, dur: 0.05 });

function synth(
  t: number,
  note: number,
  dur: number,
  opts: {
    type: OscillatorType;
    gain: number;
    cutoff: number;
    attack?: number;
    detune?: number;
    voices?: number;
  },
) {
  const o = out();
  if (!o) return;
  const f = o.ctx.createBiquadFilter();
  f.type = "lowpass";
  f.frequency.setValueAtTime(opts.cutoff, t);
  const g = o.ctx.createGain();
  env(g, t, opts.gain, opts.attack ?? 0.005, dur);
  f.connect(g).connect(o.dest);
  const voices = opts.voices ?? 1;
  for (let v = 0; v < voices; v++) {
    const osc = o.ctx.createOscillator();
    osc.type = opts.type;
    osc.frequency.value = midi(note);
    osc.detune.value =
      voices > 1 ? (v - (voices - 1) / 2) * (opts.detune ?? 8) : 0;
    osc.connect(f);
    osc.start(t);
    osc.stop(t + (opts.attack ?? 0.005) + dur + 0.05);
  }
}

const bass = (
  t: number,
  note: number,
  dur: number,
  gain = 0.32,
  cutoff = 700,
) => synth(t, note, dur, { type: "sawtooth", gain, cutoff });
const pad = (t: number, notes: number[], dur: number, gain = 0.045) =>
  notes.forEach((n) =>
    synth(t, n, dur, {
      type: "triangle",
      gain,
      cutoff: 1800,
      attack: 0.25,
      voices: 2,
      detune: 10,
    }),
  );
const pluck = (t: number, note: number, gain = 0.07, cutoff = 2600) =>
  synth(t, note, 0.22, { type: "square", gain, cutoff });
function bell(t: number, note: number, gain = 0.05) {
  synth(t, note, 0.6, { type: "sine", gain, cutoff: 8000 });
  synth(t, note + 12, 0.3, { type: "sine", gain: gain * 0.4, cutoff: 8000 });
}

// ---------------------------------------------------------------------------
// Songs

const pick = <T>(arr: T[], i: number) =>
  arr[((i % arr.length) + arr.length) % arr.length];

const SONGS: Record<Exclude<Mood, "off">, Song> = {
  // Laid-back, friendly groove while people join.
  lobby: {
    bpm: 98,
    chords: [C, Am, Dm, G],
    step: ({ t, step, bar, chord, stepDur }) => {
      if (step === 0) pad(t, chord.notes, stepDur * 15);
      if (step === 0 || step === 10) kick(t, 0.55);
      if (step === 4 || step === 12) snare(t, 0.1);
      if (step % 4 === 2) hat(t, 0.05);
      if (step % 2 === 1) shaker(t, 0.02);
      if ([0, 3, 6, 8, 11, 14].includes(step))
        bass(t, chord.root + (step === 11 ? 12 : 0), stepDur * 1.6, 0.22, 500);
      if (bar % 2 === 1 && [0, 3, 6, 10, 12].includes(step)) {
        pluck(t, pick(chord.notes, step + bar) + 12, 0.04, 2200);
      }
    },
  },
  // Quiet, ticking suspense while votes come in.
  vote: {
    bpm: 92,
    chords: [Am, Am, F, E],
    step: ({ t, step, chord, stepDur }) => {
      if (step === 0) pad(t, chord.notes, stepDur * 16, 0.035);
      if (step % 2 === 0) bass(t, chord.root + 12, stepDur * 0.9, 0.12, 380);
      if (step % 4 === 0) kick(t, 0.35);
      hat(t, step % 4 === 2 ? 0.04 : 0.015);
      if (step === 4 || step === 12)
        noiseHit(t, {
          type: "bandpass",
          freq: 900,
          q: 6,
          gain: 0.08,
          dur: 0.05,
        });
    },
  },
  // Driving, energetic debate music. Gets busier when time is short.
  debate: {
    bpm: 120,
    chords: [Am, F, C, Gs],
    step: ({ t, step, bar, chord, stepDur, urgent: hot }) => {
      if (step % 4 === 0) kick(t, 0.75);
      if (step === 4 || step === 12) clap(t, 0.16);
      hat(t, step % 2 === 1 ? 0.06 : 0.025, hot && step % 4 === 2);
      if (step % 2 === 0)
        bass(
          t,
          chord.root + (step % 4 === 2 ? 12 : 0),
          stepDur * 1.5,
          0.26,
          hot ? 1100 : 700,
        );
      if (step === 0) pad(t, chord.notes, stepDur * 15, 0.03);
      const arp = [0, 1, 2, 3, 2, 1];
      if (hot || bar % 2 === 0 || step >= 8)
        pluck(
          t,
          chord.notes[arp[step % arp.length]] + 12,
          hot ? 0.06 : 0.04,
          hot ? 3400 : 2400,
        );
      if (hot && step === 14) snare(t, 0.12);
    },
  },
  // Bright and bouncy for reveals and keep votes.
  reveal: {
    bpm: 108,
    chords: [C, Gs, Am, F],
    step: ({ t, step, chord, stepDur }) => {
      if (step === 0 || step === 7 || step === 10) kick(t, 0.6);
      if (step === 4 || step === 12) clap(t, 0.14);
      if (step % 2 === 0) hat(t, 0.04);
      if ([0, 3, 6, 10, 12, 14].includes(step))
        bass(t, chord.root + (step >= 12 ? 12 : 0), stepDur * 1.2, 0.24, 800);
      if (step === 0) pad(t, chord.notes, stepDur * 15, 0.035);
      if (step % 4 === 0) bell(t, pick(chord.notes, step / 4) + 12, 0.035);
    },
  },
  // Celebratory finale.
  recap: {
    bpm: 124,
    chords: [C, Am, F, Gs],
    step: ({ t, step, bar, chord, stepDur }) => {
      if (step % 4 === 0) kick(t, 0.7);
      if (step === 4 || step === 12) clap(t, 0.18);
      hat(t, step % 2 ? 0.055 : 0.02, step % 4 === 2);
      if (step % 2 === 0)
        bass(
          t,
          chord.root + (step % 4 === 2 ? 12 : 0),
          stepDur * 1.4,
          0.26,
          900,
        );
      if (step === 0) pad(t, chord.notes, stepDur * 15, 0.04);
      const melody = [0, 2, 3, 2, 1, 2, 3, 3];
      if (step % 2 === 0)
        pluck(
          t,
          chord.notes[melody[(step / 2 + bar) % melody.length]] + 12,
          0.05,
          3200,
        );
      if (bar % 4 === 3 && step === 14) bell(t, chord.notes[3] + 24, 0.05);
    },
  },
};

// Game-specific arrangements. Eight-bar phrasing and three melodic motifs keep
// longer rounds from sounding like the same one-bar loop.
function arrangement(next: Exclude<Mood, "off">): Song {
  const { profile: p, variant } = musicSelection(scene, sceneSeed);
  const reveal = next === "reveal" || next === "recap";
  const quiet = next === "vote" || next === "lobby";
  const roots =
    variant === 0
      ? [...p.roots]
      : variant === 1
        ? [p.roots[0], p.roots[2], p.roots[1], p.roots[3]]
        : [p.roots[2], p.roots[0], p.roots[3], p.roots[1]];
  const chords = roots.map((root) => ({
    root,
    notes: [
      root + 24,
      root + 24 + (p.minor && !reveal ? 3 : 4),
      root + 31,
      root + 34,
    ],
  }));
  const motif = [
    [0, 2, 1, 3, 2, 0, 1, 2],
    [0, 1, 3, 2, 0, 2, 3, 1],
    [3, 2, 0, 1, 2, 3, 1, 0],
  ][variant];
  return {
    bpm:
      p.bpm +
      variant * 4 +
      (next === "recap" ? 14 : next === "debate" ? 8 : quiet ? -6 : 0),
    chords,
    step: ({ t, step, bar, chord, stepDur, urgent: hot }) => {
      const section = Math.floor(bar / 4) % 4;
      const sparse = p.groove === "sparse";
      const swing = p.groove === "swing" && step % 2 ? stepDur * 0.22 : 0;
      const at = t + swing;
      if (step === 0) pad(t, chord.notes, stepDur * 14, sparse ? 0.025 : 0.03);
      if (
        p.groove === "four"
          ? step % 4 === 0
          : step === 0 || (!sparse && step === (variant === 1 ? 7 : 10))
      )
        kick(t, sparse ? 0.28 : quiet ? 0.42 : 0.58);
      if (!sparse && (step === 4 || step === 12))
        (reveal ? clap : snare)(at, quiet ? 0.08 : 0.13);
      if (step % (sparse ? 8 : 2) === 0)
        hat(at, sparse ? 0.012 : 0.026, hot && step === 14);
      if (p.groove === "swing" && step % 2) shaker(at, 0.016);
      if (
        [0, 6, 10, 14].includes(step) &&
        (!sparse || step === 0 || step === 10)
      )
        bass(
          at,
          chord.root + (step === 14 ? 12 : 0),
          stepDur * (sparse ? 3 : 1.4),
          sparse ? 0.1 : 0.17,
          hot ? 850 : 450,
        );
      // Leave room for voices, especially Mafia night and social discussion.
      const interval = p.density < 0.4 ? 8 : quiet ? 4 : 2;
      if (step % interval === 0 && (section !== 2 || reveal || hot)) {
        const note =
          chord.notes[motif[(step / 2 + bar) % motif.length]] +
          (variant === 2 ? 0 : 12);
        synth(at, note, stepDur * (p.lead === "sine" ? 2.5 : 1.1), {
          type: p.lead,
          gain: sparse ? 0.025 : quiet ? 0.035 : 0.045,
          cutoff: p.brightness * (hot ? 1.35 : 1),
        });
      }
      if ((section === 3 || reveal) && step === 14)
        bell(at, chord.notes[(bar + variant) % 4] + 12, 0.025);
      if (hot && !sparse && step >= 12) shaker(at, 0.027);
    },
  };
}

/** Stable per game/menu visit; polling never restarts a song. */
export function setMusicScene(next: MusicScene, seed: string) {
  if (scene === next && sceneSeed === seed) return;
  scene = next;
  sceneSeed = seed;
  const current = mood;
  mood = "off";
  setMood(current);
}

// ---------------------------------------------------------------------------
// Transport

function schedule() {
  const g = audioGraph();
  if (!g || !song || (g.ctx.state as string) !== "running") return;
  const stepDur = 60 / song.bpm / 4;
  // Skip ahead after a stall (tab hidden, debugger) instead of bursting notes.
  if (nextTime < g.ctx.currentTime - 0.2) nextTime = g.ctx.currentTime + 0.05;
  while (nextTime < g.ctx.currentTime + 0.15) {
    const bar = Math.floor(stepIndex / 16);
    song.step({
      t: nextTime,
      step: stepIndex % 16,
      bar,
      chord: song.chords[bar % song.chords.length],
      stepDur,
      urgent,
    });
    nextTime += stepDur;
    stepIndex++;
  }
}

function level() {
  if (mood === "off") return 0;
  return paused ? 0.25 : 1;
}

function fadeTo(value: number, seconds: number) {
  const o = out();
  if (!o || !moodGain) return;
  const t = o.ctx.currentTime;
  moodGain.gain.cancelScheduledValues(t);
  moodGain.gain.setValueAtTime(Math.max(0.0001, moodGain.gain.value), t);
  moodGain.gain.linearRampToValueAtTime(value, t + seconds);
}

/** Switch the background music to a mood (crossfades; no-op if unchanged). */
export function setMood(next: Mood) {
  if (next === mood) return;
  const version = ++transition;
  const g = audioGraph();
  mood = next;
  if (!g) {
    if (next === "off") {
      song = null;
      if (timer) {
        clearInterval(timer);
        timer = null;
      }
    }
    return;
  }
  fadeTo(0, 0.45);
  setTimeout(() => {
    if (version !== transition || mood !== next) return; // newer scene or phase wins
    song =
      next === "off"
        ? null
        : scene === "sway" && musicSelection(scene, sceneSeed).variant === 0
          ? SONGS[next]
          : arrangement(next);
    stepIndex = 0;
    nextTime = g.ctx.currentTime + 0.05;
    if (song) {
      timer ??= setInterval(schedule, 25);
      fadeTo(level(), 0.8);
    } else if (timer) {
      clearInterval(timer);
      timer = null;
    }
  }, 480);
}

/** Last-seconds intensity: opens the filter and adds layers. */
export function setUrgent(value: boolean) {
  urgent = value;
}

/** Ducks the music while the host has paused the clock. */
export function setPaused(value: boolean) {
  if (value === paused) return;
  paused = value;
  if (song) fadeTo(level(), 0.4);
}

/** Briefly dips the music under a sound effect. */
export function duck(seconds = 0.8) {
  const o = out();
  if (!o || !moodGain || !song) return;
  const t = o.ctx.currentTime;
  moodGain.gain.cancelScheduledValues(t);
  moodGain.gain.setValueAtTime(moodGain.gain.value, t);
  moodGain.gain.linearRampToValueAtTime(level() * 0.35, t + 0.05);
  moodGain.gain.linearRampToValueAtTime(level(), t + seconds);
}

/** Restart playback after audio is unlocked (the mood may have been set before). */
export function resumeMusic() {
  const current = mood;
  if (current === "off" || song) return;
  mood = "off";
  setMood(current);
}

export function moodForPhase(phase: string): Mood {
  switch (phase) {
    case "lobby":
    case "submit":
    case "review":
      return "lobby";
    case "opening_vote":
    case "split":
    case "final_vote":
      return "vote";
    case "discussion":
      return "debate";
    case "result":
    case "keep":
      return "reveal";
    case "recap":
      return "recap";
    default:
      return "off";
  }
}
