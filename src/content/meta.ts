// Lightweight built-in deck metadata for client components.
// Full card payloads live in ./index.ts (imported only by the server game engine).
import type { Heat } from "@/games/sway/types";

export interface DeckInfo {
  id: string;
  name: string;
  tagline: string;
  accent: string;
  format: "position" | "versus" | "mixed";
  counts: Record<Heat, number>;
}

export const DECKS: DeckInfo[] = [
  {
    id: "christianity",
    name: "Christianity",
    tagline: "Faith, practice, and the questions churches argue about",
    accent: "#f4b740",
    format: "position",
    counts: { 1: 17, 2: 16, 3: 2 },
  },
  {
    id: "marvel",
    name: "Marvel Matchups",
    tagline: "Heroes, villains, and the conditions that decide it",
    accent: "#ff5a5f",
    format: "versus",
    counts: { 1: 24, 2: 0, 3: 0 },
  },
  {
    id: "starwars",
    name: "Star Wars Matchups",
    tagline: "Duels, fleets, and galaxy-sized what-ifs",
    accent: "#5ee0c9",
    format: "versus",
    counts: { 1: 24, 2: 0, 3: 0 },
  },
  {
    id: "politics",
    name: "Politics",
    tagline: "Policy, rights, and how we govern ourselves",
    accent: "#7c9cff",
    format: "position",
    counts: { 1: 11, 2: 18, 3: 6 },
  },
  {
    id: "hottakes",
    name: "Everyday Hot Takes",
    tagline: "Low-stakes opinions everyone has strong feelings about",
    accent: "#ff8fd1",
    format: "mixed",
    counts: { 1: 80, 2: 10, 3: 0 },
  },
];

export const DECK_NAMES: Record<string, string> = Object.fromEntries(
  DECKS.map((d) => [d.id, d.name]),
);
