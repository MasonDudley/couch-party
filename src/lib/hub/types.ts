export type GameId =
  | "sway"
  | "thinkalike"
  | "twotruths"
  | "bluff"
  | "trivia"
  | "closecall"
  | "mafia"
  | "doodle"
  | "wordrush"
  | "tiletangle"
  | "categorysprint"
  | "memorydash"
  | "codebreak"
  | "quicksort"
  | "patternpanic"
  | "oneletter"
  | "taptarget"
  | "riskit"
  | "minigolf"
  | "pool";

export interface SoundLevels {
  music: number;
  sfx: number;
  muted: boolean;
}

export interface HubPlayer {
  id: string;
  name: string;
  avatar: string;
  color: string;
  tokenHash: string;
  joinedAt: number;
  trophies: number;
}

export interface HubState {
  hubVersion: 2;
  code: string;
  createdAt: number;
  displayTokenHash: string;
  houseKeyHash: string | null;
  houseCount: number;
  players: HubPlayer[];
  hostId: string | null;
  hostAwaySince: number | null;
  awayHostId?: string | null;
  sound: SoundLevels;
  noTv?: boolean;
  movedTo?: string;
  allowLateJoin: boolean;
  selectedGame: GameId;
  gameSettings: Partial<Record<GameId, unknown>>;
  game: null | {
    id: GameId;
    state: unknown;
    awarded: boolean;
  };
  gameNumber: number;
  pendingHouseSaves: HouseSaveCard[];
}

export interface HouseSaveCard {
  id: string;
  deck: string;
  format: "position" | "versus";
  text?: string;
  sideA?: string;
  sideB?: string;
  context?: string;
  heat: 1 | 2 | 3;
}

export type Presence = Record<string, number>;

export type Actor = { kind: "player"; id: string } | { kind: "display" };

export type HubAction =
  | { type: "selectGame"; game: GameId }
  | { type: "gameSettings"; patch: unknown }
  | { type: "startGame" }
  | { type: "backToLobby" }
  | { type: "endGame"; award?: boolean }
  | { type: "game"; action: unknown; gameNumber?: number }
  | { type: "passHost"; playerId: string }
  | { type: "removePlayer"; playerId: string }
  | { type: "sound"; patch: Partial<SoundLevels> }
  | { type: "lateJoin"; allow: boolean }
  | { type: "rename"; name: string; avatar?: string; color?: string };
