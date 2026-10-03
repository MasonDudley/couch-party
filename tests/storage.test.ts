import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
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
});
