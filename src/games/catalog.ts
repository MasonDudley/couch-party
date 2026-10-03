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
    howTo: ["Vote in secret", "See the split", "Debate out loud", "Vote again: points for changing minds"],
    minPlayers: 2,
    maxPlayers: 12,
    minutes: "15–30",
    accent: "#ff5fa2",
    ready: true,
  },
  {
    id: "thinkalike",
    name: "Think Alike",
    emoji: "🐑",
    tagline: "Answer like the herd. Odd ones out get nothing.",
    howTo: ["Everyone answers the same question", "Match the most popular answer to score", "Don't be the odd sheep out"],
    minPlayers: 3,
    maxPlayers: 12,
    minutes: "10–20",
    accent: "#3ee0a1",
    ready: false,
  },
  {
    id: "twotruths",
    name: "Two Truths & a Lie",
    emoji: "🤥",
    tagline: "Tell three things about yourself. Spot everyone's lie.",
    howTo: ["Write two truths and one lie", "The room guesses your lie", "Points for catching lies, and for fooling people"],
    minPlayers: 3,
    maxPlayers: 12,
    minutes: "15–25",
    accent: "#ffb020",
    ready: false,
  },
  {
    id: "bluff",
    name: "Bluffinitions",
    emoji: "📖",
    tagline: "Fake the dictionary. Find the real definition.",
    howTo: ["See a strange real word", "Write a fake definition", "Vote for the real one", "Points for the truth, and for every fool"],
    minPlayers: 3,
    maxPlayers: 12,
    minutes: "15–25",
    accent: "#b57bff",
    ready: false,
  },
  {
    id: "trivia",
    name: "Trivia Night",
    emoji: "🧠",
    tagline: "Disney, Marvel, Star Wars, Middle-earth, and more.",
    howTo: ["Pick your packs", "Answer fast on your phone", "Faster correct answers score more"],
    minPlayers: 1,
    maxPlayers: 12,
    minutes: "10–20",
    accent: "#4fd1ff",
    ready: false,
  },
  {
    id: "closecall",
    name: "Close Call",
    emoji: "🎯",
    tagline: "Guess the number. Bet on whoever's closest.",
    howTo: ["Everyone guesses a number", "Bet on the guess you trust most", "Closest without going over pays out"],
    minPlayers: 3,
    maxPlayers: 12,
    minutes: "15–25",
    accent: "#f5e663",
    ready: false,
  },
  {
    id: "mafia",
    name: "Mafia",
    emoji: "🕵️",
    tagline: "Secret roles. Night kills. Find the Mafia before it's too late.",
    howTo: ["Your role is secret on your phone", "At night the Mafia strikes", "By day, debate and vote someone out"],
    minPlayers: 5,
    maxPlayers: 12,
    minutes: "20–40",
    accent: "#ff6b6b",
    ready: false,
  },
  {
    id: "doodle",
    name: "Doodle Telephone",
    emoji: "✏️",
    tagline: "Draw it, guess it, draw the guess. Watch it fall apart.",
    howTo: ["Draw your secret word", "Guess the next drawing", "Draw that guess", "Replay every chain on the TV"],
    minPlayers: 3,
    maxPlayers: 12,
    minutes: "15–25",
    accent: "#ff7a45",
    ready: false,
  },
];

export const GAME_INFO = Object.fromEntries(GAMES.map((g) => [g.id, g])) as Record<GameId, GameInfo>;
