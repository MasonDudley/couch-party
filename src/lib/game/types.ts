// Core game types. The full RoomState lives only on the server; clients receive
// a per-viewer RoomView produced by `view.ts`.

export type Side = "A" | "B";
export type Format = "position" | "versus";
export type Heat = 1 | 2 | 3;
export type CardSource = "builtin" | "custom" | "house";

export interface Card {
  id: string;
  deck: string;
  format: Format;
  /** Position cards: the statement. */
  text?: string;
  /** Versus cards: the two sides. */
  sideA?: string;
  sideB?: string;
  /** Optional scenario, condition, or context line. */
  context?: string;
  heat: Heat;
  notes?: string;
  source: CardSource;
  /** Custom cards only. Never sent to clients unless the author is revealed. */
  authorId?: string;
  /** House cards only. */
  houseCardId?: string;
}

export type Phase =
  | "lobby"
  | "submit"
  | "review"
  | "opening_vote"
  | "split"
  | "discussion"
  | "final_vote"
  | "result"
  | "keep"
  | "recap";

export type Mode = "classic" | "crowd" | "house";
export type TimerPreset = "quick" | "standard" | "long";
export type KeepThreshold = "majority" | "sixty" | "unanimous" | "host";
export type AuthorReveal = "each" | "end" | "never";

export interface Settings {
  mode: Mode;
  decks: string[];
  maxHeat: Heat;
  /** 0 means "play every card in the pool". */
  rounds: number;
  timerPreset: TimerPreset;
  crowd: {
    cardsPerPlayer: 1 | 2 | 3;
    format: Format | "any";
    pool: "mixed" | "custom";
    topic: string;
  };
  useHouseDeck: boolean;
  keepThreshold: KeepThreshold;
  authorReveal: AuthorReveal;
  /** 0 means automatic: 1 in a room of 3 or fewer, otherwise 2. */
  skipThreshold: number;
  allowLateJoin: boolean;
}

export interface Player {
  id: string;
  name: string;
  avatar: string;
  color: string;
  tokenHash: string;
  joinedAt: number;
  spectator: boolean;
  score: number;
  persuasion: number;
  openness: number;
}

export interface Submission {
  id: string;
  authorId: string;
  card: Card;
  status: "pending" | "approved" | "rejected" | "duplicate";
}

export interface RoundResult {
  openingA: number;
  openingB: number;
  finalA: number;
  finalB: number;
  movedToA: number;
  movedToB: number;
  /** playerId -> points earned this round (persuasion + openness). */
  awards: Record<string, { persuasion: number; openness: number }>;
}

export interface KeepState {
  votes: Record<string, boolean>;
  eligible: string[];
  resolved: boolean;
  kept: boolean | null;
  yes: number;
  no: number;
}

export interface Round {
  number: number;
  card: Card;
  openingVotes: Record<string, Side>;
  finalVotes: Record<string, Side>;
  /** Players allowed to vote this round (non-spectators at round start). */
  participants: string[];
  skipRequests: string[];
  reports: string[];
  result: RoundResult | null;
  keep: KeepState | null;
}

export interface HistoryEntry {
  number: number;
  card: Card;
  result: RoundResult | null;
  skipped: boolean;
  keep: { yes: number; no: number; kept: boolean } | null;
}

export interface RoomState {
  code: string;
  createdAt: number;
  displayTokenHash: string;
  houseKeyHash: string | null;
  houseCount: number;
  settings: Settings;
  players: Player[];
  hostId: string | null;
  phase: Phase;
  /** Increments on every phase change. Host actions carry it to stay idempotent. */
  phaseId: number;
  phaseEndsAt: number | null;
  pausedRemainingMs: number | null;
  /** When the host was first seen disconnected; drives succession. */
  hostAwaySince: number | null;
  submissions: Submission[];
  queue: Card[];
  totalRounds: number;
  round: Round | null;
  history: HistoryEntry[];
  /** House cards saved this game (for the recap). */
  keptCards: Card[];
  /** Cards the server must persist to the house deck (drained by the API layer). */
  pendingHouseSaves: Card[];
  gameNumber: number;
  /** TV audio levels, controlled from the host phone. Optional for rooms created before it existed. */
  sound?: SoundLevels;
  /** Set when the host started a fresh room; everyone should follow to this code. */
  movedTo?: string;
}

export interface SoundLevels {
  music: number;
  sfx: number;
  muted: boolean;
}

export type SettingsPatch = Partial<Omit<Settings, "crowd">> & { crowd?: Partial<Settings["crowd"]> };

/** Last-seen timestamps per player id, stored outside the main state row. */
export type Presence = Record<string, number>;

export type Actor = { kind: "player"; id: string } | { kind: "display" };

export type Action =
  | { type: "settings"; patch: SettingsPatch }
  | { type: "start" }
  | { type: "submit"; id: string; card: Pick<Card, "format" | "text" | "sideA" | "sideB" | "context"> & { heat?: Heat } }
  | { type: "unsubmit"; id: string }
  | { type: "beginReview"; phaseId: number }
  | {
      type: "review";
      id: string;
      status: Submission["status"];
      edits?: Partial<Pick<Card, "format" | "text" | "sideA" | "sideB" | "context" | "heat">>;
    }
  | { type: "finishReview"; phaseId: number }
  | { type: "vote"; phaseId: number; side: Side }
  | { type: "advance"; phaseId: number }
  | { type: "pause" }
  | { type: "resume" }
  | { type: "addTime"; seconds: number }
  | { type: "skip"; phaseId: number }
  | { type: "requestSkip" }
  | { type: "report" }
  | { type: "keepVote"; keep: boolean }
  | { type: "hostKeep"; keep: boolean }
  | { type: "passHost"; playerId: string }
  | { type: "removePlayer"; playerId: string }
  | { type: "endGame" }
  | { type: "playAgain" }
  | { type: "rename"; name: string; avatar?: string; color?: string }
  | { type: "sound"; patch: Partial<SoundLevels> };
