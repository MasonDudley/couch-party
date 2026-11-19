import { describe, it, expect } from "vitest";
import { makeRoom, type TestRoom } from "./helpers";
import {
  COURSES,
  rack,
  simulateGolf,
  simulatePool,
  sampleShot,
  validCue,
  type Shot,
} from "@/games/sports/physics";
import {
  resolvePool,
  type PoolState,
  type PoolView,
} from "@/games/sports/pool";
import type { GolfState, GolfView } from "@/games/sports/golf";
const golf = (r: TestRoom) => r.state<GolfState>(),
  pool = (r: TestRoom) => r.state<PoolState>();
const act = (r: TestRoom, id: string, a: object) =>
  r.game(id, { ...a, phaseId: r.state<{ phaseId: number }>().phaseId });
function room(id: "pool" | "minigolf", count = 2, settings = {}) {
  const r = makeRoom(count, (h) => {
    h.selectedGame = id;
    h.gameSettings[id] =
      id === "minigolf"
        ? { holes: 3, seconds: 120, autoNext: false, ...settings }
        : { racks: 1, seconds: 45, ...settings };
  });
  r.act("p0", { type: "startGame" });
  r.tick(5000);
  return r;
}
const result = (patch: Partial<Shot>): Shot => ({
  id: 1,
  at: 0,
  duration: 1,
  frames: [],
  pocketed: [],
  first: 1,
  rails: [1],
  railAfterContact: true,
  water: false,
  holed: false,
  ...patch,
});
describe("Fixed-step physical simulation", () => {
  it("is deterministic, stops, preserves ball ids, and resolves a full-power break", () => {
    const balls = rack();
    const a = simulatePool(balls, 0, 100),
      b = simulatePool(balls, 0, 100);
    expect(a).toEqual(b);
    expect(a.first).toBe(1);
    expect(a.duration).toBeLessThanOrEqual(12);
    expect(new Set(a.frames.at(-1)!.balls.map((b) => b.id)).size).toBe(16);
    expect(balls).toEqual(rack());
    for (const frame of a.frames)
      for (const ball of frame.balls) {
        expect(Number.isFinite(ball.x + ball.y)).toBe(true);
        expect(ball.x).toBeGreaterThan(0);
        expect(ball.x).toBeLessThan(1000);
        expect(ball.y).toBeGreaterThan(0);
        expect(ball.y).toBeLessThan(500);
      }
    expect(a.rails.filter((n) => n !== 0).length).toBeGreaterThanOrEqual(4);
  });
  it("captures a corner pocket and a scratch, and validates cue placement", () => {
    const shot = simulatePool(
      [
        { id: 0, x: 100, y: 100, sunk: false },
        { id: 1, x: 350, y: 350, sunk: false },
      ],
      (-3 * Math.PI) / 4,
      30,
    );
    expect(shot.pocketed).toContain(0);
    expect(validCue({ x: 350, y: 350 }, shot.frames[0].balls)).toBe(false);
    expect(validCue({ x: 200, y: 200 }, shot.frames[0].balls)).toBe(true);
    expect(validCue({ x: NaN, y: 200 }, [])).toBe(false);
    expect(validCue({ x: 24, y: 24 }, [])).toBe(false);
  });
  it("holes an introductory putt and samples continuous motion", () => {
    const a = simulateGolf(COURSES[0].start, 0, 62, COURSES[0]);
    expect(a.holed).toBe(true);
    expect(a.frames.at(-1)!.balls[0].x).toBe(1150);
    const mid = sampleShot(a, a.duration / 2)[0];
    expect(mid.x).toBeGreaterThan(180);
    expect(mid.x).toBeLessThan(1150);
    expect(sampleShot(a, 99)[0].sunk).toBe(true);
  });
  it("bounces off barriers, slows in sand and returns water shots to the last position", () => {
    const plain = COURSES[0];
    const barrier = {
      ...plain,
      walls: [{ x: 400, y: 25, w: 35, h: 450 }],
      cup: { x: 800, y: 450 },
    };
    const bounce = simulateGolf(plain.start, 0, 60, barrier);
    expect(
      Math.max(...bounce.frames.map((f) => f.balls[0].x)),
    ).toBeLessThanOrEqual(390);
    const sand = simulateGolf(plain.start, 0, 48, {
      ...plain,
      cup: { x: 800, y: 450 },
      sand: [{ x: 150, y: 25, w: 650, h: 450 }],
    });
    expect(sand.frames.at(-1)!.balls[0].x).toBeLessThan(400);
    const water = simulateGolf(plain.start, 0, 48, {
      ...plain,
      water: [{ x: 400, y: 20, w: 100, h: 460 }],
    });
    expect(water.water).toBe(true);
    expect(water.frames.at(-1)!.balls[0]).toMatchObject(plain.start);
  });
  it("all nine courses have bounded, finite trajectories over varied shots", () => {
    expect(COURSES).toHaveLength(9);
    for (const c of COURSES)
      for (const angle of [0, Math.PI / 2, Math.PI, -Math.PI / 2]) {
        const a = simulateGolf(c.start, angle, 100, c, 1000000);
        expect(a.duration).toBeLessThanOrEqual(12.5);
        for (const f of a.frames)
          for (const b of f.balls) {
            expect(Number.isFinite(b.x + b.y)).toBe(true);
            expect(b.x).toBeGreaterThan(0);
            expect(b.x).toBeLessThan(c.w);
            expect(b.y).toBeGreaterThan(0);
            expect(b.y).toBeLessThan(c.h);
          }
      }
  });
});
describe("Mini golf course layouts", () => {
  it("are larger than the old 900×500 green and never let a ball through walls or out of bounds", () => {
    for (const c of COURSES) {
      expect(c.w * c.h).toBeGreaterThan(900 * 500);
      const blocks = c.walls.concat(c.outside);
      for (let k = 0; k < 48; k++) {
        const angle = (k / 48) * Math.PI * 2 - Math.PI,
          shot = simulateGolf(c.start, angle, 30 + (k % 8) * 10, c, k * 997);
        for (const f of shot.frames) {
          const b = f.balls[0];
          expect(
            blocks.some(
              (r) =>
                b.x > r.x + 2 &&
                b.x < r.x + r.w - 2 &&
                b.y > r.y + 2 &&
                b.y < r.y + r.h - 2,
            ),
            c.name,
          ).toBe(false);
          expect(b.x).toBeGreaterThanOrEqual(25);
          expect(b.x).toBeLessThanOrEqual(c.w - 25);
          expect(b.y).toBeGreaterThanOrEqual(25);
          expect(b.y).toBeLessThanOrEqual(c.h - 25);
        }
      }
    }
  });
});
describe("Mini golf game rules", () => {
  it("uses equal courses, validates shot power and stroke ids, and waits for animations before reveal", () => {
    const r = room("minigolf");
    const s = golf(r);
    expect(s.phase).toBe("play");
    expect((r.view("display").game!.view as GolfView).course).toEqual(
      (r.view("p1").game!.view as GolfView).course,
    );
    expect(() =>
      act(r, "p0", { type: "shoot", angle: 0, power: 101, stroke: 0 }),
    ).toThrow(/power/);
    act(r, "p0", { type: "shoot", angle: 0, power: 62, stroke: 0 });
    expect(s.players.p0.done).toBe(true);
    expect(() =>
      act(r, "p0", { type: "shoot", angle: 0, power: 62, stroke: 0 }),
    ).toThrow(/finished/);
    act(r, "p1", { type: "shoot", angle: 0, power: 62, stroke: 0 });
    expect(s.phase).toBe("play");
    r.tick(13000);
    expect(s.phase).toBe("reveal");
    expect(s.players.p0.total).toBe(1);
    expect(s.players.p1.total).toBe(1);
  });
  it("freezes rolling balls on pause and rejects expired or duplicate shots", () => {
    const r = room("minigolf");
    act(r, "p0", { type: "shoot", angle: 1, power: 10, stroke: 0 });
    const s = golf(r),
      until = s.players.p0.until,
      at = s.players.p0.shot!.at;
    act(r, "p0", { type: "pause" });
    r.tick(5000);
    expect(() =>
      act(r, "p1", { type: "shoot", angle: 0, power: 62, stroke: 0 }),
    ).toThrow(/playing/);
    act(r, "p0", { type: "resume" });
    expect(s.players.p0.until).toBe(until + 5000);
    expect(s.players.p0.shot!.at).toBe(at + 5000);
    r.tick(13000);
    expect(() =>
      act(r, "p0", { type: "shoot", angle: 0, power: 62, stroke: 0 }),
    ).toThrow(/already/);
    r.clock.now = s.timer.endsAt!;
    expect(() =>
      act(r, "p1", { type: "shoot", angle: 0, power: 62, stroke: 0 }),
    ).toThrow(/Time is up/);
    r.tick(0);
    expect(s.phase).toBe("reveal");
    expect(s.players.p1.history).toEqual([12]);
  });
  it("completes three holes, cumulative lower strokes win, and awards tied trophies once", () => {
    const r = room("minigolf");
    for (let hole = 1; hole <= 3; hole++) {
      golf(r).players.p0.strokes = hole;
      golf(r).players.p0.done = true;
      golf(r).players.p1.strokes = hole;
      golf(r).players.p1.done = true;
      r.tick(0);
      expect(golf(r).phase).toBe("reveal");
      act(r, "p0", { type: "advance" });
      if (hole < 3) r.tick(5000);
    }
    expect(golf(r).phase).toBe("recap");
    expect(golf(r).players.p0.total).toBe(6);
    expect(r.hub.players.map((p) => p.trophies)).toEqual([1, 1]);
    r.tick(10000);
    expect(r.hub.players.map((p) => p.trophies)).toEqual([1, 1]);
  });
  it("penalizes water and hole limits; late joins wait for the next hole", () => {
    const r = room("minigolf");
    const s = golf(r);
    s.hole = 3;
    s.players.p0.ball = { x: 390, y: 100 };
    act(r, "p0", { type: "shoot", angle: 0, power: 40, stroke: 0 });
    expect(s.players.p0.strokes).toBe(2);
    expect(s.players.p0.shot!.water).toBe(true);
    r.hub.players.push({ ...r.hub.players[1], id: "late", name: "Late" });
    expect(() =>
      act(r, "late", { type: "shoot", angle: 0, power: 62, stroke: 0 }),
    ).toThrow(/next hole/);
  });
});
describe("Pool rules and multiplayer turns", () => {
  it("splits larger rooms into rotating teams, rejects other players and duplicate shots", () => {
    const r = room("pool", 4),
      s = pool(r);
    expect(s.teams).toEqual([
      ["p0", "p2"],
      ["p1", "p3"],
    ]);
    expect(s.shooter).toBe("p0");
    expect(() => act(r, "p1", { type: "shoot", angle: 0, power: 100 })).toThrow(
      /another/,
    );
    const phase = s.phaseId;
    act(r, "p0", { type: "shoot", angle: 0, power: 100 });
    expect(s.phase).toBe("rolling");
    expect(() =>
      r.game("p0", { type: "shoot", angle: 0, power: 100, phaseId: phase }),
    ).toThrow(/moved on/);
    r.tick(14000);
    expect(s.phase).toBe("turn");
    const previous = s.team;
    act(r, "p0", { type: "advance" });
    expect(s.team).toBe(1 - previous);
    expect(s.shooter).toBe(s.teams[s.team][s.cursors[s.team] % 2]);
    expect(s.ballInHand).toBe(true);
    expect(() =>
      act(r, s.shooter, { type: "shoot", angle: 0, power: 40 }),
    ).toThrow(/Place/);
    act(r, s.shooter, { type: "place", x: 200, y: 200 });
    expect(s.ballInHand).toBe(false);
  });
  it("hands the break to a teammate if the shooter is removed during the countdown", () => {
    const r = makeRoom(4, (h) => {
      h.selectedGame = "pool";
    });
    r.act("p0", { type: "startGame" });
    const s = pool(r);
    expect(s.phase).toBe("ready");
    expect(s.shooter).toBe("p0");
    r.act("p0", { type: "passHost", playerId: "p1" });
    r.act("p1", { type: "removePlayer", playerId: "p0" });
    expect(s.shooter).toBe("p2");
    r.tick(5000);
    expect(s.phase).toBe("turn");
    act(r, "p2", { type: "shoot", angle: 0, power: 100 });
    expect(s.phase).toBe("rolling");
  });
  it("handles scratch, no contact, wrong group, legal pockets and eight-ball wins/losses", () => {
    const r = room("pool"),
      s = pool(r);
    s.breaking = false;
    expect(resolvePool(s, result({ first: null })).foul).toMatch(/No object/);
    expect(resolvePool(s, result({ pocketed: [0] })).foul).toMatch(/scratched/);
    s.groups = ["solids", "stripes"];
    expect(resolvePool(s, result({ first: 9 })).foul).toMatch(/Wrong/);
    expect(resolvePool(s, result({ pocketed: [1] })).keep).toBe(true);
    expect(resolvePool(s, result({ pocketed: [8] })).winner).toBe(1);
    for (const b of s.balls) if (b.id > 0 && b.id < 8) b.sunk = true;
    expect(resolvePool(s, result({ first: 8, pocketed: [8] })).winner).toBe(0);
    expect(resolvePool(s, result({ first: 8, pocketed: [0, 8] })).winner).toBe(
      1,
    );
    expect(resolvePool(s, result({ first: 9, pocketed: [8] })).winner).toBe(1);
  });
  it("assigns groups only after a legal post-break pocket and requires a cushion", () => {
    const r = room("pool"),
      s = pool(r);
    expect(resolvePool(s, result({ pocketed: [2] })).keep).toBe(true);
    expect(s.groups).toEqual([null, null]);
    s.breaking = false;
    resolvePool(s, result({ pocketed: [10], first: 10 }));
    expect(s.groups).toEqual(["stripes", "solids"]);
    expect(
      resolvePool(s, result({ first: 10, rails: [], railAfterContact: false }))
        .foul,
    ).toMatch(/cushion/);
  });
  it("gives ball in hand on clock expiry, and pauses rolling replay clocks", () => {
    const r = room("pool"),
      s = pool(r);
    act(r, "p0", { type: "shoot", angle: 0, power: 100 });
    const at = s.shot!.at;
    act(r, "p0", { type: "pause" });
    r.tick(5000);
    expect(s.phase).toBe("rolling");
    act(r, "p0", { type: "resume" });
    expect(s.shot!.at).toBe(at + 5000);
    r.tick(14000);
    r.tick(45000);
    expect(s.ballInHand).toBe(true);
    expect(s.phase).toBe("turn");
  });
  it("settles a team victory once and completes best-of-three racks", () => {
    const r = room("pool", 4, { racks: 3 }),
      s = pool(r);
    for (let rack = 1; rack <= 2; rack++) {
      s.phase = "rolling";
      s.pending = { foul: null, keep: false, winner: 0 };
      s.timer = startTimerForTest(r);
      r.tick(1);
      if (rack === 1) {
        expect(s.phase).toBe("rack");
        act(r, "p0", { type: "advance" });
        r.tick(5000);
      }
    }
    expect(s.phase).toBe("recap");
    expect(s.winner).toBe(0);
    expect(r.hub.players.map((p) => p.trophies)).toEqual([1, 0, 1, 0]);
    r.tick(5000);
    expect(r.hub.players.map((p) => p.trophies)).toEqual([1, 0, 1, 0]);
  });
  it("ends a failed solo eight-ball rack without assigning a nonexistent opponent", () => {
    const r = room("pool", 1),
      s = pool(r);
    s.phase = "rolling";
    s.pending = { foul: null, keep: false, winner: -1 };
    s.timer = startTimerForTest(r);
    r.tick(1);
    expect(s.phase).toBe("recap");
    expect(s.wins).toEqual([0, 0]);
    expect(r.hub.players[0].trophies).toBe(0);
  });
  it("enrolls late joiners into the smaller team on startRack in 3-rack matches without affecting solo practice", () => {
    const r = room("pool", 2, { racks: 3 }),
      s = pool(r);
    expect(s.teams).toEqual([["p0"], ["p1"]]);
    // Two late joiners arrive during rack 1.
    r.hub.players.push(
      { ...r.hub.players[1], id: "p2", name: "Player 3" },
      { ...r.hub.players[1], id: "p3", name: "Player 4" },
    );
    expect((r.view("p2").game!.view as PoolView).me).toBe(-1);
    expect((r.view("p3").game!.view as PoolView).me).toBe(-1);

    // Finish rack 1 -> host starts rack 2 -> late joiners balance across both teams.
    s.phase = "rolling";
    s.pending = { foul: null, keep: false, winner: 0 };
    s.timer = startTimerForTest(r);
    r.tick(1);
    expect(s.phase).toBe("rack");
    act(r, "p0", { type: "advance" });
    expect(s.rack).toBe(2);
    expect(s.teams).toEqual([
      ["p0", "p2"],
      ["p1", "p3"],
    ]);
    expect((r.view("p2").game!.view as PoolView).me).toBe(0);
    expect((r.view("p3").game!.view as PoolView).me).toBe(1);

    // Solo practice must not enroll late joiners into a second team.
    const solo = room("pool", 1, { racks: 3 }),
      ss = pool(solo);
    solo.hub.players.push({ ...solo.hub.players[0], id: "late", name: "Late" });
    ss.phase = "rolling";
    ss.pending = { foul: null, keep: false, winner: 0 };
    ss.timer = startTimerForTest(solo);
    solo.tick(1);
    expect(ss.phase).toBe("rack");
    act(solo, "p0", { type: "advance" });
    expect(ss.practice).toBe(true);
    expect(ss.teams).toEqual([["p0"], []]);
    expect((solo.view("late").game!.view as PoolView).me).toBe(-1);
  });
});
function startTimerForTest(r: TestRoom) {
  return { endsAt: r.clock.now + 1, pausedMs: null, total: 1 };
}

