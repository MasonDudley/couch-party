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
  /** Hashed per-browser identifiers used so host removals stick. */
  clientHashes?: string[];
  joinedAt: number;
  trophies: number;
}

export interface HubState {
  hubVersion: 2;
  code: string;
  createdAt: number;
  displayTokenHash: string;
  /** Room-scoped read-only spectator token, exposed to seated players for second-screen sharing. */
  spectatorToken?: string;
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
  /** Token hashes of players removed by the host, so polling shows a removed state. */
  removedTokenHashes?: string[];
  /** Browser/client hashes of players removed by the host, so they cannot rejoin this room. */
  removedClientHashes?: string[];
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

/** Read-only viewers include spectators; spectators can never be an action Actor. */
export type Viewer = Actor | { kind: "spectator" };

export type HubAction =
  | { type: "selectGame"; game: GameId }
  | { type: "gameSettings"; patch: unknown }
  | { type: "startGame" }
  | { type: "backToLobby" }
  | { type: "endGame"; award?: boolean }
  | { type: "game"; action: unknown; gameNumber?: number }
  | { type: "passHost"; playerId: string }
  | { type: "removePlayer"; playerId: string; block?: boolean }
  | { type: "leave" }
  | { type: "sound"; patch: Partial<SoundLevels> }
  | { type: "lateJoin"; allow: boolean }
  | { type: "rename"; name: string; avatar?: string; color?: string };
