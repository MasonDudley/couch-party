import type { Mood } from "@/lib/client/music";
import type { Actor, GameId, HouseSaveCard, HubPlayer } from "./types";

export interface GameCtx {
  now: number;
  receivedAt?: number;
  players: HubPlayer[];
  hostId: string | null;
  noTv: boolean;
  connected(id: string): boolean;
  isHost(actor: Actor): boolean;
  rand(): number;
  houseCards: HouseSaveCard[];
  saveHouse(cards: HouseSaveCard[]): void;
}

export type Cue = "card" | "reveal" | "sting" | "thud" | "fanfare" | "pop" | "ready" | "go" | "mystery" | "scribble" | "chips" | "herd" | "truth";

export interface GameMeta {
  stageKey: string;
  sceneKey?: string;
  mood: Mood;
  cue: Cue | null;
  endsAt: number | null;
  pausedMs: number | null;
  timerTotal: number | null;
  doneIds: string[] | null;
  scores: Record<string, number> | null;
  displayScores?: Record<string, number>;
  scoreUnit?: string;
  intense?: boolean;
  badge?: string;
  accent?: string;
  hideStrip?: boolean;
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
  patchSettings(current: Settings, patch: unknown): Settings;
  start(settings: Settings, ctx: GameCtx): State;
  apply(state: State, actor: Actor, action: unknown, ctx: GameCtx): void;
  maintain(state: State, ctx: GameCtx): void;
  end(state: State, ctx: GameCtx): void;
  finished(state: State): boolean;
  winners(state: State): string[];
  onPlayerRemoved?(state: State, id: string, ctx: GameCtx): void;
  view(state: State, viewerId: string | null, ctx: GameCtx): GameView;
}
