// @vitest-environment happy-dom
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DECKS as INDEX_DECKS, DECK_NAMES as INDEX_DECK_NAMES } from "@/content";
import { DECKS as META_DECKS, DECK_NAMES as META_DECK_NAMES } from "@/content/meta";
import { GAMES } from "@/games/catalog";
import { SCREENS } from "@/games/screens";
import * as swayConstants from "@/games/sway/constants";
import * as swayEngine from "@/games/sway/engine";
import { arcadeSummary } from "@/games/arcade/screens";
import { doodleSummary } from "@/games/doodle/screens";
import { mafiaSummary } from "@/games/mafia/screens";
import { roundSummary } from "@/games/rounds/screens";
import { golfSummary, poolSummary } from "@/games/sports/screens";
import { thinkSummary } from "@/games/thinkalike/screens";
import { twoTruthsSummary } from "@/games/twotruths/screens";
import { makeRoom } from "./helpers";

const sfxSpies: Record<string, ReturnType<typeof vi.fn>> = {};
const getSfxSpy = (name: string) => (sfxSpies[name] ??= vi.fn());

vi.mock("@/lib/client/sound", () => ({
  unlockAudio: vi.fn(async () => true),
  audioReady: () => true,
  audioGraph: () => null,
  onAudioStateChange: () => () => {},
  setSound: vi.fn(),
  sfx: new Proxy(
    {},
    {
      get: (_target, prop: string) => getSfxSpy(prop),
    },
  ),
}));

import { RoomScreen, SplitRoomScreen } from "@/app/play/[code]/RoomScreen";
import type { GolfState } from "@/games/sports/golf";

const ROOT = process.cwd();
const readSrc = (rel: string) => readFileSync(join(ROOT, rel), "utf8");

let root: Root;
let container: HTMLDivElement;

beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
  for (const fn of Object.values(sfxSpies)) fn.mockClear();
});

afterEach(async () => {
  await act(async () => root.unmount());
  container.remove();
  vi.unstubAllGlobals();
});

