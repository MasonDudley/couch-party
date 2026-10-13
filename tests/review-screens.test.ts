// @vitest-environment happy-dom
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { SwayPhone } from "@/games/sway/Phone";
import { DoodleTv } from "@/games/doodle/screens";
import type { SwayView } from "@/games/sway/view";
import type { SwayState } from "@/games/sway/types";
import type { DoodleView, State as DoodleState } from "@/games/doodle/module";
import { makeRoom, type TestRoom } from "./helpers";

let root: Root, container: HTMLDivElement;
beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  container = document.createElement("div"); document.body.append(container); root = createRoot(container);
});
afterEach(async () => {
  await act(async () => root.unmount()); container.remove(); vi.unstubAllGlobals();
});
function game(r: TestRoom, who: string, action: object) {
  r.game(who, { ...action, phaseId: r.state<{ phaseId: number }>().phaseId });
}
function keepRoom(authorReveal: "each" | "end" | "never", threshold = "majority") {
  const r = makeRoom(3, (hub) => {
    hub.gameSettings.sway = { mode: "crowd", authorReveal, keepThreshold: threshold, crowd: { pool: "custom" } };
  });
  r.act("p0", { type: "startGame" });
  game(r, "p1", { type: "submit", id: "private", card: { format: "position", text: "A room-made card" } });
  game(r, "p0", { type: "beginReview" }); game(r, "p0", { type: "review", id: "private", status: "approved" });
  game(r, "p0", { type: "finishReview" });
  for (const id of ["p0", "p1", "p2"]) game(r, id, { type: "vote", side: "A" });
  game(r, "p0", { type: "advance" }); game(r, "p0", { type: "advance" });
  for (const id of ["p0", "p1", "p2"]) game(r, id, { type: "vote", side: "A" });
  game(r, "p0", { type: "advance" });
  return r;
}
async function renderPhone(r: TestRoom, who: string, sendGame: (action: unknown) => Promise<boolean>, legacyAuthor = false) {
  const hub = r.view(who), view = hub.game!.view as SwayView;
  const gameView = legacyAuthor ? { ...view, me: { ...view.me!, isAuthor: true } } : view;
  await act(async () => root.render(createElement(SwayPhone, { hub, game: gameView, sendGame, seconds: 20 })));
  return view;
}
const buttons = () => [...container.querySelectorAll("button")];

describe("Cross-review phone voting", () => {
  it("1: a never-revealed author can click Keep, and all phone votes resolve before the timer", async () => {
    const r = keepRoom("never"), s = r.state<SwayState>();
    const author = s.round!.card.authorId!, sends = vi.fn(async (action: unknown) => { r.game(author, action); return true; });
    const view = await renderPhone(r, author, sends);
    expect(view.me!.isAuthor).toBe(false);
    expect(container.textContent).not.toContain("This one's yours!");
    expect(buttons().map((b) => b.textContent)).toEqual(["💎 Keep", "👋 Pass"]);
    await act(async () => buttons().find((b) => b.textContent === "💎 Keep")!.click());
    expect(sends).toHaveBeenCalledWith({ type: "keepVote", keep: true });
    expect(s.round!.keep!.votes[author]).toBe(true);
    for (const id of s.round!.keep!.eligible.filter((id) => id !== author)) {
      await renderPhone(r, id, async (action) => { r.game(id, action); return true; });
      await act(async () => buttons().find((b) => b.textContent === "💎 Keep")!.click());
    }
    expect(s.round!.keep!.resolved).toBe(true); expect(s.round!.keep!.kept).toBe(true);
    expect(s.timer.endsAt).toBeNull();
    await renderPhone(r, author, sends);
    expect(container.textContent).toContain("Kept for the house deck!");
  });
  it("1: Pass works for the hidden author even if a stale view still marks isAuthor", async () => {
    const r = keepRoom("never"), s = r.state<SwayState>(), author = s.round!.card.authorId!;
    const send = vi.fn(async (action: unknown) => { r.game(author, action); return true; });
    await renderPhone(r, author, send, true);
    expect(container.textContent).not.toContain("This one's yours!");
    await act(async () => buttons().find((b) => b.textContent === "👋 Pass")!.click());
    expect(s.round!.keep!.votes[author]).toBe(false);
  });
  it.each(["each", "end"] as const)("1: %s mode still excludes authors from their own keep vote", async (reveal) => {
    const r = keepRoom(reveal), s = r.state<SwayState>(), author = s.round!.card.authorId!;
    const send = vi.fn(async () => true);
    await renderPhone(r, author, send);
    expect(container.textContent).toContain("This one's yours!");
    expect(buttons()).toHaveLength(0);
    expect(() => game(r, author, { type: "keepVote", keep: true })).toThrow(/own card/);
  });
});

describe("Cross-review Doodle captions", () => {
  it("3: replay captions a removed-player pass as a departure, not the original prompt", async () => {
    const r = makeRoom(4, (hub) => { hub.selectedGame = "doodle"; }); r.act("p0", { type: "startGame" });
    const s = r.state<DoodleState>(), gone = s.players.find((id) => id !== "p0")!;
    const assignedChain = s.players.indexOf(gone);
    r.act("p0", { type: "removePlayer", playerId: gone });
    game(r, "p0", { type: "advance" });
    r.act("p0", { type: "endGame" }); s.phase = "replay"; s.replayChain = assignedChain; s.replayEntry = 1;
    const hub = r.view("display"), view = hub.game!.view as DoodleView;
    await act(async () => root.render(createElement(DoodleTv, { hub, game: view, seconds: 0, paused: false })));
    expect(container.textContent).toContain("A player left the room");
    expect(container.querySelector(".anim-pop")!.textContent).not.toContain("The original prompt");
    expect(container.querySelector("aside")!.textContent).toContain("The original prompt");
    s.replayEntry = 0;
    const original = r.view("display");
    await act(async () => root.render(createElement(DoodleTv, { hub: original, game: original.game!.view as DoodleView, seconds: 0, paused: false })));
    expect(container.textContent).toContain("The original prompt");
  });
});
