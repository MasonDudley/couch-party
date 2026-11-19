import {
  addPoints,
  clampText,
  GameError,
  leaders,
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
import { NUMBERS, QUESTIONS, WORDS } from "./content";
import { PACKS } from "./packs";

export { PACKS, QUESTION_COUNTS, type PackId } from "./packs";
export type RoundId = "bluff" | "trivia" | "closecall";
export interface Bet { option: string; stake: number }

/**
 * Phones auto-submit typed definitions, numeric estimates, and placed chips as
 * the clock runs out, so those phases stay open briefly past zero for
 * last-second sends (matching Doodle's DRAW_GRACE_MS and useRoom's +3s poll).
 */
export const SUBMIT_GRACE_MS = 3000;

function phaseGraceMs(s: State): number {
  if (s.phase === "answer" && s.id !== "trivia") return SUBMIT_GRACE_MS;
  if (s.phase === "bet" && s.id === "closecall") return SUBMIT_GRACE_MS;
  return 0;
}

export interface Settings {
  rounds: number;
  seconds: number;
  packs: string[];
  speed: boolean;
  /** Trivia: whether the reveal moves on after a timer or waits for the host. */
  autoNext?: boolean;
  /** Trivia: seconds on the answer reveal before the next question. */
  revealSeconds?: number;
  /** Trivia: "Get ready" countdown before each question is shown. */
  readySeconds?: number;
}
interface Option {
  id: string;
  label: string;
  owners: string[];
  truth: boolean;
  number?: number;
  odds?: number;
}
interface Item {
  prompt: string;
  answer: string | number;
  options: string[];
  explanation: string;
  unit?: string;
  pack?: string;
}
export interface State {
  id: RoundId;
  settings: Settings;
  phase: "ready" | "answer" | "vote" | "bet" | "reveal" | "recap";
  phaseId: number;
  timer: Timer;
  startedAt: number;
  round: number;
  deck: Item[];
  item: Item;
  participants: string[];
  submissions: Record<string, string>;
  choices: Record<string, string>;
  /** Trivia points banked at the moment of the tap, revealed when the round closes. */
  earned: Record<string, number>;
  bets: Record<string, Bet[]>;
  options: Option[];
  scores: Record<string, number>;
  gains: Record<string, number>;
  winningOption: string | null;
  history: {
    prompt: string;
    answer: string | number;
    gains: Record<string, number>;
  }[];
}

const key = (s: string) =>
  s
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9]/g, "");
function host(ctx: GameCtx, actor: Actor) {
  if (!ctx.isHost(actor))
    throw new GameError("Only the host can do that.", 403);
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
  s.startedAt = ctx.now;
}
function next(s: State, ctx: GameCtx) {
  if (s.round >= s.settings.rounds || !s.deck.length)
    return phase(s, "recap", null, ctx);
  s.round++;
  s.item = s.deck.shift()!;
  s.participants = ctx.players.map((p) => p.id);
  s.submissions = {};
  s.choices = {};
  s.earned = {};
  s.bets = {};
  s.gains = {};
  s.winningOption = null;
  for (const id of s.participants) s.scores[id] ??= 0;
  s.options =
    s.id === "trivia"
      ? s.item.options.map((label, i) => ({
          id: String(i),
          label,
          owners: [],
          truth: label === s.item.answer,
        }))
      : [];
  phase(
    s,
    s.id === "trivia" ? "ready" : "answer",
    s.id === "trivia" ? (s.settings.readySeconds ?? 3) : s.settings.seconds,
    ctx,
  );
}
function close(s: State, ctx: GameCtx) {
  if (s.id === "trivia") return reveal(s, ctx);
  if (s.id === "bluff") {
    const options: Option[] = [
      { id: "truth", label: String(s.item.answer), owners: [], truth: true },
    ];
    for (const [id, text] of Object.entries(s.submissions)) {
      const found = options.find((o) => key(o.label) === key(text));
      if (found) found.owners.push(id);
      else
        options.push({
          id: `fake:${id}`,
          label: text,
          owners: [id],
          truth: false,
        });
    }
    s.options = shuffle(options, ctx.rand).map((o, i) => ({
      ...o,
      id: String(i),
    }));
    const truth = s.options.find((o) => o.truth)!;
    // Anyone who already wrote the real meaning has found it: lock them in on
    // the truth so they aren't forced to vote for a fake and hand out free points.
    for (const id of truth.owners) s.choices[id] = truth.id;
    // A shared fake can leave a player only one legal choice. Lock in that
    // forced answer rather than holding everyone on a pointless vote screen.
    const active = s.participants.filter((id) => ctx.connected(id) && ctx.players.some((p) => p.id === id));
    for (const id of active) {
      const legal = s.options.filter((o) => !o.owners.includes(id));
      if (!(id in s.choices) && legal.length === 1) s.choices[id] = legal[0].id;
    }
    const canVote = active.some(
      (id) => !(id in s.choices) && s.options.some((o) => !o.owners.includes(id)),
    );
    if (options.length === 1 || !canVote) return reveal(s, ctx);
    phase(s, "vote", 30, ctx);
  } else {
    const byNumber = new Map<number, string[]>();
    for (const [id, text] of Object.entries(s.submissions)) {
      const n = Number(text);
      byNumber.set(n, [...(byNumber.get(n) ?? []), id]);
    }
    s.options = [
      ...(byNumber.has(0)
        ? []
        : [
            {
              id: "floor",
              label: "0 · The floor",
              owners: [],
              truth: false,
              number: 0,
              odds: 6,
            },
          ]),
      ...Array.from(byNumber)
        .sort((a, b) => a[0] - b[0])
        .map(([n, owners], i, all) => ({
          id: `n:${n}`,
          label: n.toLocaleString("en-US"),
          owners,
          truth: false,
          number: n,
          odds: Math.max(
            2,
            6 - Math.floor((i * 4) / Math.max(1, all.length - 1)),
          ),
        })),
    ];
    if (byNumber.size === 0) return reveal(s, ctx);
    phase(s, "bet", 35, ctx);
  }
}
function reveal(s: State, ctx: GameCtx) {
  s.gains = {};
  if (s.id === "trivia") s.gains = { ...s.earned };
  else if (s.id === "bluff") {
    const truth = s.options.find((o) => o.truth);
    for (const id of truth?.owners ?? []) addPoints(s.gains, id, 2);
    for (const [id, choice] of Object.entries(s.choices)) {
      const o = s.options.find((x) => x.id === choice);
      // Discovery requires a real choice. A player who owns every fake was
      // forced onto the truth; only truth writers or meaningful picks score.
      if (o?.truth && !o.owners.includes(id) && s.options.filter((option) => !option.owners.includes(id)).length > 1)
        addPoints(s.gains, id, 2);
      if (o && !o.truth)
        for (const author of o.owners) addPoints(s.gains, author, 1);
    }
  } else {
    const eligible = s.options.filter(
      (o) => o.number! <= Number(s.item.answer),
    );
    const best = Math.max(...eligible.map((o) => o.number!));
    const win = eligible.find((o) => o.number === best);
    s.winningOption = win?.id ?? null;
    for (const [id, bets] of Object.entries(s.bets))
      for (const b of bets)
        if (b.option === win?.id)
          addPoints(s.gains, id, b.stake * (win.odds ?? 2));
    // A perfect estimate earns a bonus, independently of the bets.
    for (const [id, text] of Object.entries(s.submissions))
      if (Number(text) === Number(s.item.answer)) addPoints(s.gains, id, 2);
  }
  for (const [id, n] of Object.entries(s.gains))
    if (ctx.players.some((p) => p.id === id)) addPoints(s.scores, id, n);
  s.history.push({
    prompt: s.item.prompt,
    answer: s.item.answer,
    gains: { ...s.gains },
  });
  phase(
    s,
    "reveal",
    s.id === "trivia" && s.settings.autoNext
      ? (s.settings.revealSeconds ?? 7)
      : null,
    ctx,
  );
}

