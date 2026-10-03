// Test helpers: a hub room with N players and a controllable clock.
import { addPlayer, applyHubAction, createHubState, maintainHub } from "@/lib/hub/engine";
import { buildHubView } from "@/lib/hub/view";
import type { HubState, Presence } from "@/lib/hub/types";

export interface TestRoom {
  hub: HubState;
  clock: { now: number };
  present(except?: string[]): Presence;
  act(who: string, action: unknown, presence?: Presence): void;
  game(who: string, action: unknown, presence?: Presence): void;
  /** Current game state (typed by the caller). */
  state<T>(): T;
  view(who: string | "display"): ReturnType<typeof buildHubView>;
  /** Advance time; everyone except `away` counts as connected at the new time. */
  tick(ms: number, away?: string[]): void;
}

export function makeRoom(players = 4, setup?: (hub: HubState) => void): TestRoom {
  const clock = { now: 1_000_000 };
  const hub = createHubState({ code: "TEST", displayTokenHash: "d", houseKeyHash: "h", houseCount: 0, now: clock.now });
  for (let i = 0; i < players; i++) {
    addPlayer(hub, { id: `p${i}`, name: `P${i}`, avatar: "🙂", color: "#ffffff", tokenHash: `t${i}` }, clock.now + i);
  }
  setup?.(hub);
  const present = (except: string[] = []): Presence =>
    Object.fromEntries(hub.players.filter((p) => !except.includes(p.id)).map((p) => [p.id, clock.now]));
  const room: TestRoom = {
    hub,
    clock,
    present,
    act: (who, action, presence = present()) => {
      applyHubAction(hub, { kind: "player", id: who }, action, { now: clock.now, presence });
      maintainHub(hub, presence, clock.now);
    },
    game: (who, action, presence) => room.act(who, { type: "game", action }, presence),
    state: <T,>() => hub.game!.state as T,
    view: (who) =>
      buildHubView(hub, who === "display" ? { kind: "display" } : { kind: "player", id: who }, present(), clock.now, 1),
    tick: (ms, away = []) => {
      clock.now += ms;
      maintainHub(hub, present(away), clock.now);
    },
  };
  return room;
}
