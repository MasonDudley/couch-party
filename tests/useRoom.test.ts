// @vitest-environment happy-dom
import { act, createElement, useEffect } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useCountdown, useRoom } from "@/lib/client/useRoom";
import type { HubView } from "@/lib/hub/view";
import { makeRoom } from "./helpers";

let root: Root;
let container: HTMLDivElement;
let latest: ReturnType<typeof useRoom>;
const snapshot = (code: string) => ({ ...makeRoom().view("display"), code });
function Probe({ code }: { code: string }) {
  const state = useRoom(code, "token");
  useEffect(() => { latest = state; }, [state]);
  return null;
}
async function render(code: string) { await act(async () => root.render(createElement(Probe, { code }))); }
const response = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });
// The room and action routes wrap their snapshot as { view } (see src/app/api/rooms).
const viewResponse = (view: unknown) => response({ view });
function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (error: Error) => void;
  const promise = new Promise<T>((yes, no) => { resolve = yes; reject = no; });
  return { promise, resolve, reject };
}

beforeEach(() => {
  vi.useFakeTimers(); vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  container = document.createElement("div"); document.body.append(container); root = createRoot(container);
});
afterEach(async () => {
  await act(async () => root.unmount()); container.remove(); vi.useRealTimers(); vi.unstubAllGlobals();
});

describe("Argon client room regressions", () => {
  it("2.1 clears all room errors and offline state before the new snapshot arrives", async () => {
    const next = deferred<Response>();
    const fetcher = vi.fn(async (url: string) => {
      if (url === "/api/host-origin") return response({ origin: "https://test" });
      if (url.includes("NEXT")) return next.promise;
      if (url.endsWith("/action")) throw new Error("offline");
      return response({ error: "Old room expired" }, 404);
    });
    vi.stubGlobal("fetch", fetcher);
    await render("OLD"); expect(latest.error?.status).toBe(404);
    await act(async () => { await latest.send({ type: "rename" }); });
    expect(latest.offline).toBe(true); expect(latest.actionError).toBeTruthy();
    await render("NEXT");
    expect(latest.error).toBeNull(); expect(latest.actionError).toBeNull(); expect(latest.offline).toBe(false);
    await act(async () => next.resolve(viewResponse(snapshot("NEXT"))));
    expect(latest.view?.code).toBe("NEXT");
  });
  it("2.1 ignores a late failed poll from the previous room while fetching the new room", async () => {
    const old = deferred<Response>();
    vi.stubGlobal("fetch", vi.fn(async (url: string) => {
      if (url === "/api/host-origin") return response({ origin: "https://test" });
      return url.includes("OLD") ? old.promise : viewResponse(snapshot("NEXT"));
    }));
    await render("OLD"); await render("NEXT");
    expect(latest.view?.code).toBe("NEXT");
    await act(async () => old.resolve(response({ error: "Old room expired" }, 404)));
    expect(latest.error).toBeNull(); expect(latest.view?.code).toBe("NEXT");
  });
  it("rejects older equal-version snapshots and keeps the toast clearer stable", async () => {
    const newer = { ...snapshot("TEST"), now: Date.now() + 100, version: 2 };
    const older = { ...newer, now: newer.now - 10, hostId: "p1" };
    vi.stubGlobal("fetch", vi.fn(async (url: string) => {
      if (url === "/api/host-origin") return response({ origin: "https://test" });
      return viewResponse(url.endsWith("/action") ? older : newer);
    }));
    await render("TEST"); const clear = latest.clearActionError;
    await act(async () => { await latest.send({ type: "rename" }); });
    expect(latest.view?.hostId).toBe(newer.hostId); expect(latest.clearActionError).toBe(clear);
  });
  it("2.3 reaches zero and recovers after clock-offset changes with a fixed deadline", async () => {
    let now = 1000;
    const serverNow = () => now;
    const view = snapshot("TEST");
    view.game = { id: "trivia", finished: false, view: { meta: {
      stageKey: "answer", mood: "vote", cue: null, endsAt: 2000, pausedMs: null,
      timerTotal: 1000, scores: null, doneIds: null,
    } } };
    let countdown: ReturnType<typeof useCountdown>;
    function Countdown({ state }: { state: HubView }) {
      const value = useCountdown(state, serverNow);
      useEffect(() => { countdown = value; }, [value]);
      return null;
    }
    await act(async () => root.render(createElement(Countdown, { state: view })));
    expect(countdown!.seconds).toBe(1);
    now = 2100; await act(async () => vi.advanceTimersByTime(250)); expect(countdown!.seconds).toBe(0);
    now = 1100; await act(async () => vi.advanceTimersByTime(250)); expect(countdown!.seconds).toBe(1);
    now = 2200; await act(async () => vi.advanceTimersByTime(250)); expect(countdown!.seconds).toBe(0);
  });
  it("works without AbortSignal.timeout and aborts stalled fetches via AbortController", async () => {
    const origTimeout = AbortSignal.timeout;
    Object.defineProperty(AbortSignal, "timeout", { value: undefined, configurable: true, writable: true });
    try {
      let stalledSignal: AbortSignal | undefined;
      let stallPoll = false;
      vi.stubGlobal("fetch", vi.fn(async (url: string, init?: RequestInit) => {
        if (url === "/api/host-origin") return response({ origin: "https://test" });
        if (stallPoll && !url.endsWith("/action")) {
          if (!stalledSignal) stalledSignal = init?.signal ?? undefined;
          return new Promise<Response>((_, reject) => {
            init?.signal?.addEventListener("abort", () => reject(new DOMException("Aborted", "AbortError")));
          });
        }
        return viewResponse(snapshot("OLDTV"));
      }));
      await render("OLDTV");
      expect(latest.view?.code).toBe("OLDTV");
      expect(latest.offline).toBe(false);
      await act(async () => {
        const ok = await latest.send({ type: "rename" });
        expect(ok).toBe(true);
      });
      stallPoll = true;
      const pending = latest.refresh();
      await act(async () => vi.advanceTimersByTime(10_000));
      await act(async () => { await pending; });
      expect(stalledSignal?.aborted).toBe(true);
      expect(latest.offline).toBe(true);
    } finally {
      Object.defineProperty(AbortSignal, "timeout", { value: origTimeout, configurable: true, writable: true });
    }
  });
  it("Phase 4 Miss #10: wires body.joinOrigin from GET /api/rooms/[code] and never fetches /api/host-origin", async () => {
    const urls: string[] = [];
    vi.stubGlobal("fetch", vi.fn(async (url: string) => {
      urls.push(url);
      return response({ view: snapshot("LAN1"), joinOrigin: "http://192.168.1.42:3000" });
    }));
    await render("LAN1");
    expect(urls).not.toContain("/api/host-origin");
    expect(latest.joinOrigin).toBe("http://192.168.1.42:3000");

    // When a response omits joinOrigin on a fresh room, falls back cleanly without hitting /api/host-origin.
    vi.stubGlobal("fetch", vi.fn(async (url: string) => {
      urls.push(url);
      return viewResponse(snapshot("LAN2"));
    }));
    await render("LAN2");
    expect(urls).not.toContain("/api/host-origin");
    expect(latest.joinOrigin).toBeTruthy();
  });
});
