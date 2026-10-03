// Pack labels are public; answers live in the server-only content module.
export const PACKS = [
  { id: "disney", name: "Disney", icon: "🏰" },
  { id: "marvel", name: "Marvel", icon: "🦸" },
  { id: "starwars", name: "Star Wars", icon: "🚀" },
  { id: "lotr", name: "Lord of the Rings", icon: "💍" },
  { id: "potter", name: "Harry Potter", icon: "⚡" },
  { id: "pixar", name: "Pixar", icon: "🎈" },
  { id: "bible", name: "Bible", icon: "📜" },
  { id: "general", name: "General knowledge", icon: "🌎" },
] as const;
export type PackId = (typeof PACKS)[number]["id"];

/** Public counts only; question text and correct choices stay server-side. */
export const QUESTION_COUNTS: Record<PackId, number> = {
  general: 112,
  disney: 42,
  marvel: 42,
  starwars: 42,
  lotr: 42,
  potter: 42,
  pixar: 42,
  bible: 42,
};
