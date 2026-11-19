// @vitest-environment happy-dom
import { act, createElement, useEffect } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { HubView } from "@/lib/hub/view";
import { makeRoom } from "./helpers";

const routerPush = vi.fn();
const mockSend = vi.fn(async () => true);
let mockHub: HubView | null = null;
let mockError: { status: number; message: string; code?: string } | null = null;
let mockSeat: { token: string; playerId: string } | null = { token: "t1", playerId: "p1" };
const clearSeatSpy = vi.fn(() => {
  mockSeat = null;
});
const setSeatSpy = vi.fn((_code: string, s: { token: string; playerId: string }) => {
  mockSeat = s;
});

vi.mock("next/navigation", () => ({
  useParams: () => ({ code: "ROOM" }),
  useRouter: () => ({ push: routerPush, replace: vi.fn() }),
}));

vi.mock("@/lib/client/useRoom", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/client/useRoom")>();
  return {
    ...actual,
    useRoom: () => ({
      view: mockHub,
      error: mockError,
      actionError: null,
      clearActionError: vi.fn(),
      offline: false,
      send: mockSend,
      refresh: vi.fn(),
      serverNow: () => Date.now(),
      joinOrigin: "https://test",
    }),
    useCountdown: () => null,
  };
});

vi.mock("@/lib/client/storage", () => ({
  seats: {
    get: () => mockSeat,
    set: (...args: [string, { token: string; playerId: string }]) => setSeatSpy(...args),
    clear: () => clearSeatSpy(),
  },
  profile: { get: () => null, set: vi.fn() },
  clientId: () => "test-client-id",
  useStored: <T,>(fn: () => T) => fn(),
}));

import PlayPage from "@/app/play/[code]/page";

let root: Root;
let container: HTMLDivElement;

beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
  mockHub = null;
  mockError = null;
  mockSeat = { token: "t1", playerId: "p1" };
  mockSend.mockReset().mockResolvedValue(true);
  routerPush.mockReset();
  clearSeatSpy.mockClear();
  setSeatSpy.mockClear();
});

afterEach(async () => {
  await act(async () => root.unmount());
  container.remove();
  vi.unstubAllGlobals();
});

