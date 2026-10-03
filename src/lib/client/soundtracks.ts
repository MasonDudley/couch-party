// Public musical recipes: three original arrangements for every game and menu.
// Pure data lets playback and validation share the same catalog.
export type MusicScene =
  | "menu"
  | "sway"
  | "thinkalike"
  | "twotruths"
  | "bluff"
  | "trivia"
  | "closecall"
  | "mafia"
  | "doodle";
export interface MusicProfile {
  titles: readonly [string, string, string];
  bpm: number;
  roots: readonly number[];
  minor: boolean;
  lead: OscillatorType;
  groove: "four" | "break" | "swing" | "sparse";
  brightness: number;
  density: number;
}
export const MUSIC_PROFILES: Record<MusicScene, MusicProfile> = {
  menu: {
    titles: ["Take a Seat", "House Lights", "Friends Arriving"],
    bpm: 96,
    roots: [36, 33, 29, 31],
    minor: false,
    lead: "sine",
    groove: "swing",
    brightness: 2600,
    density: 0.65,
  },
  sway: {
    titles: ["Make Your Case", "Friendly Fire", "Change My Mind"],
    bpm: 114,
    roots: [33, 29, 36, 31],
    minor: true,
    lead: "sawtooth",
    groove: "four",
    brightness: 1900,
    density: 0.7,
  },
  thinkalike: {
    titles: ["Follow the Herd", "Woolly Thinking", "Great Minds"],
    bpm: 104,
    roots: [36, 29, 38, 31],
    minor: false,
    lead: "triangle",
    groove: "swing",
    brightness: 3000,
    density: 0.75,
  },
  twotruths: {
    titles: ["Poker Face", "Tell Me More", "Almost Believable"],
    bpm: 90,
    roots: [33, 38, 28, 33],
    minor: true,
    lead: "sine",
    groove: "break",
    brightness: 2200,
    density: 0.5,
  },
  bluff: {
    titles: ["Definitely a Word", "Tall Tales", "Dictionary Detectives"],
    bpm: 102,
    roots: [38, 31, 36, 33],
    minor: false,
    lead: "triangle",
    groove: "swing",
    brightness: 3400,
    density: 0.8,
  },
  trivia: {
    titles: ["Quick Thinking", "Quiz Club", "Lightbulb Moment"],
    bpm: 118,
    roots: [36, 31, 33, 29],
    minor: false,
    lead: "square",
    groove: "break",
    brightness: 2100,
    density: 0.85,
  },
  closecall: {
    titles: ["Two Chips", "Good Odds", "Place Your Trust"],
    bpm: 110,
    roots: [33, 29, 38, 28],
    minor: true,
    lead: "triangle",
    groove: "four",
    brightness: 2300,
    density: 0.7,
  },
  mafia: {
    titles: ["After Midnight", "Nobody Saw", "Quiet Streets"],
    bpm: 74,
    roots: [33, 29, 28, 33],
    minor: true,
    lead: "sine",
    groove: "sparse",
    brightness: 1100,
    density: 0.3,
  },
  doodle: {
    titles: ["Passing Notes", "Happy Accidents", "Wobbly Lines"],
    bpm: 88,
    roots: [36, 33, 38, 31],
    minor: false,
    lead: "sine",
    groove: "swing",
    brightness: 3800,
    density: 0.6,
  },
};
export function musicSelection(scene: MusicScene, seed: string) {
  let hash = 2166136261;
  for (const char of seed)
    hash = Math.imul(hash ^ char.charCodeAt(0), 16777619);
  const variant = (hash >>> 0) % 3;
  return {
    profile: MUSIC_PROFILES[scene],
    variant,
    title: MUSIC_PROFILES[scene].titles[variant],
  };
}
export function musicScene(gameId?: string | null): MusicScene {
  return gameId && gameId in MUSIC_PROFILES ? (gameId as MusicScene) : "menu";
}
