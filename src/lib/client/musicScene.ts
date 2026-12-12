export type MusicScene =
  | "menu"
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

const SCENES = new Set<string>([
  "menu",
  "sway",
  "thinkalike",
  "twotruths",
  "bluff",
  "trivia",
  "closecall",
  "mafia",
  "doodle",
  "wordrush",
  "tiletangle",
  "categorysprint",
  "memorydash",
  "codebreak",
  "quicksort",
  "patternpanic",
  "oneletter",
  "taptarget",
  "riskit",
  "minigolf",
  "pool",
]);

export function musicScene(gameId?: string | null): MusicScene {
  return gameId && SCENES.has(gameId) ? (gameId as MusicScene) : "menu";
}
