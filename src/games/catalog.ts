// Display info for every game in the hub. Shared by the TV, phones, and server.

import type { GameId } from "@/lib/hub/types";

export interface GameInfo {
  id: GameId;
  name: string;
  emoji: string;
  tagline: string;
  howTo: string[];
  minPlayers: number;
  maxPlayers: number;
  minutes: string;
  accent: string;
  /** Verbal/social games that play best in person or over a voice call. */
  voiceRecommended?: boolean;
  /** Hidden from the picker until it's built. */
  ready: boolean;
}

export const APP_NAME = "Couch Party";

export const GAMES: GameInfo[] = [
  {
    id: "sway",
    name: "Sway",
    emoji: "🗣️",
    tagline: "Pick a side, make your case, change minds.",
    howTo: [
      "Vote in secret",
      "See the split",
      "Debate out loud",
      "Vote again: points for changing minds",
    ],
    minPlayers: 2,
    maxPlayers: 12,
    minutes: "15–30",
    accent: "#ff5fa2",
    voiceRecommended: true,
    ready: true,
  },
  {
    id: "thinkalike",
    name: "Think Alike",
    emoji: "🐑",
    tagline: "Answer like the herd. Odd ones out get nothing.",
    howTo: [
      "Everyone answers the same question",
      "Match the most popular answer to score",
      "Don't be the odd sheep out",
    ],
    minPlayers: 3,
    maxPlayers: 12,
    minutes: "10–20",
    accent: "#3ee0a1",
    ready: true,
  },
  {
    id: "twotruths",
    name: "Two Truths & a Lie",
    emoji: "🤥",
    tagline: "Tell three things about yourself. Spot everyone's lie.",
    howTo: [
      "Write two truths and one lie",
      "The room guesses your lie",
      "Points for catching lies, and for fooling people",
    ],
    minPlayers: 3,
    maxPlayers: 12,
    minutes: "15–25",
    accent: "#ffb020",
    voiceRecommended: true,
    ready: true,
  },
  {
    id: "bluff",
    name: "Bluffinitions",
    emoji: "📖",
    tagline: "Fake the dictionary. Find the real definition.",
    howTo: [
      "See a strange real word",
      "Write a fake definition",
      "Vote for the real one",
      "Points for the truth, and for every fool",
    ],
    minPlayers: 3,
    maxPlayers: 12,
    minutes: "15–25",
    accent: "#b57bff",
    ready: true,
  },
  {
    id: "trivia",
    name: "Trivia Night",
    emoji: "🧠",
    tagline: "Disney, Marvel, Star Wars, Middle-earth, and more.",
    howTo: [
      "Pick your packs",
      "Answer fast on your phone",
      "Faster correct answers score more",
    ],
    minPlayers: 1,
    maxPlayers: 12,
    minutes: "10–20",
    accent: "#4fd1ff",
    ready: true,
  },
  {
    id: "closecall",
    name: "Close Call",
    emoji: "🎯",
    tagline: "Guess the number. Bet on whoever's closest.",
    howTo: [
      "Everyone guesses a number",
      "Bet on the guess you trust most",
      "Closest without going over pays out",
    ],
    minPlayers: 3,
    maxPlayers: 12,
    minutes: "15–25",
    accent: "#f5e663",
    ready: true,
  },
  {
    id: "mafia",
    name: "Mafia",
    emoji: "🕵️",
    tagline: "Secret roles. Night kills. Find the Mafia before it's too late.",
    howTo: [
      "Your role is secret on your phone",
      "At night the Mafia strikes",
      "By day, debate and vote someone out",
    ],
    minPlayers: 5,
    maxPlayers: 12,
    minutes: "20–40",
    accent: "#ff6b6b",
    voiceRecommended: true,
    ready: true,
  },
  {
    id: "doodle",
    name: "Doodle Telephone",
    emoji: "✏️",
    tagline: "Draw it, guess it, draw the guess. Watch it fall apart.",
    howTo: [
      "Draw your secret word",
      "Guess the next drawing",
      "Draw that guess",
      "Replay every chain on the TV",
    ],
    minPlayers: 3,
    maxPlayers: 12,
    minutes: "15–25",
    accent: "#ff7a45",
    ready: true,
  },
];

