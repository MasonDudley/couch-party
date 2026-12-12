// @vitest-environment happy-dom
import { act as reactAct, createElement, useEffect } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
vi.mock("next/server", () => ({ after: (fn: () => unknown) => fn() }));
import { installPolyfills } from "@/lib/client/polyfills";
import { resetRealtimeHub, subscribeRoomBroadcast } from "@/lib/client/realtime";
import { useRoom } from "@/lib/client/useRoom";
import { GET as getRoomRoute } from "@/app/api/rooms/[code]/route";
import { act, createRoom, getView, joinRoom, resetNotifyThrottle } from "@/lib/server/rooms";
import { getStore, resetMemoryStore } from "@/lib/server/store";
import type { ArcadeView } from "@/games/arcade/module";
import { makeRoom } from "./helpers";

const env = { ...process.env };

beforeEach(() => {
  for (const k of ["SUPABASE_URL", "NEXT_PUBLIC_SUPABASE_URL", "SUPABASE_SERVICE_ROLE_KEY", "NEXT_PUBLIC_SUPABASE_ANON_KEY"]) {
    delete process.env[k];
  }
  resetMemoryStore();
  resetNotifyThrottle();
  resetRealtimeHub();
});

afterEach(() => {
  process.env = { ...env };
  vi.restoreAllMocks();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("Efficiency: lightweight polyfills", () => {
  it("installs spec-compliant fallbacks when ES2019-ES2023 methods are absent", async () => {
    const origArrAt = Array.prototype.at;
    const origArrFindLast = Array.prototype.findLast;
    const origArrFlat = Array.prototype.flat;
    const origArrFlatMap = Array.prototype.flatMap;
    const origStrAt = String.prototype.at;
    const origStrReplaceAll = String.prototype.replaceAll;
    const origHasOwn = Object.hasOwn;
    const origFromEntries = Object.fromEntries;
    const origAllSettled = Promise.allSettled;
    const origAny = Promise.any;

    try {
      // @ts-expect-error testing missing globals on legacy TV browsers
      delete Array.prototype.at;
      // @ts-expect-error testing missing globals
      delete Array.prototype.findLast;
      // @ts-expect-error testing missing globals
      delete Array.prototype.flat;
      // @ts-expect-error testing missing globals
      delete Array.prototype.flatMap;
      // @ts-expect-error testing missing globals
      delete String.prototype.at;
      // @ts-expect-error testing missing globals
      delete String.prototype.replaceAll;
      // @ts-expect-error testing missing globals
      delete Object.hasOwn;
      // @ts-expect-error testing missing globals
      delete Object.fromEntries;
      // @ts-expect-error testing missing globals
      delete Promise.allSettled;
      // @ts-expect-error testing missing globals
      delete Promise.any;

      installPolyfills();

      expect([10, 20, 30].at(-1)).toBe(30);
      expect([10, 20, 30].at(5)).toBeUndefined();
      expect([1, 2, 3, 2, 4].findLast((x) => x === 2)).toBe(2);
      expect([1, [2, [3]]].flat(2)).toEqual([1, 2, 3]);
      expect([1, 2].flatMap((x) => [x, x * 10])).toEqual([1, 10, 2, 20]);
      expect("abc".at(-1)).toBe("c");
      expect("a.b.c".replaceAll(".", "-")).toBe("a-b-c");
      expect(Object.hasOwn({ a: 1 }, "a")).toBe(true);
      expect(Object.hasOwn({ a: 1 }, "toString")).toBe(false);
      expect(Object.fromEntries([["x", 1], ["y", 2]])).toEqual({ x: 1, y: 2 });

      const settled = await Promise.allSettled([Promise.resolve(7), Promise.reject("boom")]);
      expect(settled).toEqual([
        { status: "fulfilled", value: 7 },
        { status: "rejected", reason: "boom" },
      ]);
      const first = await Promise.any([Promise.reject("nope"), Promise.resolve("ok")]);
      expect(first).toBe("ok");
      await expect(Promise.any([Promise.reject("e1"), Promise.reject("e2")])).rejects.toThrow(/All promises/);
    } finally {
      Object.defineProperty(Array.prototype, "at", { value: origArrAt, configurable: true, writable: true });
      Object.defineProperty(Array.prototype, "findLast", { value: origArrFindLast, configurable: true, writable: true });
      Object.defineProperty(Array.prototype, "flat", { value: origArrFlat, configurable: true, writable: true });
      Object.defineProperty(Array.prototype, "flatMap", { value: origArrFlatMap, configurable: true, writable: true });
      Object.defineProperty(String.prototype, "at", { value: origStrAt, configurable: true, writable: true });
      Object.defineProperty(String.prototype, "replaceAll", { value: origStrReplaceAll, configurable: true, writable: true });
      Object.hasOwn = origHasOwn;
      Object.fromEntries = origFromEntries;
      Promise.allSettled = origAllSettled;
      Promise.any = origAny;
    }
  });
});

describe("Efficiency: native WebSocket Supabase Realtime client", () => {
  it("joins channel, delivers broadcast payloads, sends heartbeats, reconnects, and tears down cleanly", async () => {
    vi.useFakeTimers();
    process.env.NEXT_PUBLIC_SUPABASE_URL = "https://abc.supabase.co";
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = "anon-key-123";

    const sockets: FakeSocket[] = [];
    class FakeSocket {
      static readonly CONNECTING = 0;
      static readonly OPEN = 1;
      static readonly CLOSING = 2;
      static readonly CLOSED = 3;
      readyState = 0;
      sent: Array<Record<string, unknown>> = [];
      private listeners = new Map<string, Set<(ev: unknown) => void>>();
      constructor(public readonly url: string) {
        sockets.push(this);
      }
      addEventListener(type: string, fn: (ev: unknown) => void) {
        let set = this.listeners.get(type);
        if (!set) {
          set = new Set();
          this.listeners.set(type, set);
        }
        set.add(fn);
      }
      send(raw: string) {
        this.sent.push(JSON.parse(raw) as Record<string, unknown>);
      }
      close() {
        if (this.readyState === 3) return;
        this.readyState = 3;
        this.emit("close", {});
      }
      emit(type: string, ev: unknown) {
        for (const fn of this.listeners.get(type) ?? []) fn(ev);
      }
      open() {
        this.readyState = 1;
        this.emit("open", {});
      }
      receive(frame: Record<string, unknown>) {
        this.emit("message", { data: JSON.stringify(frame) });
      }
    }
    vi.stubGlobal("WebSocket", FakeSocket);

    const statuses: string[] = [];
    const received: unknown[] = [];
    const unsub = subscribeRoomBroadcast(
      "room-ABCD",
      "changed",
      (payload) => received.push(payload),
      (status) => statuses.push(status),
    );
    expect(unsub).not.toBeNull();
    expect(sockets).toHaveLength(1);
    expect(sockets[0].url).toBe("wss://abc.supabase.co/realtime/v1/websocket?apikey=anon-key-123&vsn=1.0.0");

    sockets[0].open();
    expect(sockets[0].sent).toHaveLength(1);
    expect(sockets[0].sent[0]).toMatchObject({ topic: "realtime:room-ABCD", event: "phx_join" });

    // Confirm join reply -> SUBSCRIBED.
    sockets[0].receive({
      topic: "realtime:room-ABCD",
      event: "phx_reply",
      payload: { status: "ok" },
      ref: sockets[0].sent[0].ref,
    });
    expect(statuses).toEqual(["SUBSCRIBED"]);

    // Broadcast delivery.
    sockets[0].receive({
      topic: "realtime:room-ABCD",
      event: "broadcast",
      payload: { event: "changed", payload: { version: 7, displayOnly: true } },
    });
    expect(received).toEqual([{ version: 7, displayOnly: true }]);

    // Heartbeat after 25s.
    vi.advanceTimersByTime(25_000);
    expect(sockets[0].sent.some((f) => f.topic === "phoenix" && f.event === "heartbeat")).toBe(true);

    // Drop triggers CLOSED + exponential backoff reconnect.
    sockets[0].close();
    expect(statuses).toEqual(["SUBSCRIBED", "CLOSED"]);
    vi.advanceTimersByTime(1_000);
    expect(sockets).toHaveLength(2);
    sockets[1].open();

    // Unsubscribe sends phx_leave and closes socket when 0 subscribers remain.
    unsub!();
    expect(sockets[1].sent.some((f) => f.event === "phx_leave" && f.topic === "realtime:room-ABCD")).toBe(true);
    expect(sockets[1].readyState).toBe(3);
  });
});

describe("Efficiency: conditional 304 Not Modified on GET /api/rooms/[code] and useRoom", () => {
  it("returns 304 on unchanged polls and invalidates on version bump, presence flip, or PatternPanic watch end", async () => {
    const created = await createRoom({ ip: "etag-test", houseKey: null });
    const p1 = await joinRoom(created.code, { name: "Alice", avatar: "🦊", color: "#6e8bff" });
    const p2 = await joinRoom(created.code, { name: "Bob", avatar: "🐼", color: "#ff5ca8" });

    const callGet = (token: string, etag?: string | null) =>
      getRoomRoute(
        new Request(`http://localhost/api/rooms/${created.code}`, {
          headers: {
            Authorization: `Bearer ${token}`,
            ...(etag ? { "If-None-Match": etag } : {}),
          },
        }),
        { params: Promise.resolve({ code: created.code }) },
      );

    // First GET -> 200 with ETag + X-Server-Now.
    const r1 = await callGet(p1.token);
    expect(r1.status).toBe(200);
    const etag1 = r1.headers.get("etag");
    expect(etag1).toBeTruthy();
    expect(Number(r1.headers.get("x-server-now"))).toBeGreaterThan(0);

    // Idle poll with matching ETag -> 304 Not Modified with 0-byte body!
    const r2 = await callGet(p1.token, etag1);
    expect(r2.status).toBe(304);
    expect(await r2.text()).toBe("");
    expect(r2.headers.get("etag")).toBe(etag1);

    // Mutation bumps version -> ETag invalidated -> 200!
    await act(created.code, p1.token, { type: "selectGame", game: "patternpanic" });
    const r3 = await callGet(p1.token, etag1);
    expect(r3.status).toBe(200);
    const etag3 = r3.headers.get("etag");
    expect(etag3).not.toBe(etag1);

    // Presence change (Bob goes offline >15s without bumping version) -> ETag invalidated -> 200!
    await getStore().touchPresence(created.code, p2.playerId, Date.now() - 20_000);
    const r4 = await callGet(p1.token, etag3);
    expect(r4.status).toBe(200);
    const etag4 = r4.headers.get("etag");
    expect(etag4).not.toBe(etag3);

    // PatternPanic watching window end invalidates ETag even without a version bump.
    await act(created.code, p1.token, { type: "startGame" });
    const baseNow = Date.now() + 6000;
    let fakeNow = baseNow;
    vi.spyOn(Date, "now").mockImplementation(() => fakeNow);
    const playView = await getView(created.code, p1.token);
    const phaseId = (playView.game!.view as ArcadeView).phaseId;
    await act(created.code, p1.token, { type: "game", action: { type: "watch", level: 1, phaseId } });
    const w1 = await callGet(p1.token);
    expect(w1.status).toBe(200);
    const watchEtag = w1.headers.get("etag");
    // While still watching -> 304.
    fakeNow += 500;
    expect((await callGet(p1.token, watchEtag)).status).toBe(304);
    // Past watchEndsAt (800 + 650 = 1450ms) -> 200!
    fakeNow += 1200;
    const w2 = await callGet(p1.token, watchEtag);
    expect(w2.status).toBe(200);
    expect(w2.headers.get("etag")).not.toBe(watchEtag);
  });

  it("useRoom sends If-None-Match and skips React re-renders on 304 Not Modified", async () => {
    vi.useFakeTimers();
    vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
    const container = document.createElement("div");
    document.body.append(container);
    const root: Root = createRoot(container);

    const view = { ...makeRoom(2).view("p0"), code: "COND", version: 3 };
    let renderCount = 0;
    let latest!: ReturnType<typeof useRoom>;
    const seenIfNoneMatch: Array<string | null> = [];

    vi.stubGlobal(
      "fetch",
      vi.fn(async (_url: string, init?: RequestInit) => {
        const headers = new Headers(init?.headers);
        const inm = headers.get("if-none-match");
        seenIfNoneMatch.push(inm);
        if (inm === 'W/"COND:3:p:p0:11"') {
          return new Response(null, {
            status: 304,
            headers: { ETag: 'W/"COND:3:p:p0:11"', "X-Server-Now": String(view.now + 5000) },
          });
        }
        return new Response(JSON.stringify({ view }), {
          status: 200,
          headers: { ETag: 'W/"COND:3:p:p0:11"', "X-Server-Now": String(view.now) },
        });
      }),
    );

    function Probe() {
      renderCount++;
      const state = useRoom("COND", "tok");
      useEffect(() => {
        latest = state;
      }, [state]);
      return null;
    }

    try {
      await reactAct(async () => root.render(createElement(Probe)));
      await reactAct(async () => {
        await vi.advanceTimersByTimeAsync(10);
      });
      expect(seenIfNoneMatch[0]).toBeNull();
      expect(latest.view?.version).toBe(3);
      const rendersAfterLoad = renderCount;

      // Trigger an explicit poll -> sends If-None-Match, gets 304, ZERO extra React renders!
      await reactAct(async () => {
        await latest.refresh();
      });
      expect(seenIfNoneMatch[1]).toBe('W/"COND:3:p:p0:11"');
      expect(renderCount).toBe(rendersAfterLoad);
    } finally {
      await reactAct(async () => root.unmount());
      container.remove();
    }
  });
});