function view(s: State, viewerId: string | null) {
  const revealed = s.phase === "reveal" || s.phase === "recap";
  const options = (s.phase === "ready" ? [] : s.options).map((o) => ({
    id: o.id,
    label: o.label,
    number: o.number,
    odds: o.odds,
    owners: s.id === "closecall" || revealed ? o.owners : [],
    truth: revealed ? o.truth : null,
    own: viewerId !== null && o.owners.includes(viewerId),
    votes: revealed
      ? Object.entries(s.choices).filter(
          ([id, x]) => x === o.id && !o.owners.includes(id),
        ).length
      : null,
    /** Who picked this option, once revealed (trivia answers, bluff votes). */
    pickedBy: revealed
      ? Object.entries(s.choices)
          .filter(([id, x]) => x === o.id && !o.owners.includes(id))
          .map(([id]) => id)
      : [],
  }));
  const done =
    s.phase === "answer"
      ? Object.keys(s.id === "trivia" ? s.choices : s.submissions)
      : s.phase === "vote"
        ? Object.keys(s.choices)
        : s.phase === "bet"
          ? Object.keys(s.bets)
          : null;
  const meta: GameMeta = {
    stageKey: `${s.phase}:${s.round}`,
    mood:
      s.phase === "ready"
        ? "vote"
        : revealed
          ? s.phase === "recap"
            ? "recap"
            : "reveal"
          : "vote",
    cue:
      s.phase === "ready"
        ? "ready"
        : s.phase === "answer"
          ? s.id === "trivia"
            ? "go"
            : "card"
          : s.phase === "reveal"
            ? "reveal"
            : s.phase === "recap"
              ? "fanfare"
              : s.phase === "bet"
                ? "chips"
                : null,
    endsAt: s.timer.endsAt,
    pausedMs: s.timer.pausedMs,
    timerTotal: s.timer.total,
    doneIds: done,
    scores: s.scores,
    badge: `Round ${s.round} of ${s.settings.rounds}`,
    hideStrip: revealed || (s.phase === "answer" && s.id !== "trivia"),
    hostCue:
      s.phase === "reveal" && s.timer.total === null
        ? s.round >= s.settings.rounds
          ? "show the final scores"
          : "start the next round"
        : undefined,
  };
  return {
    meta,
    id: s.id,
    phase: s.phase,
    phaseId: s.phaseId,
    round: s.round,
    settings: s.settings,
    prompt: s.phase === "ready" ? "" : s.item.prompt,
    pack: s.item.pack,
    unit: s.item.unit,
    options,
    answer: revealed ? s.item.answer : null,
    explanation: revealed ? s.item.explanation : null,
    winningOption: revealed ? s.winningOption : null,
    /** Close Call bets by player, once revealed. */
    betsBy: revealed && s.id === "closecall" ? s.bets : null,
    gains: revealed ? s.gains : {},
    scores: s.scores,
    done: done?.length ?? 0,
    total: s.participants.length,
    history: s.phase === "recap" ? s.history : null,
    me: viewerId
      ? {
          canPlay: s.participants.includes(viewerId),
          answer: s.submissions[viewerId] ?? null,
          choice: s.choices[viewerId] ?? null,
          bets: s.bets[viewerId] ?? null,
          gained: revealed ? (s.gains[viewerId] ?? 0) : 0,
        }
      : null,
  };
}
export type RoundView = ReturnType<typeof view>;
function makeGame(id: RoundId): GameModule<State, Settings> {
  const defaults: Settings = {
    rounds: 5,
    seconds: id === "bluff" ? 90 : id === "trivia" ? 25 : 35,
    packs: ["general"],
    speed: true,
    autoNext: true,
    revealSeconds: 7,
    readySeconds: 3,
  };
  return {
    id,
    minPlayers: id === "trivia" ? 1 : 3,
    defaultSettings: defaults,
    patchSettings(current, raw) {
      const p = { ...current, ...obj(raw) };
      const packs = Array.isArray(p.packs)
        ? PACKS.map((x) => x.id).filter((x) => p.packs.includes(x))
        : current.packs;
      return {
        rounds: pick(Number(p.rounds), [5, 8, 10, 15], defaults.rounds),
        seconds: pick(
          Number(p.seconds),
          id === "bluff" ? [60, 90, 120] : [15, 25, 35, 45, 60],
          defaults.seconds,
        ),
        packs: packs.length ? packs : ["general"],
        speed: typeof p.speed === "boolean" ? p.speed : defaults.speed,
        autoNext:
          typeof p.autoNext === "boolean" ? p.autoNext : defaults.autoNext,
        revealSeconds: pick(
          Number(p.revealSeconds),
          [5, 7, 10, 15, 20],
          defaults.revealSeconds,
        ),
        readySeconds: pick(
          Number(p.readySeconds),
          [3, 5, 7, 10],
          defaults.readySeconds,
        ),
      };
    },
    start(settings, ctx) {
      const deck: Item[] =
        id === "bluff"
          ? WORDS.map(([word, answer]) => ({
              prompt: word,
              answer,
              options: [],
              explanation: "An uncommon word, with its real meaning.",
            }))
          : id === "closecall"
            ? NUMBERS.map((q) => ({ ...q, options: [] }))
            : QUESTIONS.filter((q) => settings.packs.includes(q.pack)).map(
                (q) => ({
                  prompt: q.prompt,
                  answer: q.options[q.correct],
                  options: shuffle(q.options, ctx.rand),
                  explanation: q.explanation,
                  pack: q.pack,
                }),
              );
      const s: State = {
        id,
        settings: {
          ...defaults,
          ...settings,
          rounds: Math.min(settings.rounds, deck.length),
        },
        phase: "answer",
        phaseId: 0,
        timer: noTimer(),
        startedAt: ctx.now,
        round: 0,
        // Only the questions this game will ask: the room row is rewritten on every answer.
        deck: shuffle(deck, ctx.rand).slice(0, settings.rounds),
        item: deck[0],
        participants: [],
        submissions: {},
        choices: {},
        earned: {},
        bets: {},
        options: [],
        scores: Object.fromEntries(ctx.players.map((p) => [p.id, 0])),
        gains: {},
        winningOption: null,
        history: [],
      };
      next(s, ctx);
      return s;
    },
    apply(s, actor, raw, ctx) {
      const a = obj(raw);
      if (Number(a.phaseId) !== s.phaseId)
        throw new GameError(
          "That round has moved on. Try the current screen.",
          409,
        );
      if (["pause", "resume", "addTime"].includes(str(a.type))) {
        host(ctx, actor);
        timerAction(s.timer, a, ctx.now);
        return;
      }
      if (a.type === "advance") {
        host(ctx, actor);
        if (s.phase === "ready")
          throw new GameError(
            "Wait for the countdown so everyone starts together.",
            409,
          );
        if (s.phase === "answer") close(s, ctx);
        else if (s.phase === "vote" || s.phase === "bet") reveal(s, ctx);
        else if (s.phase === "reveal") next(s, ctx);
        return;
      }
      // Judged by arrival: a write retrying under load shouldn't cost the answer.
      if (timerExpired(s.timer, (ctx.receivedAt ?? ctx.now) - phaseGraceMs(s)))
        throw new GameError("Time is up. Wait for the next screen.", 409);
      if (s.timer.pausedMs !== null)
        throw new GameError("The host paused the round.", 409);
      if (
        actor.kind !== "player" ||
        !s.participants.includes(actor.id) ||
        !ctx.players.some((p) => p.id === actor.id)
      )
        throw new GameError("You'll play in the next round.", 403);
      if (a.type === "answer" && s.phase === "answer" && s.id !== "trivia") {
        // Phones often type estimates as "1,500" or "1 500".
        const text =
          s.id === "closecall"
            ? clampText(str(a.text).replace(/[,\s]/g, ""), 20)
            : clampText(a.text, 180);
        if (!text) throw new GameError("Enter an answer.");
        if (
          s.id === "closecall" &&
          (!/^\d+(\.\d{1,3})?$/.test(text) ||
            !Number.isFinite(Number(text)) ||
            Number(text) > 1e9)
        )
          throw new GameError(
            "Use a number from 0 to 1,000,000,000, with up to three decimal places.",
          );
        s.submissions[actor.id] = text;
        return;
      }
      if (
        a.type === "vote" &&
        ((s.id === "trivia" && s.phase === "answer") || s.phase === "vote")
      ) {
        const o = s.options.find((x) => x.id === str(a.choice));
        if (!o) throw new GameError("Pick an answer.");
        if (s.id === "bluff" && actor.id in s.choices && s.options.find((x) => x.id === s.choices[actor.id])?.owners.includes(actor.id))
          throw new GameError("Your answer is already locked in.", 409);
        if (s.id === "bluff" && o.owners.includes(actor.id))
          throw new GameError("Choose someone else's definition.");
        if (s.id === "trivia" && actor.id in s.choices)
          throw new GameError("Your answer is already locked in.", 409);
        s.choices[actor.id] = o.id;
        const at = ctx.receivedAt ?? ctx.now;
        if (s.id === "trivia")
          s.earned[actor.id] = o.truth
            ? 100 +
              (s.settings.speed
                ? Math.round(
                    100 *
                      Math.max(
                        0,
                        Math.min(
                          1,
                          ((s.timer.endsAt ?? at + (s.timer.pausedMs ?? 0)) -
                            at) /
                            (s.settings.seconds * 1000),
                        ),
                      ),
                  )
                : 0)
            : 0;
        return;
      }
      if (a.type === "bet" && s.phase === "bet") {
        if (!Array.isArray(a.bets) || a.bets.length < 1 || a.bets.length > 2)
          throw new GameError("Place your two chips on one or two estimates.");
        const bets = a.bets.map((b) => {
          const x = obj(b);
          return { option: str(x.option), stake: Number(x.stake) };
        });
        const total = bets.reduce((sum, b) => sum + b.stake, 0);
        if (
          bets.some(
            (b) =>
              !s.options.some((o) => o.id === b.option) ||
              ![1, 2].includes(b.stake),
          ) ||
          total < 1 ||
          total > 2 ||
          new Set(bets.map((b) => b.option)).size !== bets.length
        )
          throw new GameError(
            "Use up to two chips, on one or two different estimates.",
          );
        s.bets[actor.id] = bets;
        return;
      }
      throw new GameError("That action isn't available right now.", 409);
    },
    maintain(s, ctx) {
      if (s.phase === "ready") {
        if (timerExpired(s.timer, ctx.now))
          phase(s, "answer", s.settings.seconds, ctx);
        return;
      }
      if (s.phase === "reveal") {
        if (
          s.id === "trivia" &&
          s.settings.autoNext &&
          timerExpired(s.timer, ctx.now)
        )
          next(s, ctx);
        return;
      }
      if (!["answer", "vote", "bet"].includes(s.phase) || s.timer.pausedMs !== null) return;
      const done =
        s.phase === "answer"
          ? s.id === "trivia"
            ? s.choices
            : s.submissions
          : s.phase === "vote"
            ? s.choices
            : s.bets;
      const active = s.participants.filter(
        (id) => ctx.connected(id) && ctx.players.some((p) => p.id === id),
      );
      // People who submitted the true meaning still get their discovery points.
      const eligible =
        s.phase === "vote"
          ? active.filter((id) => s.options.some((o) => !o.owners.includes(id)))
          : active;
      if (
        timerExpired(s.timer, ctx.now - phaseGraceMs(s)) ||
        (eligible.length > 0 && eligible.every((id) => id in done))
      ) {
        if (s.phase === "answer") close(s, ctx);
        else reveal(s, ctx);
      }
    },
    end(s, ctx) {
      phase(s, "recap", null, ctx);
    },
    finished: (s) => s.phase === "recap",
    winners: (s) => leaders(s.scores),
    onPlayerRemoved(s, id) {
      s.participants = s.participants.filter((p) => p !== id);
      delete s.submissions[id];
      delete s.choices[id];
      delete s.earned[id];
      delete s.bets[id];
      delete s.scores[id];
      for (const o of s.options) o.owners = o.owners.filter((x) => x !== id);
    },
    view,
  };
}
export const bluffinitions = makeGame("bluff");
export const triviaNight = makeGame("trivia");
export const closeCall = makeGame("closecall");
