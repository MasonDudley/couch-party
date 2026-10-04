import { GAMES } from "@/games/catalog";
import { describe, it, expect } from "vitest";
import {
  MUSIC_PROFILES,
  musicScene,
  musicSelection,
  type MusicScene,
} from "@/lib/client/soundtracks";
describe("Original soundtrack library", () => {
  it("covers every current game and menus with three distinct arrangements", () => {
    for (const g of GAMES) expect(musicScene(g.id)).toBe(g.id);
    const titles = Object.values(MUSIC_PROFILES).flatMap((p) => p.titles);
    expect(titles).toHaveLength(57);
    expect(new Set(titles).size).toBe(57);
    for (const [scene, p] of Object.entries(MUSIC_PROFILES)) {
      expect(musicScene(scene)).toBe(scene);
      expect(p.bpm).toBeGreaterThanOrEqual(70);
      expect(p.bpm).toBeLessThanOrEqual(125);
      expect(p.roots).toHaveLength(4);
      const variants = new Set(
        Array.from(
          { length: 100 },
          (_, i) => musicSelection(scene as MusicScene, `ROOM:${i}`).variant,
        ),
      );
      expect(variants.size).toBe(3);
    }
  });
  it("keeps a room's selection stable through polling, and uses menu music outside games", () => {
    expect(musicSelection("trivia", "TEST:1:trivia")).toEqual(
      musicSelection("trivia", "TEST:1:trivia"),
    );
    expect(musicScene(null)).toBe("menu");
    expect(musicScene("unknown")).toBe("menu");
  });
});
