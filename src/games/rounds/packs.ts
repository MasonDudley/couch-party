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
