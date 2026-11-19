import { describe, expect, it } from "vitest";
import { makeRoom, type TestRoom } from "./helpers";
import { plurality, type State, type MafiaView } from "@/games/mafia/module";
const st = (r: TestRoom) => r.state<State>();
const act = (r: TestRoom, id: string, a: object) =>
  r.game(id, { ...a, phaseId: st(r).phaseId });
function room(n = 5) {
  const r = makeRoom(n, (h) => (h.selectedGame = "mafia"));
  r.act("p0", { type: "startGame" });
  return r;
}
function fixed(r: TestRoom) {
  st(r).roles = {
    p0: "villager",
    p1: "mafia",
    p2: "doctor",
    p3: "detective",
    p4: "villager",
  };
}
const advance = (r: TestRoom) => act(r, "p0", { type: "advance" });
describe("Mafia", () => {
  it("deals balanced roles and never exposes private roles, targets, or detective information", () => {
    const r = room(8);
    expect(
      Object.values(st(r).roles).filter((x) => x === "mafia"),
    ).toHaveLength(2);
    expect((r.view("display").game!.view as MafiaView).publicRoles).toEqual({});
    expect((r.view("display").game!.view as MafiaView).me).toBeNull();
    for (const id of Object.keys(st(r).roles)) {
      const v = r.view(id).game!.view as MafiaView;
      expect(v.me!.role).toBe(st(r).roles[id]);
      if (v.me!.role !== "mafia") expect(v.me!.teammates).toEqual([]);
    }
    const r2 = room();
    fixed(r2);
    advance(r2);
    act(r2, "p1", { type: "nightAction", target: "p4" });
    act(r2, "p2", { type: "nightAction", target: "p4" });
    act(r2, "p3", { type: "nightAction", target: "p1" });
    advance(r2);
    const d = r2.view("p3").game!.view as MafiaView;
    expect(d.me!.intel).toEqual({ target: "p1", mafia: true });
    expect((r2.view("p2").game!.view as MafiaView).me!.intel).toBeNull();
    expect(
      (r2.view("display").game!.view as MafiaView).meta.doneIds,
    ).toBeNull();
  });
  it("doctor saves an attacked player; the town votes out Mafia and all town members win trophies", () => {
    const r = room();
    fixed(r);
    advance(r);
    act(r, "p1", { type: "nightAction", target: "p4" });
    act(r, "p2", { type: "nightAction", target: "p4" });
    advance(r);
    expect(st(r).eliminated).toBeNull();
    advance(r);
    advance(r);
    for (const id of ["p0", "p2", "p3", "p4"])
      act(r, id, { type: "vote", target: "p1" });
    advance(r);
    expect(st(r).phase).toBe("verdict");
    advance(r);
    expect(st(r).winner).toBe("town");
    expect(st(r).phase).toBe("recap");
    expect(r.hub.players.find((p) => p.id === "p1")!.trophies).toBe(0);
    expect(
      r.hub.players.filter((p) => p.id !== "p1").every((p) => p.trophies === 1),
    ).toBe(true);
    r.tick(100);
    expect(r.hub.players[0].trophies).toBe(1);
  });
  it("Mafia win at parity, dead players cannot act, and an early stop awards no trophies", () => {
    const r = room();
    fixed(r);
    st(r).alive = ["p0", "p1", "p4"];
    advance(r);
    act(r, "p1", { type: "nightAction", target: "p4" });
    advance(r);
    expect(() => act(r, "p4", { type: "nightAction" })).toThrow(/quietly/);
    advance(r);
    expect(st(r).winner).toBe("mafia");
    const early = room();
    early.act("p0", { type: "endGame" });
    expect(st(early).winner).toBeNull();
    expect(early.hub.players.every((p) => p.trophies === 0)).toBe(true);
  });
  it("ties spare everyone and night/day timers cannot strand the game", () => {
    expect(plurality({ a: "x", b: "y" })).toBeNull();
    expect(plurality({ a: "skip", b: "skip" })).toBeNull();
    const r = room();
    advance(r);
    r.tick(50000);
    expect(st(r).phase).toBe("dawn");
    advance(r);
    r.tick(100000);
    expect(st(r).phase).toBe("vote");
    r.tick(31000);
    expect(st(r).phase).toBe("verdict");
  });
  it("shows Mafia their teammates' night picks, and nobody else", () => {
    const r = room(8);
    const roles = st(r).roles;
    const [m1, m2] = Object.keys(roles).filter((id) => roles[id] === "mafia");
    const villager = Object.keys(roles).find((id) => roles[id] === "villager")!;
    advance(r);
    act(r, m1, { type: "nightAction", target: villager });
    const mine = (id: string) => (r.view(id).game!.view as MafiaView).me!;
    expect(mine(m2).teamPicks).toEqual({ [m1]: villager });
    expect(mine(m1).teamPicks).toEqual({});
    expect(mine(villager).teamPicks).toEqual({});
    expect(JSON.stringify(r.view("display"))).not.toContain(`"${m1}":"${villager}"`);
  });
  it("never exposes living roles or live teamPicks to dead players or spectators", () => {
    const r = room(8);
    const roles = st(r).roles;
    const [m1, m2] = Object.keys(roles).filter((id) => roles[id] === "mafia");
    const villager = Object.keys(roles).find((id) => roles[id] === "villager")!;
    // Add a mid-game spectator.
    r.hub.players.push({
      id: "spec",
      name: "Spec",
      avatar: "👀",
      color: "#ffffff",
      tokenHash: "spec",
      joinedAt: r.clock.now,
      trophies: 0,
    });
    // Eliminate m2 so m2 is dead while m1 is still alive.
    st(r).alive = st(r).alive.filter((id) => id !== m2);
    advance(r); // night 1
    act(r, m1, { type: "nightAction", target: villager });

    const deadMafiaView = r.view(m2).game!.view as MafiaView;
    const specView = r.view("spec").game!.view as MafiaView;
    expect(deadMafiaView.me!.alive).toBe(false);
    expect(deadMafiaView.me!.teammates).toEqual([]);
    expect(deadMafiaView.me!.teamPicks).toEqual({});
    expect(specView.me!.spectator).toBe(true);
    expect(specView.me!.role).toBeNull();
    expect(specView.me!.teammates).toEqual([]);
    expect(specView.me!.teamPicks).toEqual({});
    expect(specView.me!.intel).toBeNull();
    // Only eliminated players appear in publicRoles; living players' roles stay hidden.
    expect(specView.publicRoles).toEqual({ [m2]: "mafia" });
    expect(specView.publicRoles[m1]).toBeUndefined();
    expect(specView.publicRoles[villager]).toBeUndefined();
  });
  it("keeps the detective's past results", () => {
    const r = room();
    fixed(r);
    advance(r);
    act(r, "p3", { type: "nightAction", target: "p4" });
    advance(r); // dawn
    advance(r); // discuss
    advance(r); // vote
    advance(r); // verdict: nobody voted
    advance(r); // night 2
    act(r, "p3", { type: "nightAction", target: "p1" });
    advance(r);
    const me = (r.view("p3").game!.view as MafiaView).me!;
    expect(me.intelHistory).toEqual([
      { day: 1, target: "p4", mafia: false },
      { day: 2, target: "p1", mafia: true },
    ]);
    expect((r.view("p2").game!.view as MafiaView).me!.intelHistory).toEqual([]);
  });
  it("withholds detective intel and history when the detective is killed on the night they investigate", () => {
    const r = room();
    fixed(r);
    advance(r); // night 1
    act(r, "p1", { type: "nightAction", target: "p3" }); // mafia kills detective
    act(r, "p3", { type: "nightAction", target: "p1" }); // detective investigates mafia
    advance(r); // dawn
    expect(st(r).eliminated).toBe("p3");
    const deadDet = (r.view("p3").game!.view as MafiaView).me!;
    expect(deadDet.alive).toBe(false);
    expect(deadDet.intel).toBeNull();
    expect(deadDet.intelHistory).toEqual([]);
  });
});