describe("P1-12: Bundle splitting & Sway deck JSON isolation", () => {
  it("lazy-loads every game screen in src/games/screens.tsx via next/dynamic with zero static game screen imports", () => {
    const src = readSrc("src/games/screens.tsx");
    expect(src).toContain('from "next/dynamic"');
    // Must not statically import any game screen modules at top level.
    const staticRuntimeImport = /^import\s+(?!type\s)[^;]*from\s+["']\.\/(?:sports|arcade|rounds|mafia|doodle|sway|thinkalike|twotruths)\//gm;
    expect(src.match(staticRuntimeImport)).toBeNull();
    // Must still register all 20 ready games with Tv, Phone, Settings, and summary.
    expect(GAMES.length).toBe(20);
    for (const g of GAMES) {
      const entry = SCREENS[g.id];
      expect(entry, `SCREENS entry missing for ${g.id}`).toBeDefined();
      expect(entry!.Tv).toBeDefined();
      expect(entry!.Phone).toBeDefined();
      expect(entry!.Settings).toBeDefined();
      expect(entry!.summary).toBeTypeOf("function");
    }
    expect(SCREENS.sway?.HostMenuSection).toBeDefined();
    expect(SCREENS.sway?.needsAttention).toBeTypeOf("function");
  });

  it("keeps inline summary helpers in screens.tsx identical to each game module's summary output", () => {
    const golfSettings = { holes: 9, seconds: 120 };
    expect(SCREENS.minigolf!.summary!(golfSettings as never)).toEqual(golfSummary(golfSettings as never));

    const poolSettings = { racks: 3, seconds: 45 };
    expect(SCREENS.pool!.summary!(poolSettings as never)).toEqual(poolSummary(poolSettings as never));

    const arcadeSettings = { rounds: 5, seconds: 60, autoNext: true };
    expect(SCREENS.wordrush!.summary!(arcadeSettings as never)).toEqual(arcadeSummary(arcadeSettings as never));

    const roundSettings = { rounds: 6, seconds: 30 };
    expect(SCREENS.trivia!.summary!(roundSettings as never)).toEqual(roundSummary(roundSettings as never));

    const mafiaSettings = { discussionSeconds: 90, revealRoles: true };
    expect(SCREENS.mafia!.summary!(mafiaSettings as never)).toEqual(mafiaSummary(mafiaSettings as never));

    const doodleSettings = { steps: 4, drawSeconds: 60 };
    expect(SCREENS.doodle!.summary!(doodleSettings as never)).toEqual(doodleSummary(doodleSettings as never));

    const thinkSettings = { rounds: 8, target: 5, seconds: 30, sheep: true };
    expect(SCREENS.thinkalike!.summary!(thinkSettings as never)).toEqual(thinkSummary(thinkSettings as never));

    const ttSettings = { writeSeconds: 120, voteSeconds: 30 };
    expect(SCREENS.twotruths!.summary!(ttSettings as never)).toEqual(twoTruthsSummary(ttSettings as never));
  });

  it("keeps src/content/meta.ts strictly in sync with the Sway JSON decks and prevents client modules from importing @/content or ./engine", () => {
    expect(META_DECKS).toEqual(INDEX_DECKS);
    expect(META_DECK_NAMES).toEqual(INDEX_DECK_NAMES);

    expect(swayEngine.SPLIT_MS).toBe(swayConstants.SPLIT_MS);
    expect(swayEngine.KEEP_MS).toBe(swayConstants.KEEP_MS);
    expect(swayEngine.TIMER_PRESETS).toEqual(swayConstants.TIMER_PRESETS);
    expect(swayEngine.LIMITS).toEqual(swayConstants.LIMITS);
    expect(swayEngine.DEFAULT_SETTINGS).toEqual(swayConstants.DEFAULT_SETTINGS);

    const clientFiles = [
      "src/games/screens.tsx",
      "src/games/sway/Tv.tsx",
      "src/games/sway/Crowd.tsx",
      "src/games/sway/Settings.tsx",
      "src/games/sway/Phone.tsx",
      "src/components/ui.tsx",
      "src/components/HouseDeck.tsx",
    ];
    for (const file of clientFiles) {
      const src = readSrc(file);
      expect(src, `${file} must not import full @/content JSON decks`).not.toMatch(/from\s+["']@\/content["']/);
      expect(src, `${file} must not import server sway ./engine`).not.toMatch(/from\s+["']\.\/engine["']/);
    }
  });

  it("defers qrcode and @supabase/supabase-js out of static entry imports and drops unused client structured-clone polyfill", () => {
    const uiSrc = readSrc("src/components/ui.tsx");
    expect(uiSrc).not.toMatch(/^import\s+[^;]*from\s+["']qrcode["']/m);
    expect(uiSrc).toContain('import("qrcode")');

    const useRoomSrc = readSrc("src/lib/client/useRoom.ts");
    expect(useRoomSrc).not.toMatch(/^import\s+(?!type\s)[^;]*from\s+["']@supabase\/supabase-js["']/m);
    expect(useRoomSrc).toContain('import("@supabase/supabase-js")');

    const instrSrc = readSrc("src/instrumentation-client.ts");
    expect(instrSrc).not.toContain("core-js/actual/structured-clone");
    // Retain Smart TV / older Safari polyfills that client code relies on.
    expect(instrSrc).toContain("core-js/actual/array/at");
    expect(instrSrc).toContain("core-js/actual/queue-microtask");
  });
});

describe("P1-12: Direct RoomScreen & SplitRoomScreen rendering (no duplicate iframe app load)", () => {
  it("contains zero <iframe> tags in RoomScreen.tsx and renders MirrorTvScreen directly with live updates and no audio", async () => {
    const src = readSrc("src/app/play/[code]/RoomScreen.tsx");
    expect(src).not.toContain("<iframe");

    const r = makeRoom(3, (h) => {
      h.selectedGame = "minigolf";
      h.noTv = true;
    });
    r.act("p0", { type: "startGame" });
    r.tick(5000);
    // Trigger an active golf shot so GolfTv mounts while a shot is rolling.
    const phaseId = r.state<{ phaseId: number }>().phaseId;
    r.game("p1", { type: "shoot", angle: 0, power: 50, stroke: 0, phaseId });
    const golfState = r.state<GolfState>();
    r.clock.now = golfState.players.p1.shot!.at + 100;

    const hub = { ...r.view("p0"), code: "ABCD" };

    // 1. RoomScreen modal opens directly without an iframe and does not fire sports SFX.
    await act(async () =>
      root.render(
        createElement(RoomScreen, {
          code: "ABCD",
          view: hub,
          serverNow: () => hub.now,
          seconds: 5,
          paused: false,
        }),
      ),
    );
    expect(container.querySelector("iframe")).toBeNull();
    expect(container.querySelector("[data-room-screen-stage]")).toBeNull();

    const openBtn = container.querySelector('section[aria-label="Room status"] button') as HTMLButtonElement;
    await act(async () => openBtn.click());
    // Wait for dynamic GolfTv chunk to resolve inside happy-dom.
    await act(async () => {
      await new Promise((res) => setTimeout(res, 20));
    });

    expect(container.querySelector("iframe")).toBeNull();
    const stage = container.querySelector('[role="dialog"][aria-label="Room screen"] [data-room-screen-stage]') as HTMLElement | null;
    expect(stage).not.toBeNull();
    expect(stage!.tagName).toBe("DIV");
    expect(stage!.className).toContain("embedded-tv");
    expect(stage!.textContent).toContain("Mini Golf");
    expect(stage!.textContent).toContain("ABCD");
    // Urgent edge stays inside the contained embedded-tv stage (never leaked outside).
    expect(stage!.querySelector(".urgent-edge")).not.toBeNull();
    // Sports audio stays muted on mirrored screen.
    expect(getSfxSpy("putt")).not.toHaveBeenCalled();

    // 2. SplitRoomScreen renders directly without an iframe and updates reactively on prop changes.
    await act(async () =>
      root.render(
        createElement(SplitRoomScreen, {
          code: "ABCD",
          view: hub,
          serverNow: () => hub.now,
          seconds: 42,
          paused: false,
          onHide: vi.fn(),
        }),
      ),
    );
    expect(container.querySelector("iframe")).toBeNull();
    const splitStage = container.querySelector('aside[aria-label="Shared room screen"] [data-room-screen-stage]') as HTMLElement | null;
    expect(splitStage).not.toBeNull();
    expect(splitStage!.tagName).toBe("DIV");
    expect(splitStage!.textContent).toContain("Mini Golf");
    expect(getSfxSpy("putt")).not.toHaveBeenCalled();

    // Updating the room view directly updates the split screen with zero postMessage.
    r.act("p0", { type: "backToLobby" });
    r.act("p0", { type: "selectGame", game: "doodle" });
    const lobbyHub = { ...r.view("p0"), code: "ABCD" };
    await act(async () =>
      root.render(
        createElement(SplitRoomScreen, {
          code: "ABCD",
          view: lobbyHub,
          serverNow: () => lobbyHub.now,
          seconds: null,
          paused: false,
          onHide: vi.fn(),
        }),
      ),
    );
    expect(container.querySelector("iframe")).toBeNull();
    expect(container.querySelector('aside[aria-label="Shared room screen"] [data-room-screen-stage]')!.textContent).toContain(
      "Doodle Telephone",
    );
  });
});
