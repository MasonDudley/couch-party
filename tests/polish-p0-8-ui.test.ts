// @vitest-environment happy-dom
import { act, createElement, useEffect } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ArcadeView } from "@/games/arcade/module";
import { ArcadePhone } from "@/games/arcade/screens";
import type { HubView } from "@/lib/hub/view";
import { makeRoom } from "./helpers";

let broadcastHandler: ((msg: { payload?: unknown }) => void) | null = null;
const removeChannelSpy = vi.fn();

vi.mock("@supabase/supabase-js", () => ({
  createClient: () => ({
    channel: () => ({
      on: (_type: string, _filter: unknown, cb: (msg: { payload?: unknown }) => void) => {
        broadcastHandler = cb;
        return {
          subscribe: (statusCb?: (status: string) => void) => {
            statusCb?.("SUBSCRIBED");
            return {};
          },
        };
      },
    }),
    removeChannel: removeChannelSpy,
  }),
}));

import { useRoom } from "@/lib/client/useRoom";

let root: Root;
let container: HTMLDivElement;

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((r) => {
    resolve = r;
  });
  return { promise, resolve };
}

beforeEach(() => {
  vi.useFakeTimers();
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.spyOn(Math, "random").mockReturnValue(0);
  broadcastHandler = null;
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
});