describe("P0-7 client UI flows", () => {
  it("non-host can leave from ProfileSheet with confirmation, clearing seat and navigating to /join", async () => {
    const r = makeRoom(3);
    mockHub = r.view("p1");
    await act(async () => root.render(createElement(PlayPage)));

    const profileBtn = container.querySelector('button[aria-label="Change your name or icon"]') as HTMLButtonElement;
    await act(async () => profileBtn.click());

    const leaveBtn = [...container.querySelectorAll("button")].find((b) => b.textContent === "Leave room")!;
    expect(leaveBtn).toBeTruthy();
    await act(async () => leaveBtn.click());

    expect(container.textContent).toContain("Leave room ROOM?");
    expect(container.textContent).not.toContain("Host will pass");

    const confirmBtn = [...container.querySelectorAll("button")].find((b) => b.textContent === "Confirm leave")!;
    await act(async () => confirmBtn.click());

    expect(mockSend).toHaveBeenCalledWith({ type: "leave" });
    expect(clearSeatSpy).toHaveBeenCalledTimes(1);
    expect(routerPush).toHaveBeenCalledWith("/join");
  });

  it("host sees next host handoff notice when leaving from ProfileSheet or HostMenu", async () => {
    const r = makeRoom(3);
    mockSeat = { token: "t0", playerId: "p0" };
    mockHub = r.view("p0");
    await act(async () => root.render(createElement(PlayPage)));

    // Check HostMenu shows handoff notice and sends leave.
    const hostMenuBtn = container.querySelector('button[aria-label="Host menu"]') as HTMLButtonElement;
    await act(async () => hostMenuBtn.click());
    const leaveBtn = [...container.querySelectorAll("button")].find((b) => b.textContent?.includes("Leave room"))!;
    await act(async () => leaveBtn.click());
    expect(container.textContent).toContain("Host will pass to P1.");

    const confirmBtn = [...container.querySelectorAll("button")].find((b) => b.textContent === "Confirm leave")!;
    await act(async () => confirmBtn.click());
    expect(mockSend).toHaveBeenCalledWith({ type: "leave" });
    expect(clearSeatSpy).toHaveBeenCalledTimes(1);
    expect(routerPush).toHaveBeenCalledWith("/join");
  });

  it("shows a humane removed screen on 403 removed instead of clearing seat to 'join again with your name'", async () => {
    const r = makeRoom(3);
    mockHub = r.view("p1");
    mockError = { status: 403, message: "You were removed from this room.", code: "removed" };
    await act(async () => root.render(createElement(PlayPage)));

    expect(container.textContent).toContain("You were removed from this room");
    expect(container.textContent).not.toContain("join again with your name");
    expect(container.textContent).not.toContain("Join the room");
    expect(clearSeatSpy).not.toHaveBeenCalled();
    const link = container.querySelector('a[href="/join"]');
    expect(link).not.toBeNull();
  });

  it("transitions JoinForm to the removed screen when a kicked player tries to rejoin", async () => {
    mockSeat = null;
    const fetchMock = vi.fn(
      async () =>
        new Response(JSON.stringify({ error: "You were removed from this room.", code: "removed" }), {
          status: 403,
        }),
    );
    vi.stubGlobal("fetch", fetchMock);

    await act(async () => root.render(createElement(PlayPage)));
    const input = container.querySelector("input") as HTMLInputElement;
    expect(input).not.toBeNull();

    // Set player name and submit the join form.
    const setValue = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!;
    await act(async () => {
      setValue.call(input, "Sneaky");
      input.dispatchEvent(new Event("input", { bubbles: true }));
    });
    const form = container.querySelector("form")!;
    await act(async () => {
      form.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
    });

    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(JSON.parse(String(init.body))).toMatchObject({ name: "Sneaky", clientId: "test-client-id" });
    expect(container.textContent).toContain("You were removed from this room");
    expect(container.textContent).not.toContain("Join the room");
    expect(setSeatSpy).not.toHaveBeenCalled();
  });

  it("still recovers genuine 401 stale seats by clearing seat and prompting to rejoin", async () => {
    mockError = { status: 401, message: "You're not in this room." };
    await act(async () => root.render(createElement(PlayPage)));

    expect(clearSeatSpy).toHaveBeenCalledTimes(1);
    expect(container.textContent).toContain("Your old seat wasn't found, so join again with your name.");
  });
});

describe("P0-7 useRoom hook behavior", () => {
  it("accepts { view: null } from leave and transitions immediately to removed error on 403 removed", async () => {
    const { useRoom } = await vi.importActual<typeof import("@/lib/client/useRoom")>("@/lib/client/useRoom");
    const r = makeRoom(2);
    const snap = { ...r.view("p1"), code: "ROOM" };
    let mode: "ok" | "leave" | "removed" = "ok";
    const fetchMock = vi.fn(async (url: string) => {
      if (url === "/api/host-origin") return new Response(JSON.stringify({ origin: "https://test" }), { status: 200 });
      if (url.endsWith("/action") && mode === "leave") return new Response(JSON.stringify({ view: null }), { status: 200 });
      if (url.endsWith("/action") && mode === "removed") {
        return new Response(JSON.stringify({ error: "You were removed from this room.", code: "removed" }), { status: 403 });
      }
      return new Response(JSON.stringify({ view: snap }), { status: 200 });
    });
    vi.stubGlobal("fetch", fetchMock);

    let latest!: ReturnType<typeof useRoom>;
    function Probe() {
      const state = useRoom("ROOM", "t1");
      useEffect(() => {
        latest = state;
      }, [state]);
      return null;
    }

    await act(async () => root.render(createElement(Probe)));
    expect(latest.view?.code).toBe("ROOM");

    mode = "leave";
    let ok = false;
    await act(async () => {
      ok = await latest.send({ type: "leave" });
    });
    expect(ok).toBe(true);
    expect(latest.actionError).toBeNull();

    mode = "removed";
    await act(async () => {
      ok = await latest.send({ type: "rename", name: "X" });
    });
    expect(ok).toBe(false);
    expect(latest.error).toEqual({ status: 403, message: "You were removed from this room.", code: "removed" });
  });
});
