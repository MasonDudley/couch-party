// Built-in deck registry. To add or edit cards, change the JSON files in ./decks.
// A card is a versus card when it has sideA/sideB; otherwise it's a position card.
import type { Card, Heat } from "@/games/sway/types";
import christianity from "./decks/christianity.json";
import marvel from "./decks/marvel.json";
import starwars from "./decks/starwars.json";
import politics from "./decks/politics.json";
import hottakes from "./decks/hottakes.json";

interface RawCard {
  id: string;
  text?: string;
  sideA?: string;
  sideB?: string;
  context?: string;
  heat: number;
  notes?: string;
  retired?: boolean;
}

interface RawDeck {
  id: string;
  name: string;
  tagline: string;
  format: string;
  accent: string;
  cards: RawCard[];
}

export interface DeckInfo {
  id: string;
  name: string;
  tagline: string;
  accent: string;
  format: "position" | "versus" | "mixed";
  counts: Record<Heat, number>;
}

const RAW: RawDeck[] = [christianity, marvel, starwars, politics, hottakes];

function toCard(deck: string, raw: RawCard): Card {
  const versus = Boolean(raw.sideA && raw.sideB);
  return {
    id: raw.id,
    deck,
    format: versus ? "versus" : "position",
    text: versus ? undefined : raw.text,
    sideA: versus ? raw.sideA : undefined,
    sideB: versus ? raw.sideB : undefined,
    context: raw.context,
    heat: Math.min(3, Math.max(1, raw.heat)) as Heat,
    notes: raw.notes,
    source: "builtin",
  };
}

export const BUILTIN_CARDS: Card[] = RAW.flatMap((d) =>
  d.cards.filter((c) => !c.retired).map((c) => toCard(d.id, c)),
);

export const DECKS: DeckInfo[] = RAW.map((d) => {
  const cards = BUILTIN_CARDS.filter((c) => c.deck === d.id);
  return {
    id: d.id,
    name: d.name,
    tagline: d.tagline,
    accent: d.accent,
    format: d.format as DeckInfo["format"],
    counts: {
      1: cards.filter((c) => c.heat === 1).length,
      2: cards.filter((c) => c.heat === 2).length,
      3: cards.filter((c) => c.heat === 3).length,
    },
  };
});

export const DECK_NAMES: Record<string, string> = Object.fromEntries(
  DECKS.map((d) => [d.id, d.name]),
);
