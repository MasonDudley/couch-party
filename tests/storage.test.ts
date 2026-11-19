import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  clientId,
  displays,
  houseKey,
  lastDisplay,
  profile,
  readHouseKey,
  seats,
} from "@/lib/client/storage";
let data: Map<string, string>;
beforeEach(() => {
  data = new Map();
  vi.stubGlobal("localStorage", {
    getItem: (k: string) => data.get(k) ?? null,
    setItem: (k: string, v: string) => data.set(k, v),
    removeItem: (k: string) => data.delete(k),
  });
  vi.stubGlobal("window", { dispatchEvent: vi.fn() });
});
afterEach(() => vi.unstubAllGlobals());
describe("Couch Party storage migration", () => {
  it("preserves legacy seats, displays, profiles, and house deck secrets", () => {
    const seat = { token: "saved-seat", playerId: "p1" };
    data.set("dp.seat.TEST", JSON.stringify(seat));
    data.set("dp.display.TEST", JSON.stringify("tv-token"));
    data.set("dp.lastDisplay", JSON.stringify("TEST"));
    data.set("dp.houseKey", JSON.stringify("existing-deck"));
    data.set(
      "dp.profile",
      JSON.stringify({ name: "Mason", avatar: "🦩", color: "#ffb020" }),
    );
    expect(seats.get("TEST")).toEqual(seat);
    expect(displays.get("TEST")).toBe("tv-token");
    expect(lastDisplay.get()).toBe("TEST");
    expect(profile.get()?.name).toBe("Mason");
    expect(readHouseKey()).toBe("existing-deck");
    expect(houseKey()).toBe("existing-deck");
    seats.set("TEST", { token: "new-seat", playerId: "p2" });
    expect(seats.get("TEST")?.token).toBe("new-seat");
    expect(data.has("cp.seat.TEST")).toBe(true);
  });
  it("clears both generations of a seat so an old token cannot reappear", () => {
    data.set("dp.seat.TEST", JSON.stringify({ token: "old", playerId: "p1" }));
    seats.set("TEST", { token: "new", playerId: "p2" });
    seats.clear("TEST");
    expect(seats.get("TEST")).toBeNull();
  });

  it("falls back to in-memory storage when localStorage throws", () => {
    const blocked = () => {
      throw new Error("SecurityError: storage blocked");
    };
    vi.stubGlobal("localStorage", {
      getItem: blocked,
      setItem: blocked,
      removeItem: blocked,
    });
    seats.set("PRIV", { token: "mem-seat", playerId: "p9" });
    displays.set("PRIV", "mem-display");
    lastDisplay.set("PRIV");
    expect(seats.get("PRIV")).toEqual({ token: "mem-seat", playerId: "p9" });
    expect(displays.get("PRIV")).toBe("mem-display");
    expect(lastDisplay.get()).toBe("PRIV");
    seats.clear("PRIV");
    lastDisplay.clear();
    expect(seats.get("PRIV")).toBeNull();
    expect(lastDisplay.get()).toBeNull();
  });

  it("falls back to in-memory storage when localStorage silently drops writes", () => {
    vi.stubGlobal("localStorage", {
      getItem: () => null,
      setItem: () => {},
      removeItem: () => {},
    });
    seats.set("DROP", { token: "mem-seat-2", playerId: "p10" });
    expect(seats.get("DROP")).toEqual({ token: "mem-seat-2", playerId: "p10" });
    seats.clear("DROP");
    expect(seats.get("DROP")).toBeNull();
  });

  it("generates a stable clientId across calls and when localStorage is blocked", () => {
    const first = clientId();
    expect(first.length).toBeGreaterThan(10);
    expect(clientId()).toBe(first);
    const blocked = () => {
      throw new Error("SecurityError: storage blocked");
    };
    vi.stubGlobal("localStorage", {
      getItem: blocked,
      setItem: blocked,
      removeItem: blocked,
    });
    const mem = clientId();
    expect(mem.length).toBeGreaterThan(10);
    expect(clientId()).toBe(mem);
  });
});
