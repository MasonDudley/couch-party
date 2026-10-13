import "server-only";
import type { GameCtx, GameModule } from "@/lib/hub/module";
import {
  GameError,
  obj,
  pick,
  startTimer,
  noTimer,
  timerAction,
  timerExpired,
  leaders,
  type Timer,
} from "@/lib/hub/kit";
import { COURSES, settledShot, simulateGolf, type Point, type Shot } from "./physics";
export interface GolfSettings {
  holes: number;
  seconds: number;
  autoNext: boolean;
}
export interface Golfer {
  ball: Point;
  strokes: number;
  done: boolean;
  holed: boolean;
  shot: Shot | null;
  until: number;
  history: number[];
  total: number;
}
export interface GolfState {
  settings: GolfSettings;
  phase: "ready" | "play" | "reveal" | "recap";
  phaseId: number;
  hole: number;
  timer: Timer;
  pausedAt: number | null;
  players: Record<string, Golfer>;
  participants: string[];
  scores: Record<string, number>;
  serial: number;
  courseEpoch: number;
}
const defaults: GolfSettings = { holes: 5, seconds: 180, autoNext: false };
function stage(
  s: GolfState,
  phase: GolfState["phase"],
  seconds: number | null,
  ctx: GameCtx,
) {
  s.phase = phase;
  s.phaseId++;
  s.timer = seconds === null ? noTimer() : startTimer(seconds * 1000, ctx.now);
  s.pausedAt = null;
}
function next(s: GolfState, ctx: GameCtx) {
  if (s.hole >= s.settings.holes) {
    stage(s, "recap", null, ctx);
    return;
  }
  s.hole++;
  s.courseEpoch = ctx.now;
  s.participants = ctx.players.map((p) => p.id);
  for (const id of s.participants) {
    const previous = s.players[id];
    s.players[id] = {
      ball: { ...COURSES[s.hole - 1].start },
      strokes: 0,
      done: false,
      holed: false,
      shot: null,
      until: 0,
      history: previous?.history ?? Array(s.hole - 1).fill(12),
      total: previous?.total ?? (s.hole - 1) * 12,
    };
    s.scores[id] ??= 0;
  }
  stage(s, "ready", 5, ctx);
}
function reveal(s: GolfState, ctx: GameCtx) {
  for (const id of s.participants) {
    const p = s.players[id];
    if (!p) continue;
    if (!p.done) {
      p.strokes = 12;
      p.done = true;
    }
    p.history.push(p.strokes);
    p.total += p.strokes;
    s.scores[id] = (s.settings.holes - s.hole) * 13 + s.hole * 13 - p.total;
  }
  stage(s, "reveal", s.settings.autoNext ? 15 : null, ctx);
}
export const miniGolf: GameModule<GolfState, GolfSettings> = {
  id: "minigolf",
  minPlayers: 1,
  defaultSettings: defaults,
  patchSettings(c, raw) {
    const a = { ...c, ...obj(raw) };
    return {
      holes: pick(Number(a.holes), [3, 5, 9], 5),
      seconds: pick(Number(a.seconds), [120, 180, 240, 300], 180),
      autoNext: a.autoNext === true,
    };
  },
  start(settings, ctx) {
    const s: GolfState = {
      settings,
      phase: "ready",
      phaseId: 0,
      hole: 0,
      timer: noTimer(),
      pausedAt: null,
      players: {},
      participants: [],
      scores: {},
      serial: 0,
      courseEpoch: ctx.now,
    };
    next(s, ctx);
    return s;
  },
  apply(s, actor, raw, ctx) {
    const a = obj(raw);
    if (Number(a.phaseId) !== s.phaseId)
      throw new GameError("This hole has moved on.", 409);
    if (["pause", "resume", "addTime", "advance"].includes(String(a.type))) {
      if (!ctx.isHost(actor))
        throw new GameError("Only the host can do that.", 403);
      if (a.type === "advance") {
        if (s.phase === "ready")
          throw new GameError("Let everyone see the countdown.", 409);
        if (s.phase === "play") {
          if (Object.values(s.players).some((p) => p.until > ctx.now))
            throw new GameError("Let the balls stop first.", 409);
          reveal(s, ctx);
        } else if (s.phase === "reveal") next(s, ctx);
        return;
      }
      if (a.type === "pause" && s.timer.endsAt !== null && s.timer.pausedMs === null) s.pausedAt = ctx.now;
      if (a.type === "resume" && s.pausedAt !== null) {
        const delta = ctx.now - s.pausedAt;
        s.courseEpoch += delta;
        for (const p of Object.values(s.players)) {
          p.until += delta;
          if (p.shot) p.shot.at += delta;
        }
        s.pausedAt = null;
      }
      timerAction(s.timer, a, ctx.now);
      return;
    }
    if (s.phase !== "play" || s.timer.pausedMs !== null)
      throw new GameError("Wait until the hole is playing.", 409);
    // Judged by arrival: a write retrying under load shouldn't cost the shot.
    if (timerExpired(s.timer, ctx.receivedAt ?? ctx.now))
      throw new GameError("Time is up on this hole.", 409);
    if (actor.kind !== "player" || !s.participants.includes(actor.id))
      throw new GameError("You can join on the next hole.", 403);
    const p = s.players[actor.id];
    if (p.done) throw new GameError("Your hole is finished.", 409);
    if (ctx.now < p.until)
      throw new GameError("Let your ball stop first.", 409);
    if (a.type !== "shoot")
      throw new GameError("That action is not available.");
    if (Number(a.stroke) !== p.strokes)
      throw new GameError("That shot was already played.", 409);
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
    const shot = simulateGolf(
      p.ball,
      angle,
      power,
      COURSES[s.hole - 1],
      ctx.now + 350 - s.courseEpoch,
    );
    shot.at = ctx.now + 350;
    shot.id = ++s.serial;
    p.shot = shot;
    p.until = shot.at + shot.duration * 1000 + 300;
    p.ball = { ...shot.frames.at(-1)!.balls[0] };
    p.strokes = Math.min(12, p.strokes + 1 + (shot.water ? 1 : 0));
    p.holed = shot.holed;
    p.done = shot.holed || p.strokes >= 12;
  },
  maintain(s, ctx) {
    if (s.phase === "ready" && timerExpired(s.timer, ctx.now))
      stage(s, "play", s.settings.seconds, ctx);
    else if (s.phase === "reveal" && timerExpired(s.timer, ctx.now))
      next(s, ctx);
    else if (s.phase === "play" && s.timer.pausedMs === null) {
      const active = s.participants.filter(
        (id) => ctx.players.some((p) => p.id === id) && ctx.connected(id),
      );
      if (
        s.participants.every((id) => s.players[id].until <= ctx.now) &&
        (timerExpired(s.timer, ctx.now) ||
          (active.length > 0 && active.every((id) => s.players[id].done)))
      )
        reveal(s, ctx);
    }
  },
  end(s, ctx) {
    stage(s, "recap", null, ctx);
  },
  finished: (s) => s.phase === "recap",
  winners(s) {
    if (!Object.values(s.players).some((p) => p.history.length)) return [];
    return leaders(s.scores);
  },
  onPlayerRemoved(s, id) {
    s.participants = s.participants.filter((x) => x !== id);
    delete s.players[id];
    delete s.scores[id];
  },
  view(s, id, ctx) {
    const now = s.pausedAt ?? ctx.now;
    const players = Object.fromEntries(
      Object.entries(s.players).map(([pid, p]) => [pid, { ...p, shot: settledShot(p.shot, now) }]),
    );
    return {
      meta: {
        stageKey: `${s.phase}:${s.hole}`,
        mood:
          s.phase === "recap"
            ? ("recap" as const)
            : s.phase === "reveal"
              ? ("reveal" as const)
              : ("lobby" as const),
        cue:
          s.phase === "ready"
            ? ("ready" as const)
            : s.phase === "play"
              ? ("go" as const)
              : ("reveal" as const),
        endsAt: s.timer.endsAt,
        pausedMs: s.timer.pausedMs,
        timerTotal: s.timer.total,
        scores: s.scores,
        displayScores: Object.fromEntries(Object.entries(s.players).map(([id,p])=>[id,p.total+(s.phase==="play"?p.strokes:0)])),
        scoreUnit: "strokes",
        doneIds: s.participants.filter((id) => s.players[id]?.done),
        badge: `Hole ${s.hole} of ${s.settings.holes}`,
        hideStrip: true,
        hostCue:
          s.phase === "reveal" && s.timer.total === null
            ? s.hole >= s.settings.holes
              ? "show the final scores"
              : "start the next hole"
            : undefined,
      },
      phase: s.phase,
      phaseId: s.phaseId,
      hole: s.hole,
      settings: s.settings,
      course: COURSES[s.hole - 1],
      now,
      courseEpoch: s.courseEpoch,
      players,
      scores: s.scores,
      me: id ? (players[id] ?? null) : null,
      canPlay: !!id && s.participants.includes(id),
      winners: this.winners(s),
    };
  },
};
export type GolfView = ReturnType<typeof miniGolf.view> & {
  phase: GolfState["phase"];
  phaseId: number;
  hole: number;
  settings: GolfSettings;
  course: (typeof COURSES)[number];
  now: number;
  courseEpoch: number;
  players: Record<string, Golfer>;
  scores: Record<string, number>;
  me: Golfer | null;
  canPlay: boolean;
  winners: string[];
};
