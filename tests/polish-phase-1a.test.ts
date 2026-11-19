import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
vi.mock("next/server", () => ({ after: () => {} }));
import { GAMES, GAME_INFO } from "@/games/catalog";
import { createHubState } from "@/lib/hub/engine";
import { buildHubView } from "@/lib/hub/view";
import { createRoom, getView, hostHouseDeck, joinRoom } from "@/lib/server/rooms";
import { resetMemoryStore } from "@/lib/server/store";
import { POST as createRoomRoute } from "@/app/api/rooms/route";

const env = { ...process.env };
beforeEach(() => {
  for (const k of ["SUPABASE_URL", "NEXT_PUBLIC_SUPABASE_URL", "SUPABASE_SERVICE_ROLE_KEY"]) delete process.env[k];
  resetMemoryStore();
});
afterEach(() => {
  process.env = { ...env };
  vi.restoreAllMocks();
});

describe("Phase 1A server & catalog invariants", () => {
  it("G3: noTv rooms created with houseKey expose hasHouseDeck=true and allow hostHouseDeck access", async () => {
    const res = await createRoomRoute(
      new Request("https://test/api/rooms", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ noTv: true, houseKey: "test-house-key-1234567890" }),
      }),
    );
    expect(res.status).toBe(200);
    const created = (await res.json()) as { code: string; displayToken: string };

    const host = await joinRoom(created.code, { name: "Host", avatar: "🦊", color: "#ffb020" });
    const view = await getView(created.code, host.token);
    expect(view.noTv).toBe(true);
    expect(view.hasHouseDeck).toBe(true);
    expect(view.houseCount).toBe(0);

    const deck = await hostHouseDeck(created.code, host.token);
    expect(deck.keyHash).toBeTruthy();
  });

  it("G3: legacy noTv rooms without houseKey expose hasHouseDeck=false and reject hostHouseDeck with 404", async () => {
    const created = await createRoom({ ip: "phase1a-legacy", houseKey: null, noTv: true });
    const host = await joinRoom(created.code, { name: "Host", avatar: "🦊", color: "#ffb020" });
    const view = await getView(created.code, host.token);
    expect(view.noTv).toBe(true);
    expect(view.hasHouseDeck).toBe(false);

    await expect(hostHouseDeck(created.code, host.token)).rejects.toMatchObject({ status: 404 });

    // Also verify buildHubView directly for both cases.
    const withKey = createHubState({
      code: "WITH",
      displayTokenHash: "d",
      houseKeyHash: "h",
      houseCount: 2,
      now: 1,
      noTv: true,
    });
    const withoutKey = createHubState({
      code: "NONE",
      displayTokenHash: "d",
      houseKeyHash: null,
      houseCount: 0,
      now: 1,
      noTv: true,
    });
    expect(buildHubView(withKey, { kind: "display" }, {}, 1, 1).hasHouseDeck).toBe(true);
    expect(buildHubView(withoutKey, { kind: "display" }, {}, 1, 1).hasHouseDeck).toBe(false);
  });

  it("Gap 3.6: marks sway, mafia, and twotruths (and only those games) as voiceRecommended", () => {
    const voiceIds = GAMES.filter((g) => g.voiceRecommended).map((g) => g.id).sort();
    expect(voiceIds).toEqual(["mafia", "sway", "twotruths"]);
    expect(GAME_INFO.sway.voiceRecommended).toBe(true);
    expect(GAME_INFO.mafia.voiceRecommended).toBe(true);
    expect(GAME_INFO.twotruths.voiceRecommended).toBe(true);
    expect(GAME_INFO.trivia.voiceRecommended).toBeUndefined();
    expect(GAME_INFO.doodle.voiceRecommended).toBeUndefined();
  });
});