describe("Course playability", () => {
  it("can finish all nine original holes with the public-course bot planner", async () => {
    const { planGolf } = await import("../scripts/golf-ai.mjs");
    for (const course of COURSES) {
      let ball = { ...course.start },
        at = 1000000,
        holed = false;
      for (let stroke = 0; stroke < 12; stroke++) {
        const aim = planGolf(ball, course, at);
        const shot = simulateGolf(ball, aim.angle, aim.power, course, at);
        ball = shot.frames.at(-1)!.balls[0];
        at += shot.duration * 1000 + 700;
        if (shot.holed) {
          holed = true;
          break;
        }
      }
      expect(holed, course.name).toBe(true);
    }
  }, 30000);
});

describe("Sports pause retries", () => {
  it.each(["pool", "minigolf"] as const)("keeps %s animation clocks frozen when pause is retried", id => {
    const r=room(id); act(r,"p0",{type:"shoot",angle:0,power:100,stroke:0});
    const s=r.state<{pausedAt:number|null;timer:{pausedMs:number|null}}>();
    act(r,"p0",{type:"pause"}); const frozen=s.pausedAt;
    r.tick(2000); act(r,"p0",{type:"pause"});
    expect(s.pausedAt).toBe(frozen);
    expect((r.view("display").game!.view as GolfView).now).toBe(frozen);
  });
});