// Simultaneous games: every player gets the same challenge.
GAMES.push(
  {
    id: "wordrush",
    name: "Word Rush",
    emoji: "🔤",
    tagline: "Same letters. Find more words than your friends.",
    howTo: [
      "Trace neighboring letters to make words",
      "Longer words score more",
      "Three timed rounds, one shared board",
    ],
    minPlayers: 1,
    maxPlayers: 12,
    minutes: "5–12",
    accent: "#3ee0a1",
    ready: true,
  },
  {
    id: "tiletangle",
    name: "Tile Tangle",
    emoji: "🧩",
    tagline: "Turn the same letters into your own crossword.",
    howTo: [
      "Drag tiles or tap a tile and a cell",
      "Make one connected crossword",
      "Valid longer words score more",
    ],
    minPlayers: 1,
    maxPlayers: 12,
    minutes: "5–12",
    accent: "#f5e663",
    ready: true,
  },
  {
    id: "categorysprint",
    name: "Category Sprint",
    emoji: "💬",
    tagline: "One letter. One category. A room full of answers.",
    howTo: [
      "Write answers beginning with the shared letter",
      "The host reviews disputed answers",
      "Unique accepted answers score double",
    ],
    minPlayers: 1,
    maxPlayers: 12,
    minutes: "5–12",
    accent: "#ffb020",
    ready: true,
  },
  {
    id: "memorydash",
    name: "Memory Dash",
    emoji: "🪄",
    tagline: "Study the symbols. Put them back where they belong.",
    howTo: [
      "Study the same board for 12 seconds",
      "Rebuild it from memory on your phone",
      "Correct positions score; perfect boards earn a bonus",
    ],
    minPlayers: 1,
    maxPlayers: 12,
    minutes: "5–12",
    accent: "#4fd1ff",
    ready: true,
  },
  {
    id: "codebreak",
    name: "Codebreak",
    emoji: "🔐",
    tagline: "Crack the same secret code before your friends.",
    howTo: [
      "Use digits 1–6; repeats are allowed",
      "Feedback shows exact and misplaced digits",
      "Solve in fewer guesses to score more",
    ],
    minPlayers: 1,
    maxPlayers: 12,
    minutes: "5–12",
    accent: "#ff7a45",
    ready: true,
  },
  {
    id: "quicksort",
    name: "Quick Sort",
    emoji: "↕️",
    tagline: "Get the facts straight. Put everything in order.",
    howTo: [
      "Drag items or use the up/down buttons",
      "Lock in your order",
      "Correct pairs score, perfect orders earn a bonus",
    ],
    minPlayers: 1,
    maxPlayers: 12,
    minutes: "5–12",
    accent: "#b57bff",
    ready: true,
  },
  {
    id: "patternpanic",
    name: "Pattern Panic",
    emoji: "💡",
    tagline: "Remember the lights. Keep the sequence alive.",
    howTo: [
      "Watch a sequence of numbered lights",
      "Repeat it, then try a longer sequence",
      "Two lives; your longest sequence scores",
    ],
    minPlayers: 1,
    maxPlayers: 12,
    minutes: "5–12",
    accent: "#ff5fa2",
    ready: true,
  },
  {
    id: "oneletter",
    name: "One Letter Away",
    emoji: "🔗",
    tagline: "Change one letter. Find your way to the finish.",
    howTo: [
      "Turn the starting word into the goal word",
      "Each step changes exactly one letter",
      "Shorter finished chains score more",
    ],
    minPlayers: 1,
    maxPlayers: 12,
    minutes: "5–12",
    accent: "#94d82d",
    ready: true,
  },
  {
    id: "taptarget",
    name: "Tap Target",
    emoji: "🎯",
    tagline: "Eyes sharp. Tap the matching color and shape.",
    howTo: [
      "Find the target on your phone",
      "One tap per target; accuracy comes first",
      "Choose a comfortable target speed",
    ],
    minPlayers: 1,
    maxPlayers: 12,
    minutes: "5–12",
    accent: "#ffa94d",
    ready: true,
  },
  {
    id: "riskit",
    name: "Risk It",
    emoji: "🎲",
    tagline: "Answer correctly. Bank it—or risk it for double.",
    howTo: [
      "Everyone gets the same six-question ladder",
      "Each correct answer doubles your pot",
      "Bank before a wrong answer or the timer takes it",
    ],
    minPlayers: 1,
    maxPlayers: 12,
    minutes: "5–12",
    accent: "#f06595",
    ready: true,
  },
);

GAMES.push(
  {
    id: "minigolf",
    name: "Mini Golf",
    emoji: "⛳",
    tagline: "Same course. Your own ball. Fewest strokes wins.",
    howTo: [
      "Drag to aim, choose power, then putt",
      "Everyone plays each hole together",
      "Water adds a stroke; twelve is the hole limit",
      "Fewest total strokes wins",
    ],
    minPlayers: 1,
    maxPlayers: 12,
    minutes: "10–25",
    accent: "#62e5ad",
    ready: true,
  },
  {
    id: "pool",
    name: "Pool",
    emoji: "🎱",
    tagline: "Your phone is the cue. The TV is the table.",
    howTo: [
      "One player practices; two play head-to-head; larger rooms form two rotating teams",
      "Drag to aim, set power, then shoot",
      "Clear your solids or stripes, then pocket the eight",
      "Fouls give the next shooter ball in hand",
    ],
    minPlayers: 1,
    maxPlayers: 12,
    minutes: "10–30",
    accent: "#f6c46b",
    ready: true,
  },
);

export const GAME_INFO = Object.fromEntries(
  GAMES.map((g) => [g.id, g]),
) as Record<GameId, GameInfo>;
