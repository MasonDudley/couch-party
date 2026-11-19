// Client-safe Sway constants shared by both the server engine and TV/UI screens.
// Keeping these out of engine.ts prevents client bundles from pulling in BUILTIN_CARDS.
import type { Settings } from "./types";

export const SPLIT_MS = 7_000;
export const KEEP_MS = 20_000;

export const TIMER_PRESETS = {
  quick: { opening: 10, discussion: 60, final: 10 },
  standard: { opening: 15, discussion: 90, final: 15 },
  long: { opening: 20, discussion: 150, final: 20 },
} as const;

export const LIMITS = { statement: 140, side: 60, context: 160, topic: 60 };

export const DEFAULT_SETTINGS: Settings = {
  mode: "classic",
  decks: ["hottakes"],
  maxHeat: 2,
  rounds: 5,
  timerPreset: "standard",
  crowd: { cardsPerPlayer: 2, format: "any", pool: "mixed", topic: "" },
  useHouseDeck: false,
  keepThreshold: "sixty",
  authorReveal: "end",
  skipThreshold: 0,
};
