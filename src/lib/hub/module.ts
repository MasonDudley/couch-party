// The contract every game implements. The hub owns players, host, presence, and
// storage; a game owns its rules and decides what each viewer may see.

import type { Mood } from "@/lib/client/music";
import type { Actor, GameId, HouseSaveCard, HubPlayer } from "./types";

export interface GameCtx {
  now: number;
  /**
   * When the player's request reached the server. Under contention a write can
   * retry for a second or two; speed bonuses use this so waiting isn't penalized.
   */
  receivedAt?: number;
  players: HubPlayer[];
  hostId: string | null;
  /** Phones-only room: each phone also renders the room screen from its own view. */
  noTv: boolean;
  connected(id: string): boolean;
  isHost(actor: Actor): boolean;
  rand(): number;
  /** Only populated for games that declare `usesHouseDeck` (on start). */
  houseCards: HouseSaveCard[];
  saveHouse(cards: HouseSaveCard[]): void;
}

export type Cue = "card" | "reveal" | "sting" | "thud" | "fanfare" | "pop" | "ready" | "go" | "mystery" | "scribble" | "chips" | "herd" | "truth";

/** Presentation hints every game view carries; the hub uses them for music, sound, and the player strip. */
export interface GameMeta {
  /** Changes whenever the screen meaningfully changes (drives transitions and cues). */
  stageKey: string;
  /**
   * Optional coarser key for the screen's entrance transition, when stageKey
   * changes too often to re-animate the whole screen (e.g. every pool shot).
   */
  sceneKey?: string;
  mood: Mood;
  /** Sound to play when stageKey changes. */
  cue: Cue | null;
  /** Current timer, if any. */
  endsAt: number | null;
  pausedMs: number | null;
  timerTotal: number | null;
  /** Players who have finished the current step (shown with ✓ on the TV). */
  doneIds: string[] | null;
  /** Running scores for the player strip. */
  scores: Record<string, number> | null;
  /** Optional presentation values when game ranking points differ from visible scores. */
  displayScores?: Record<string, number>;
  scoreUnit?: string;
  /** Turns on the late-game music intensity. */
  intense?: boolean;
  /** Short progress label for the TV header, like "Card 2 of 5". */
  badge?: string;
  /** Tints the TV background. */
  accent?: string;
  /** Hide the TV's player strip (for screens with their own scoreboard). */
  hideStrip?: boolean;
  /**
   * Set while the game is paused on the host's next tap; the TV shows
   * "Waiting for <host> to <hostCue>" so the room knows why nothing moves.
   */
  hostCue?: string;
}

export interface GameView {
  meta: GameMeta;
}

export interface GameModule<State = unknown, Settings = unknown> {
  id: GameId;
  minPlayers: number;
  usesHouseDeck?: boolean;
  defaultSettings: Settings;
  /** Merge an untrusted patch into current settings. */
  patchSettings(current: Settings, patch: unknown): Settings;
  start(settings: Settings, ctx: GameCtx): State;
  /** `action` is untrusted JSON; validate it here. Throw GameError to reject. */
  apply(state: State, actor: Actor, action: unknown, ctx: GameCtx): void;
  /** Timers and "everyone's done" checks. Called on every read and write. */
  maintain(state: State, ctx: GameCtx): void;
  /** Host ended early: jump to the recap. */
  end(state: State, ctx: GameCtx): void;
  finished(state: State): boolean;
  winners(state: State): string[];
  onPlayerRemoved?(state: State, id: string, ctx: GameCtx): void;
  view(state: State, viewerId: string | null, ctx: GameCtx): GameView;
}
