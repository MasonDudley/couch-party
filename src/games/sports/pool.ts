import "server-only";
import type { GameCtx, GameModule } from "@/lib/hub/module";
import {
  GameError,
  obj,
  pick,
  startTimer,
  noTimer,
  timerExpired,
  timerAction,
  shuffle,
  type Timer,
} from "@/lib/hub/kit";
import { rack, settledShot, simulatePool, validCue, type Ball, type Shot } from "./physics";
export interface PoolSettings {
  racks: number;
  seconds: number;
}
export interface PoolState {
  settings: PoolSettings;
  phase: "ready" | "turn" | "rolling" | "rack" | "recap";
  phaseId: number;
  timer: Timer;
  pausedAt: number | null;
  teams: string[][];
  practice: boolean;
  cursors: number[];
  team: number;
  shooter: string;
  balls: Ball[];
  groups: (null | "solids" | "stripes")[];
  ballInHand: boolean;
  breaking: boolean;
  shot: Shot | null;
  serial: number;
  message: string;
  wins: number[];
  rack: number;
  winner: number | null;
  rackWinner: number | null;
  pending: { foul: string | null; keep: boolean; winner: number | null } | null;
}
const defaults: PoolSettings = { racks: 1, seconds: 45 };
const group = (id: number) =>
  id > 0 && id < 8 ? "solids" : id > 8 ? "stripes" : null;
const remaining = (s: PoolState, team: number) =>
  s.balls.filter(
    (b) =>
      !b.sunk &&
      group(b.id) &&
      (s.practice || s.groups[team] === null || group(b.id) === s.groups[team]),
  ).length;