afterEach(async () => {
  await act(async () => root.unmount());
  container.remove();
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe("P0-8 UI: displayOnly broadcast filtering, debounced autosave, and non-blocking TapTarget batching", () => {
  it("ignores displayOnly broadcasts on phones in TV mode, but honors them on TVs and noTv phones", async () => {
    process.env.NEXT_PUBLIC_SUPABASE_URL = "https://example.supabase.co";
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = "anon-key";

    let latest: ReturnType<typeof useRoom>;
    function Probe({ code, token, spectate }: { code: string; token: string | null; spectate?: boolean }) {
      const state = useRoom(code, token, { spectate });
      useEffect(() => {
        latest = state;
      }, [state]);
      return null;
    }

    const tvRoom = makeRoom(2);
    const phoneView: HubView = { ...tvRoom.view("p0"), code: "TVRM", version: 2, noTv: false };
    let gets = 0;
    let currentVersion = 2;
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => {
        gets++;
        return new Response(JSON.stringify({ view: { ...phoneView, version: currentVersion } }), {
          status: 200,
        });
      }),
    );

    await act(async () => root.render(createElement(Probe, { code: "TVRM", token: "tok" })));
    await act(async () => {
      await Promise.resolve();
      await Promise.resolve();
    });
    const baseTvGets = gets;
    expect(baseTvGets).toBeGreaterThanOrEqual(1);
    expect(latest!.view?.viewer).toBe("player");
    expect(broadcastHandler).not.toBeNull();

    // displayOnly ping on a TV-room phone triggers ZERO refetches.
    currentVersion = 99;
    await act(async () => {
      broadcastHandler!({ payload: { version: 99, displayOnly: true } });
      await vi.advanceTimersByTimeAsync(500);
    });
    expect(gets).toBe(baseTvGets);

    // Full room broadcast (no displayOnly) DOES trigger a refetch.
    currentVersion = 100;
    await act(async () => {
      broadcastHandler!({ payload: { version: 100 } });
      await vi.advanceTimersByTimeAsync(500);
    });
    expect(gets).toBe(baseTvGets + 1);

    // Switch to a noTv phone: displayOnly ping DOES trigger a refetch so its embedded RoomScreen stays fresh.
    const noTvView: HubView = { ...tvRoom.view("p0"), code: "NOTV", version: 2, noTv: true };
    gets = 0;
    currentVersion = 2;
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => {
        gets++;
        return new Response(JSON.stringify({ view: { ...noTvView, version: currentVersion } }), {
          status: 200,
        });
      }),
    );
    await act(async () => root.render(createElement(Probe, { code: "NOTV", token: "tok" })));
    await act(async () => {
      await Promise.resolve();
      await Promise.resolve();
    });
    const baseNoTvGets = gets;
    expect(baseNoTvGets).toBeGreaterThanOrEqual(1);
    currentVersion = 50;
    await act(async () => {
      broadcastHandler!({ payload: { version: 50, displayOnly: true } });
      await vi.advanceTimersByTimeAsync(500);
    });
    expect(gets).toBe(baseNoTvGets + 1);

    // Switch to a display: displayOnly ping DOES trigger a refetch.
    const displayView: HubView = { ...tvRoom.view("display"), code: "DISP", version: 2, noTv: false };
    gets = 0;
    currentVersion = 2;
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => {
        gets++;
        return new Response(JSON.stringify({ view: { ...displayView, version: currentVersion } }), {
          status: 200,
        });
      }),
    );
    await act(async () => root.render(createElement(Probe, { code: "DISP", token: "disp-tok" })));
    await act(async () => {
      await Promise.resolve();
      await Promise.resolve();
    });
    const baseDispGets = gets;
    expect(baseDispGets).toBeGreaterThanOrEqual(1);
    currentVersion = 60;
    await act(async () => {
      broadcastHandler!({ payload: { version: 60, displayOnly: true } });
      await vi.advanceTimersByTimeAsync(500);
    });
    expect(gets).toBe(baseDispGets + 1);
  });

  it("does not fire autosave on mount when unchanged, debounces rapid edits, and pre-flushes before deadline", async () => {
    const r = makeRoom(2, (h) => {
      h.selectedGame = "quicksort";
      h.gameSettings.quicksort = { rounds: 3, seconds: 30, autoNext: false };
    });
    r.act("p0", { type: "startGame" });
    r.tick(5000);
    const hub = r.view("p0");
    const game = hub.game!.view as ArcadeView;
    const send = vi.fn<(action: unknown) => Promise<boolean>>(async () => true);

    await act(async () =>
      root.render(
        createElement(ArcadePhone, {
          hub,
          game,
          sendGame: send,
          seconds: 30,
        }),
      ),
    );

    // No round-start thundering herd: advancing 6s with no edits fires 0 saves.
    await act(async () => {
      await vi.advanceTimersByTimeAsync(6000);
    });
    expect(send).not.toHaveBeenCalled();

    // Rapid edits (3 clicks within 900ms) coalesce into a single debounced write.
    const downButtons = () =>
      [...container.querySelectorAll<HTMLButtonElement>("button")].filter((b) =>
        b.getAttribute("aria-label")?.endsWith(" down"),
      );
    await act(async () => {
      downButtons()[0].click();
    });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(400);
      downButtons()[1].click();
    });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(400);
      downButtons()[2].click();
    });
    expect(send).not.toHaveBeenCalled();

    // After the 2.2s debounce window, exactly ONE autosave fires.
    await act(async () => {
      await vi.advanceTimersByTimeAsync(2300);
    });
    expect(send).toHaveBeenCalledTimes(1);
    expect(send.mock.calls[0][0]).toMatchObject({ type: "order", final: false });

    // Edit once more right before the deadline lead (endsAt - now = 30_000, lead = 1400ms with random=0).
    // Current timer is at ~9.1s; advance to 28.0s, edit, then advance to 28.7s (< 2.2s debounce, but past deadline lead).
    await act(async () => {
      await vi.advanceTimersByTimeAsync(18_900);
    });
    await act(async () => {
      downButtons()[0].click();
    });
    expect(send).toHaveBeenCalledTimes(1);
    await act(async () => {
      await vi.advanceTimersByTimeAsync(700);
    });
    expect(send).toHaveBeenCalledTimes(2);
  });

  it("TapTarget gives instant optimistic feedback, batches 3 taps, and never locks the grid while flushing", async () => {
    const r = makeRoom(2, (h) => {
      h.selectedGame = "taptarget";
      h.gameSettings.taptarget = { rounds: 3, seconds: 30, difficulty: "hard", autoNext: false };
    });
    r.act("p0", { type: "startGame" });
    r.tick(5000);
    const hub = r.view("p0");
    const game = hub.game!.view as ArcadeView;

    const inflight = deferred<boolean>();
    const sentPayloads: unknown[] = [];
    const send = vi.fn((payload: unknown) => {
      sentPayloads.push(payload);
      return inflight.promise;
    });

    await act(async () =>
      root.render(
        createElement(ArcadePhone, {
          hub,
          game,
          sendGame: send,
          seconds: 30,
        }),
      ),
    );

    const cells = () => [...container.querySelectorAll<HTMLButtonElement>(".target-cell")];

    // Target 0 at +1200ms: click correct cell -> instant optimistic feedback, buffered (not sent yet).
    await act(async () => {
      await vi.advanceTimersByTimeAsync(1200);
    });
    const hit0 = game.tapDeck[0].cells.indexOf(game.tapDeck[0].target);
    await act(async () => {
      cells()[hit0].click();
    });
    expect(container.textContent).toContain("✓ Correct");
    expect(container.textContent).toContain("102 points");
    expect(send).not.toHaveBeenCalled();

    // Advance 400ms (total 1600ms) to Target 1 -> grid is immediately enabled, tap wrong cell.
    await act(async () => {
      await vi.advanceTimersByTimeAsync(400);
    });
    expect(cells().every((b) => !b.disabled)).toBe(true);
    const miss1 = game.tapDeck[1].cells.findIndex((c) => c !== game.tapDeck[1].target);
    await act(async () => {
      cells()[miss1].click();
    });
    expect(container.textContent).toContain("Miss! Wait for the next target.");
    expect(container.textContent).toContain("77 points");
    expect(send).not.toHaveBeenCalled();

    // Advance 1500ms (total 3100ms, still within 2.8s timer from tap 0 at 1200ms) to Target 2 ->
    // 3rd tap hits TAP_BATCH_SIZE and immediately fires a SINGLE batched send of all 3 taps!
    await act(async () => {
      await vi.advanceTimersByTimeAsync(1500);
    });
    const hit2 = game.tapDeck[2].cells.indexOf(game.tapDeck[2].target);
    await act(async () => {
      cells()[hit2].click();
    });
    expect(send).toHaveBeenCalledTimes(1);
    expect(sentPayloads[0]).toMatchObject({
      type: "taps",
      taps: [
        expect.objectContaining({ index: 0, cell: hit0 }),
        expect.objectContaining({ index: 1, cell: miss1 }),
        expect.objectContaining({ index: 2, cell: hit2 }),
      ],
    });

    // While the batch POST is STILL in flight (inflight unresolved), Target 3 arrives and MUST NOT be locked!
    await act(async () => {
      await vi.advanceTimersByTimeAsync(1500);
    });
    expect(cells().every((b) => !b.disabled)).toBe(true);
    const hit3 = game.tapDeck[3].cells.indexOf(game.tapDeck[3].target);
    await act(async () => {
      cells()[hit3].click();
    });
    expect(container.textContent).toContain("✓ Correct");

    // Resolve the in-flight batch cleanly.
    await act(async () => {
      inflight.resolve(true);
      await Promise.resolve();
    });
  });
});