describe("Replay payloads and idle tables", () => {
  it("drops pool replay frames from views once the replay is over", () => {
    const r = room("pool"),
      s = pool(r);
    act(r, "p0", { type: "shoot", angle: 0, power: 100 });
    const frames = s.shot!.frames.length;
    expect((r.view("p1").game!.view as PoolView).shot!.frames).toHaveLength(frames);
    r.tick(s.shot!.duration * 1000 + 2000);
    expect((r.view("p1").game!.view as PoolView).shot!.frames).toEqual([]);
    expect(s.shot!.frames).toHaveLength(frames); // the stored shot is untouched
  });
  it("drops golf replay frames from views once the ball has stopped", () => {
    const r = room("minigolf");
    act(r, "p0", { type: "shoot", angle: 0, power: 30, stroke: 0 });
    const shot = golf(r).players.p0.shot!;
    expect((r.view("p1").game!.view as GolfView).players.p0.shot!.frames.length).toBeGreaterThan(0);
    r.tick(shot.duration * 1000 + 2000);
    const view = r.view("p0").game!.view as GolfView;
    expect(view.players.p0.shot!.frames).toEqual([]);
    expect(view.me!.shot!.frames).toEqual([]);
  });
  it("doesn't pass turns around an empty table", () => {
    const r = room("pool");
    const phaseId = pool(r).phaseId;
    r.tick(10 * 60_000, ["p0", "p1"]);
    expect(pool(r).phaseId).toBe(phaseId);
  });
});
