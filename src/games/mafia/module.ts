import "server-only";
import {
  GameError,
  noTimer,
  obj,
  pick,
  shuffle,
  startTimer,
  str,
  timerAction,
  timerExpired,
  type Timer,
} from "@/lib/hub/kit";
import type { GameCtx, GameMeta, GameModule } from "@/lib/hub/module";
import type { Actor } from "@/lib/hub/types";
export type Role = "mafia" | "doctor" | "detective" | "villager";
export interface Settings {
  nightSeconds: number;
  discussionSeconds: number;
  voteSeconds: number;
  revealRoles: boolean;
}
export interface State {
  settings: Settings;
  phase: "roles" | "night" | "dawn" | "discuss" | "vote" | "verdict" | "recap";
  phaseId: number;
  timer: Timer;
  day: number;
  roles: Record<string, Role>;
  alive: string[];
  ready: string[];
  actions: Record<string, string>;
  votes: Record<string, string>;
  intel: Record<string, { target: string; mafia: boolean }>;
  /** Every investigation, so the detective doesn't have to remember them. */
  intelLog?: Record<string, { day: number; target: string; mafia: boolean }[]>;
  eliminated: string | null;
  message: string;
  winner: "town" | "mafia" | null;
  history: { day: number; when: string; eliminated: string | null }[];
}
function host(ctx: GameCtx, a: Actor) {
  if (!ctx.isHost(a)) throw new GameError("Only the host can do that.", 403);
}
function phase(
  s: State,
  p: State["phase"],
  seconds: number | null,
  ctx: GameCtx,
) {
  s.phase = p;
  s.phaseId++;
  s.timer = seconds === null ? noTimer() : startTimer(seconds * 1000, ctx.now);
}
function checkWin(s: State, ctx: GameCtx) {
  const mafia = s.alive.filter((id) => s.roles[id] === "mafia").length;
  if (mafia === 0) s.winner = "town";
  else if (mafia >= s.alive.length - mafia) s.winner = "mafia";
  else return false;
  phase(s, "recap", null, ctx);
  return true;
}
function night(s: State, ctx: GameCtx) {
  if (checkWin(s, ctx)) return;
  s.day++;
  s.actions = {};
  s.ready = [];
  s.votes = {};
  s.eliminated = null;
  phase(s, "night", s.settings.nightSeconds, ctx);
}
export function plurality(votes: Record<string, string>): string | null {
  const counts = new Map<string, number>();
  for (const id of Object.values(votes))
    counts.set(id, (counts.get(id) ?? 0) + 1);
  const sorted = [...counts].sort((a, b) => b[1] - a[1]);
  return sorted[0] &&
    sorted[0][1] > (sorted[1]?.[1] ?? 0) &&
    sorted[0][0] !== "skip"
    ? sorted[0][0]
    : null;
}
/** True when "spare everyone" won the day vote outright. */
function sparedByVote(votes: Record<string, string>) {
  const counts = new Map<string, number>();
  for (const id of Object.values(votes)) counts.set(id, (counts.get(id) ?? 0) + 1);
  const skip = counts.get("skip") ?? 0;
  return skip > 0 && [...counts].every(([id, n]) => id === "skip" || n < skip);
}
function dawn(s: State, ctx: GameCtx) {
  const target = plurality(
    Object.fromEntries(
      Object.entries(s.actions).filter(([id]) => s.roles[id] === "mafia"),
    ),
  );
  const doctor = s.alive.find((id) => s.roles[id] === "doctor");
  const saved = doctor ? s.actions[doctor] : null;
  s.eliminated =
    target && target !== saved && s.alive.includes(target) ? target : null;
  const detective = s.alive.find((id) => s.roles[id] === "detective");
  if (detective && s.actions[detective]) {
    const result = {
      target: s.actions[detective],
      mafia: s.roles[s.actions[detective]] === "mafia",
    };
    s.intel[detective] = result;
    ((s.intelLog ??= {})[detective] ??= []).push({ day: s.day, ...result });
  }
  if (s.eliminated) s.alive = s.alive.filter((id) => id !== s.eliminated);
  s.message = s.eliminated
    ? "One seat is empty this morning."
    : "Everyone survived the night.";
  s.history.push({ day: s.day, when: "night", eliminated: s.eliminated });
  phase(s, "dawn", null, ctx);
}
function verdict(s: State, ctx: GameCtx) {
  s.eliminated = plurality(s.votes);
  if (s.eliminated) s.alive = s.alive.filter((id) => id !== s.eliminated);
  s.message = s.eliminated
    ? "The town has made its choice."
    : !Object.keys(s.votes).length
      ? "Nobody voted, so everyone stays."
      : sparedByVote(s.votes)
        ? "The town chose to spare everyone."
        : "It's a tie. Nobody leaves today.";
  s.history.push({ day: s.day, when: "day", eliminated: s.eliminated });
  phase(s, "verdict", null, ctx);
}
function view(s: State, viewerId: string | null) {
  const role = viewerId ? (s.roles[viewerId] ?? null) : null;
  const alive = viewerId !== null && s.alive.includes(viewerId);
  const publicRoles = Object.fromEntries(
    Object.entries(s.roles).filter(
      ([id]) =>
        s.phase === "recap" ||
        (s.settings.revealRoles && !s.alive.includes(id)),
    ),
  );
  const scores =
    s.phase === "recap"
      ? Object.fromEntries(
          Object.entries(s.roles).map(([id, r]) => [
            id,
            s.winner ? ((r === "mafia") === (s.winner === "mafia") ? 1 : 0) : 0,
          ]),
        )
      : null;
  const meta: GameMeta = {
    stageKey: `${s.phase}:${s.day}`,
    mood:
      s.phase === "night"
        ? "vote"
        : s.phase === "discuss"
          ? "debate"
          : s.phase === "recap"
            ? "recap"
            : s.phase === "dawn" || s.phase === "verdict"
              ? "reveal"
              : "lobby",
    cue:
      s.phase === "night"
        ? "mystery"
        : s.phase === "dawn" || s.phase === "verdict"
          ? "mystery"
          : s.phase === "recap"
            ? "fanfare"
            : null,
    endsAt: s.timer.endsAt,
    pausedMs: s.timer.pausedMs,
    timerTotal: s.timer.total,
    doneIds:
      s.phase === "vote"
        ? Object.keys(s.votes)
        : s.phase === "roles"
          ? s.ready
          : null,
    scores: null,
    badge: s.day ? `Day ${s.day}` : "Secret roles",
    hideStrip: s.phase === "night" || s.phase === "recap",
    hostCue:
      s.phase === "roles"
        ? "start the night once everyone knows their role"
        : s.phase === "dawn"
        ? "start the discussion"
        : s.phase === "verdict"
          ? "bring on the night"
          : undefined,
  };
  return {
    meta,
    phase: s.phase,
    phaseId: s.phaseId,
    settings: s.settings,
    day: s.day,
    alive: s.alive,
    publicRoles,
    eliminated: s.eliminated,
    message: s.message,
    winner: s.winner,
    scores: scores ?? {},
    history: s.phase === "recap" ? s.history : null,
    votes: s.phase === "verdict" ? s.votes : null,
    readyCount: s.phase === "roles" || s.phase === "night" ? s.ready.length : null,
    votedCount: s.phase === "vote" ? Object.keys(s.votes).length : null,
    me: viewerId
      ? {
          role,
          alive,
          spectator: !role,
          ready: s.ready.includes(viewerId),
          target: s.actions[viewerId] ?? null,
          vote: s.votes[viewerId] ?? null,
          teammates:
            alive && role === "mafia"
              ? Object.keys(s.roles).filter(
                  (id) => s.roles[id] === "mafia" && id !== viewerId,
                )
              : [],
          intel:
            alive && role === "detective" && s.phase !== "night"
              ? (s.intel[viewerId] ?? null)
              : null,
          intelHistory:
            alive && role === "detective"
              ? (s.intelLog?.[viewerId] ?? [])
              : [],
          /** Living Mafia see where their teammates are aiming, so they can agree. */
          teamPicks:
            alive && role === "mafia" && s.phase === "night"
              ? Object.fromEntries(
                  Object.entries(s.actions).filter(
                    ([id]) => id !== viewerId && s.roles[id] === "mafia",
                  ),
                )
              : {},
        }
      : null,
  };
}
export type MafiaView = ReturnType<typeof view>;
export const mafia: GameModule<State, Settings> = {
  id: "mafia",
  minPlayers: 5,
  defaultSettings: {
    nightSeconds: 45,
    discussionSeconds: 90,
    voteSeconds: 30,
    revealRoles: true,
  },
  patchSettings(current, raw) {
    const p = { ...current, ...obj(raw) };
    return {
      nightSeconds: pick(Number(p.nightSeconds), [30, 45, 60], 45),
      discussionSeconds: pick(
        Number(p.discussionSeconds),
        [60, 90, 120, 180],
        90,
      ),
      voteSeconds: pick(Number(p.voteSeconds), [20, 30, 45], 30),
      revealRoles: typeof p.revealRoles === "boolean" ? p.revealRoles : true,
    };
  },
  start(settings, ctx) {
    const ids = shuffle(
      ctx.players.map((p) => p.id),
      ctx.rand,
    );
    const roles: Role[] = [
      "mafia",
      ...(ids.length >= 8 ? ["mafia" as Role] : []),
      "doctor",
      "detective",
    ];
    while (roles.length < ids.length) roles.push("villager");
    return {
      settings,
      phase: "roles",
      phaseId: 1,
      timer: noTimer(),
      day: 0,
      roles: Object.fromEntries(ids.map((id, i) => [id, roles[i]])),
      alive: ids,
      ready: [],
      actions: {},
      votes: {},
      intel: {},
      eliminated: null,
      message: "",
      winner: null,
      history: [],
    };
  },
  apply(s, actor, raw, ctx) {
    const a = obj(raw);
    if (Number(a.phaseId) !== s.phaseId)
      throw new GameError("That part of the game has moved on.", 409);
    if (["pause", "resume", "addTime"].includes(str(a.type))) {
      host(ctx, actor);
      timerAction(s.timer, a, ctx.now);
      return;
    }
    if (a.type === "advance") {
      host(ctx, actor);
      if (s.phase === "roles" || s.phase === "verdict") {
        if (!checkWin(s, ctx)) night(s, ctx);
      } else if (s.phase === "night") dawn(s, ctx);
      else if (s.phase === "dawn") {
        if (!checkWin(s, ctx))
          phase(s, "discuss", s.settings.discussionSeconds, ctx);
      } else if (s.phase === "discuss")
        phase(s, "vote", s.settings.voteSeconds, ctx);
      else if (s.phase === "vote") verdict(s, ctx);
      return;
    }
    if (
      actor.kind !== "player" ||
      !s.alive.includes(actor.id) ||
      !ctx.players.some((p) => p.id === actor.id)
    )
      throw new GameError("Watch quietly. You'll play in the next game.", 403);
    if (a.type === "ready" && s.phase === "roles") {
      if (!s.ready.includes(actor.id)) s.ready.push(actor.id);
      return;
    }
    if (a.type === "nightAction" && s.phase === "night") {
      const r = s.roles[actor.id];
      const target = str(a.target);
      if (r !== "villager") {
        if (!s.alive.includes(target))
          throw new GameError("Choose a living player.");
        if (r === "mafia" && s.roles[target] === "mafia")
          throw new GameError("Choose someone outside the Mafia.");
        if (r === "detective" && target === actor.id)
          throw new GameError("Investigate someone else.");
        s.actions[actor.id] = target;
      }
      if (!s.ready.includes(actor.id)) s.ready.push(actor.id);
      return;
    }
    if (a.type === "vote" && s.phase === "vote") {
      const target = str(a.target);
      if (
        target !== "skip" &&
        (!s.alive.includes(target) || target === actor.id)
      )
        throw new GameError("Choose another living player, or spare everyone.");
      s.votes[actor.id] = target;
      return;
    }
    throw new GameError("That action isn't available right now.", 409);
  },
  maintain(s, ctx) {
    if (s.timer.pausedMs !== null) return; // a paused step waits for the host
    const active = s.alive.filter((id) => ctx.connected(id));
    if (
      s.phase === "roles" &&
      s.alive.length > 0 &&
      s.alive.every((id) => s.ready.includes(id))
    )
      night(s, ctx);
    else if (
      s.phase === "night" &&
      (timerExpired(s.timer, ctx.now) ||
        (active.length > 0 && active.every((id) => s.ready.includes(id))))
    )
      dawn(s, ctx);
    else if (s.phase === "discuss" && timerExpired(s.timer, ctx.now))
      phase(s, "vote", s.settings.voteSeconds, ctx);
    else if (
      s.phase === "vote" &&
      (timerExpired(s.timer, ctx.now) ||
        (active.length > 0 && active.every((id) => id in s.votes)))
    )
      verdict(s, ctx);
  },
  end(s, ctx) {
    s.winner = null;
    phase(s, "recap", null, ctx);
  },
  finished: (s) => s.phase === "recap",
  winners: (s) =>
    s.winner
      ? Object.entries(s.roles)
          .filter(([, r]) => (r === "mafia") === (s.winner === "mafia"))
          .map(([id]) => id)
      : [],
  onPlayerRemoved(s, id, ctx) {
    s.alive = s.alive.filter((x) => x !== id);
    s.ready = s.ready.filter((x) => x !== id);
    delete s.roles[id];
    delete s.actions[id];
    delete s.votes[id];
    for (const [who, target] of Object.entries(s.actions))
      if (target === id) delete s.actions[who];
    for (const [who, target] of Object.entries(s.votes))
      if (target === id) delete s.votes[who];
    if (s.phase !== "recap") checkWin(s, ctx);
  },
  view,
};