function stage(
  s: PoolState,
  phase: PoolState["phase"],
  seconds: number | null,
  ctx: GameCtx,
) {
  s.phase = phase;
  s.phaseId++;
  s.timer = seconds === null ? noTimer() : startTimer(seconds * 1000, ctx.now);
  s.pausedAt = null;
}
function shooter(s: PoolState, ctx: GameCtx) {
  const team = s.teams[s.team];
  for (let n = 0; n < team.length; n++) {
    const index = (s.cursors[s.team] + n) % team.length;
    if (ctx.connected(team[index])) {
      s.cursors[s.team] = index;
      s.shooter = team[index];
      return;
    }
  }
  s.shooter = team[s.cursors[s.team] % team.length] ?? "";
}
function startRack(s: PoolState, ctx: GameCtx) {
  if (s.rack >= 1 && !s.practice) {
    const seated = new Set([...s.teams[0], ...s.teams[1]]);
    for (const p of ctx.players) {
      if (seated.has(p.id)) continue;
      const target = s.teams[0].length <= s.teams[1].length ? 0 : 1;
      s.teams[target].push(p.id);
      seated.add(p.id);
    }
  }
  s.rack++;
  s.team = (s.rack - 1) % 2;
  if (!s.teams[s.team].length) s.team = 0;
  s.groups = [null, null];
  s.ballInHand = false;
  s.breaking = true;
  s.shot = null;
  s.pending = null;
  s.rackWinner = null;
  const order = shuffle(
    Array.from({ length: 15 }, (_, i) => i + 1),
    ctx.rand,
  );
  const eight = order.indexOf(8);
  [order[4], order[eight]] = [order[eight], order[4]];
  s.balls = rack(order);
  s.message = "Break the rack. The table starts open.";
  shooter(s, ctx);
  stage(s, "ready", 5, ctx);
}
function switchTurn(s: PoolState, ctx: GameCtx, keep: boolean) {
  if (!keep) {
    s.cursors[s.team]++;
    if (s.teams[1].length) s.team = 1 - s.team;
  }
  shooter(s, ctx);
  stage(s, "turn", s.settings.seconds, ctx);
}
function settle(s: PoolState, ctx: GameCtx) {
  const p = s.pending!;
  s.pending = null;
  if (p.winner === -1) {
    s.message = "Practice rack ended · The eight ball went down too early";
    stage(s, "recap", null, ctx);
    return;
  }
  if (p.winner !== null) {
    s.rackWinner = p.winner;
    s.wins[p.winner]++;
    if (s.wins[p.winner] > s.settings.racks / 2) {
      s.winner = p.winner;
      stage(s, "recap", null, ctx);
    } else stage(s, "rack", null, ctx);
    return;
  }
  s.breaking = false;
  s.ballInHand = !!p.foul;
  const cue = s.balls.find((b) => b.id === 0)!;
  if (cue.sunk) {
    cue.sunk = false;
    cue.x = 240;
    cue.y = 250;
  }
  switchTurn(s, ctx, p.keep && !p.foul);
}
export function resolvePool(s: PoolState, shot: Shot) {
  const scratch = shot.pocketed.includes(0),
    before = remaining(s, s.team),
    firstGroup = group(shot.first ?? 0);
  let foul: string | null = null;
  if (scratch) foul = "Cue ball scratched";
  else if (shot.first === null) foul = "No object ball contacted";
  else if (
    !s.breaking &&
    s.groups[s.team] &&
    before > 0 &&
    firstGroup !== s.groups[s.team]
  )
    foul = "Wrong group hit first";
  else if (!s.breaking && before === 0 && shot.first !== 8)
    foul = "Hit the eight ball first";
  else if (shot.first === 8 && before > 0) foul = "Eight ball hit too early";
  else if (!shot.pocketed.some((n) => n !== 0) && !shot.railAfterContact)
    foul = "No cushion after contact";
  else if (
    s.breaking &&
    !shot.pocketed.some((n) => n !== 0) &&
    shot.rails.filter((n) => n !== 0).length < 4
  )
    foul = "Break needs a pocket or four object balls at cushions";
  let winner: number | null = null;
  if (shot.pocketed.includes(8) && !s.breaking) {
    winner = !foul && before === 0 ? s.team : !s.practice ? 1 - s.team : -1;
  }
  if (!foul && !s.breaking && s.groups[s.team] === null && !s.practice) {
    const ball = shot.pocketed.find((n) => group(n));
    if (ball) {
      s.groups[s.team] = group(ball);
      s.groups[1 - s.team] =
        s.groups[s.team] === "solids" ? "stripes" : "solids";
    }
  }
  const keep =
    !foul &&
    shot.pocketed.some(
      (n) =>
        n !== 0 &&
        n !== 8 &&
        (s.breaking || s.practice || group(n) === s.groups[s.team]),
    );
  return { foul, keep, winner };
}
export const pool: GameModule<PoolState, PoolSettings> = {
  id: "pool",
  minPlayers: 1,
  defaultSettings: defaults,
  patchSettings(c, raw) {
    const a = { ...c, ...obj(raw) };
    return {
      racks: pick(Number(a.racks), [1, 3], 1),
      seconds: pick(Number(a.seconds), [30, 45, 60, 90], 45),
    };
  },
  start(settings, ctx) {
    const s: PoolState = {
      settings,
      phase: "ready",
      phaseId: 0,
      timer: noTimer(),
      pausedAt: null,
      teams: [
        ctx.players.filter((_, i) => i % 2 === 0).map((p) => p.id),
        ctx.players.filter((_, i) => i % 2 === 1).map((p) => p.id),
      ],
      practice: ctx.players.length === 1,
      cursors: [0, 0],
      team: 0,
      shooter: "",
      balls: [],
      groups: [null, null],
      ballInHand: false,
      breaking: true,
      shot: null,
      serial: 0,
      message: "",
      wins: [0, 0],
      rack: 0,
      winner: null,
      rackWinner: null,
      pending: null,
    };
    startRack(s, ctx);
    return s;
  },
  apply(s, actor, raw, ctx) {
    const a = obj(raw);
    if (Number(a.phaseId) !== s.phaseId)
      throw new GameError(
        "The table has moved on. Wait for your current turn.",
        409,
      );
    if (["pause", "resume", "addTime", "advance"].includes(String(a.type))) {
      if (!ctx.isHost(actor))
        throw new GameError("Only the host can do that.", 403);
      if (a.type === "advance") {
        if (s.phase === "ready" || s.phase === "rolling")
          throw new GameError("Let the countdown or shot finish.", 409);
        if (s.phase === "rack") startRack(s, ctx);
        else if (s.phase === "turn") {
          s.message = "Turn passed · Ball in hand";
          s.ballInHand = true;
          switchTurn(s, ctx, false);
        }
        return;
      }
      if (a.type === "pause" && s.timer.endsAt !== null && s.timer.pausedMs === null) s.pausedAt = ctx.now;
      if (a.type === "resume" && s.pausedAt !== null) {
        if (s.shot) s.shot.at += ctx.now - s.pausedAt;
        s.pausedAt = null;
      }
      timerAction(s.timer, a, ctx.now);
      return;
    }
    if (s.phase !== "turn" || s.timer.pausedMs !== null)
      throw new GameError("Wait for the table to be ready.", 409);
    // Judged by arrival: a write retrying under load shouldn't cost the shot.
    if (timerExpired(s.timer, ctx.receivedAt ?? ctx.now))
      throw new GameError("Your turn timer expired.", 409);
    if (actor.kind !== "player" || actor.id !== s.shooter)
      throw new GameError("It is another player’s shot.", 403);
    if (a.type === "place") {
      if (!s.ballInHand) throw new GameError("The cue ball is already placed.");
      const point = { x: Number(a.x), y: Number(a.y) };
      if (!validCue(point, s.balls))
        throw new GameError(
          "Place the cue ball on clear felt, away from pockets and other balls.",
        );
      Object.assign(s.balls.find((b) => b.id === 0)!, point, { sunk: false });
      s.ballInHand = false;
      s.message = "Cue ball placed. Aim your shot.";
      return;
    }
    if (a.type !== "shoot" || s.ballInHand)
      throw new GameError("Place the cue ball before shooting.");
    const angle = Number(a.angle),
      power = Number(a.power);
    if (
      !Number.isFinite(angle) ||
      Math.abs(angle) > Math.PI * 2 ||
      !Number.isFinite(power) ||
      power < 1 ||
      power > 100
    )
      throw new GameError("Choose an aim and power between 1 and 100.");
    const shot = simulatePool(s.balls, angle, power);
    shot.id = ++s.serial;
    shot.at = ctx.now + 350;
    s.pending = resolvePool(s, shot);
    s.balls = shot.frames.at(-1)!.balls.map((b) => ({ ...b }));
    if (s.breaking && shot.pocketed.includes(8)) {
      const eight = s.balls.find((b) => b.id === 8)!;
      for (let x = 700; x >= 100; x -= 35)
        if (
          !s.balls.some(
            (b) => b.id !== 8 && !b.sunk && Math.hypot(b.x - x, b.y - 250) < 29,
          )
        ) {
          Object.assign(eight, { x, y: 250, sunk: false });
          break;
        }
    }
    s.shot = shot;
    s.message = s.pending.foul
      ? `${s.pending.foul} · Ball in hand`
      : s.pending.winner !== null
        ? "Eight ball down!"
        : shot.pocketed.length
          ? `Pocketed ${shot.pocketed.filter((n) => n !== 0).join(", ")}${s.pending.keep ? " · Shoot again" : ""}`
          : "Good try · Next shooter";
    stage(s, "rolling", shot.duration + 0.65, ctx);
  },
  maintain(s, ctx) {
    if (s.phase === "ready" && timerExpired(s.timer, ctx.now))
      stage(s, "turn", s.settings.seconds, ctx);
    else if (s.phase === "rolling" && timerExpired(s.timer, ctx.now))
      settle(s, ctx);
    else if (s.phase === "turn" && timerExpired(s.timer, ctx.now)) {
      // With nobody here, passing turns would rewrite the room forever (and it
      // would never expire); the next player to come back picks it up.
      if (!ctx.players.some((p) => ctx.connected(p.id))) return;
      s.message = "Time ran out · Ball in hand";
      s.ballInHand = true;
      switchTurn(s, ctx, false);
    }
  },
  end(s, ctx) {
    stage(s, "recap", null, ctx);
  },
  finished: (s) => s.phase === "recap",
  winners(s) {
    return s.winner !== null && s.winner >= 0 ? s.teams[s.winner] : [];
  },
  onPlayerRemoved(s, id, ctx) {
    for (let i = 0; i < 2; i++) s.teams[i] = s.teams[i].filter((x) => x !== id);
    if (s.shooter === id && s.phase === "turn") {
      s.ballInHand = true;
      switchTurn(s, ctx, false);
    } else if (s.shooter === id && s.phase === "ready" && s.teams[s.team].length) {
      // Same team breaks; a teammate takes the cue.
      shooter(s, ctx);
    }
    if (!s.teams[0].length || (!s.teams[1].length && !s.practice)) {
      s.winner = s.teams[0].length ? 0 : 1;
      stage(s, "recap", null, ctx);
    }
  },
  view(s, id, ctx) {
    const scores = Object.fromEntries(
      s.teams.flatMap((team, i) =>
        team.map((id) => [
          id,
          s.wins[i] * 100 +
            s.balls.filter((b) => b.sunk && group(b.id) !== null && group(b.id) === s.groups[i]).length,
        ]),
      ),
    );
    return {
      meta: {
        stageKey: `${s.phase}:${s.rack}:${s.phaseId}`,
        // Shots and replays stay on the same table: don't re-run the screen entrance.
        sceneKey: `${s.phase === "turn" || s.phase === "rolling" ? "table" : s.phase}:${s.rack}`,
        mood: s.phase === "recap" ? ("recap" as const) : ("lobby" as const),
        cue:
          s.phase === "ready"
            ? ("ready" as const)
            : s.phase === "rolling"
              ? ("thud" as const)
              : s.phase === "turn"
                ? ("go" as const)
                : ("fanfare" as const),
        endsAt: s.timer.endsAt,
        pausedMs: s.timer.pausedMs,
        timerTotal: s.timer.total,
        scores,
        displayScores: Object.fromEntries(s.teams.flatMap((team,i)=>team.map(id=>[id,s.wins[i]]))),
        scoreUnit: "racks",
        doneIds: null,
        badge: `Rack ${s.rack}`,
        hideStrip: true,
        hostCue: s.phase === "rack" ? "start the next rack" : undefined,
      },
      ...s,
      shot: settledShot(s.shot, s.pausedAt ?? ctx.now),
      now: s.pausedAt ?? ctx.now,
      me: id ? s.teams.findIndex((team) => team.includes(id)) : -1,
      canShoot:
        id === s.shooter && s.phase === "turn" && s.timer.pausedMs === null,
      remaining: [remaining(s, 0), remaining(s, 1)],
      scores,
      winners: this.winners(s),
    };
  },
};
export type PoolView = ReturnType<typeof pool.view> &
  PoolState & {
    now: number;
    me: number;
    canShoot: boolean;
    remaining: number[];
    scores: Record<string, number>;
    winners: string[];
  };
