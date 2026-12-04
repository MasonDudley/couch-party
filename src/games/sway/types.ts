import type { Timer } from "@/lib/hub/kit";

export type Side = "A" | "B";
export type Format = "position" | "versus";
export type Heat = 1 | 2 | 3;
export type CardSource = "builtin" | "custom" | "house";

export interface Card {
  id: string;
  deck: string;
  format: Format;
  text?: string;
  sideA?: string;
  sideB?: string;
  context?: string;
  heat: Heat;
  notes?: string;
  source: CardSource;
  authorId?: string;
  houseCardId?: string;
}

export type Phase = "submit" | "review" | "opening_vote" | "split" | "discussion" | "final_vote" | "result" | "keep" | "recap";

export type Mode = "classic" | "crowd" | "house";
export type TimerPreset = "quick" | "standard" | "long";
export type KeepThreshold = "majority" | "sixty" | "unanimous" | "host";
export type AuthorReveal = "each" | "end" | "never";

export interface Settings {
  mode: Mode;
  decks: string[];
  maxHeat: Heat;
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
  skipThreshold: number;
}

export type SettingsPatch = Partial<Omit<Settings, "crowd">> & { crowd?: Partial<Settings["crowd"]> };

export interface Stats {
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

export interface SwayState {
  settings: Settings;
  phase: Phase;
  phaseId: number;
  timer: Timer;
  stats: Record<string, Stats>;
  submissions: Submission[];
  queue: Card[];
  totalRounds: number;
  round: Round | null;
  history: HistoryEntry[];
  keptCards: Card[];
}

export type SwayAction =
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
  | { type: "hostKeep"; keep: boolean; phaseId?: number };
