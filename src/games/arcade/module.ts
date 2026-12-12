import "server-only";
import {
  addPoints,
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
  type Scores,
  type Timer,
} from "@/lib/hub/kit";
import type { GameCtx, GameMeta, GameModule } from "@/lib/hub/module";
import { QUESTIONS } from "../rounds/content";
import { PACKS, type PackId } from "../rounds/packs";
import { CATEGORIES, LADDERS, SORTS, SYMBOLS } from "./content";
import {
  checkTiles,
  letterBoard,
  oneApart,
  pathWord,
  shortestLadder,
  WORDS,
  wordPoints,
} from "./words";
export const ARCADE_IDS = [
  "wordrush",
  "tiletangle",
  "categorysprint",
  "memorydash",
  "codebreak",
  "quicksort",
  "patternpanic",
  "oneletter",
  "taptarget",
  "riskit",
] as const;
export type ArcadeId = (typeof ARCADE_IDS)[number];
export interface Settings {
  rounds: number;
  seconds: number;
  difficulty: "easy" | "standard" | "hard";
  uniqueWords: boolean;
  autoNext: boolean;
  packs: PackId[];
}
export interface SortItem {
  id: string;
  label: string;
  value: number;
}
export interface RiskQuestion {
  prompt: string;
  options: string[];
  correct: number;
  explanation: string;
}
export interface TapFrame {
  target: number;
  cells: number[];
}
interface Item {
  prompt: string;
  board: string[];
  palette: string[];
  letters: string[];
  solutions: Record<string, number[]>;
  code: number[];
  sequence: number[];
  category: string;
  letter: string;
  sortItems: SortItem[];
  sortAnswer: string[];
  start: string;
  goal: string;
  ladder: string[];
  risk: RiskQuestion[];
  tap: TapFrame[];
}
export interface Guess {
  digits: number[];
  exact: number;
  misplaced: number;
}
export interface Player {
  roundPoints: number | null;
  words: string[];
  paths: number[][];
  layout: number[];
  revision: number;
  memory: (string | null)[];
  order: string[];
  guesses: Guess[];
  done: boolean;
  solved: boolean;
  finishedAt: number | null;
  level: number;
  best: number;
  lives: number;
  watchAt: number | null;
  chain: string[];
  tapAttempts: Record<string, boolean>;
  tapPoints: number;
  riskIndex: number;
  pot: number;
  banked: number;
  riskDecision: boolean;
  riskLast: boolean | null;
}
export interface State {
  id: ArcadeId;
  settings: Settings;
  phase: "ready" | "study" | "play" | "judge" | "reveal" | "recap";
  phaseId: number;
  round: number;
  timer: Timer;
  startedAt: number;
  pausedAt: number | null;
  participants: string[];
  players: Record<string, Player>;
  scores: Scores;
  gains: Scores;
  item: Item;
  contentOrder: number[];
  rejected: string[];
  history: { round: number; gains: Scores }[];
}
const normalized = (s: string) =>
  s
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z]/g, "");
const levelSize = (s: State) =>
  s.settings.difficulty === "easy"
    ? 3
    : s.settings.difficulty === "hard"
      ? 5
      : 4;
export const tapWindow = (s: State) =>
  s.settings.difficulty === "easy"
    ? 3000
    : s.settings.difficulty === "hard"
      ? 1500
      : 2200;
/**
 * A tap on the previous target still counts if it arrives this soon after the
 * switch. Phones run slightly behind the server clock and the request takes a
 * round trip, so taps from the last moments of a target land a little late.
 */
const TAP_GRACE_MS = 800;
const TAP_BATCH_MAX_SIZE = 32;
const TAP_BATCH_SPEED_WINDOW_MS = 15_000;
const logicalNow = (s: State, ctx: GameCtx) => s.pausedAt ?? ctx.now;
function scoreTap(s: State, p: Player, index: number, cell: number, at: number) {
  const win = tapWindow(s);
  const correct = s.item.tap[index].cells[cell] === s.item.tap[index].target;
  p.tapAttempts[index] = correct;
  p.tapPoints = Math.max(
    0,
    p.tapPoints +
      (correct
        ? 100 +
          Math.round(
            10 * Math.max(0, Math.min(1, 1 - (at - s.startedAt - index * win) / win)),
          )
        : -25),
  );
}
const watchEnd = (p: Player) =>
  p.watchAt === null ? null : p.watchAt + 800 + p.level * 650;
function stage(
  s: State,
  p: State["phase"],
  seconds: number | null,
  ctx: GameCtx,
) {
  s.phase = p;
  s.phaseId++;
  s.timer = seconds === null ? noTimer() : startTimer(seconds * 1000, ctx.now);
  s.startedAt = ctx.now;
  s.pausedAt = null;
}
function freshPlayer(s: State): Player {
  return {
    roundPoints: null,
    words: [],
    paths: [],
    layout: s.item.letters.map(() => -1),
    revision: 0,
    memory: s.item.board.map(() => null),
    order: s.item.sortItems.map((x) => x.id),
    guesses: [],
    done: false,
    solved: false,
    finishedAt: null,
    level: 1,
    best: 0,
    lives: 2,
    watchAt: null,
    chain: s.item.start ? [s.item.start] : [],
    tapAttempts: {},
    tapPoints: 0,
    riskIndex: 0,
    pot: 0,
    banked: 0,
    riskDecision: false,
    riskLast: null,
  };
}
const TILE_POOL = "AAAEEEEIIOOUURRSTTLNCDMPBG";
function tapFrames(count: number, rand: () => number): TapFrame[] {
  return Array.from({ length: Math.max(0, count) }, () => {
    const cells = shuffle(
      Array.from({ length: 16 }, (_, i) => i),
      rand,
    ).slice(0, 12);
    return { cells, target: cells[Math.floor(rand() * cells.length)] };
  });
}
function item(s: State, ctx: GameCtx): Item {
  const v: Item = {
    prompt: "",
    board: [],
    palette: [],
    letters: [],
    solutions: {},
    code: [],
    sequence: [],
    category: "",
    letter: "",
    sortItems: [],
    sortAnswer: [],
    start: "",
    goal: "",
    ladder: [],
    risk: [],
    tap: [],
  };
  const index = s.contentOrder[(s.round - 1) % s.contentOrder.length] ?? 0;
  if (s.id === "wordrush") {
    const b = letterBoard(ctx.rand);
    v.board = b.board;
    // Keep only the top 30 longest solutions shown at reveal so the persisted
    // room row doesn't carry hundreds of paths across every word submission.
    v.solutions = Object.fromEntries(
      Object.entries(b.solutions)
        .sort((a, z) => z[0].length - a[0].length)
        .slice(0, 30),
    );
    v.prompt = "Find words in the shared letters";
  }
  if (s.id === "tiletangle") {
    v.letters = shuffle(
      [
        ..."PLANET",
        ...Array.from(
          { length: 18 },
          () => TILE_POOL[Math.floor(ctx.rand() * TILE_POOL.length)],
        ),
      ],
      ctx.rand,
    );
    v.prompt = "Build your own connected crossword";
  }
  if (s.id === "categorysprint") {
    [v.category, v.letter] = CATEGORIES[index];
    v.prompt = `${v.category}, beginning with ${v.letter}`;
  }
  if (s.id === "memorydash") {
    const n =
      s.settings.difficulty === "easy"
        ? 6
        : s.settings.difficulty === "hard"
          ? 12
          : 9;
    v.board = shuffle(SYMBOLS, ctx.rand).slice(0, n);
    v.palette = shuffle(v.board, ctx.rand);
    v.prompt = "Remember where every symbol belongs";
  }
  if (s.id === "codebreak") {
    v.code = Array.from(
      { length: levelSize(s) },
      () => 1 + Math.floor(ctx.rand() * 6),
    );
    v.prompt = `Crack the ${v.code.length}-digit code`;
  }
  if (s.id === "patternpanic") {
    v.sequence = Array.from({ length: 10 }, () => Math.floor(ctx.rand() * 4));
    v.prompt = "Watch, remember, repeat";
  }
  if (s.id === "quicksort") {
    const q = SORTS[index];
    v.prompt = q.prompt;
    v.sortItems = shuffle(q.items, ctx.rand).map(([label, value], i) => ({
      id: String(i),
      label,
      value,
    }));
    v.sortAnswer = [...v.sortItems]
      .sort((a, b) => a.value - b.value)
      .map((x) => x.id);
  }
  if (s.id === "oneletter") {
    [v.start, v.goal] = LADDERS[index];
    v.ladder = shortestLadder(v.start, v.goal);
    if (!v.ladder.length) {
      v.start = "cold";
      v.goal = "warm";
      v.ladder = shortestLadder(v.start, v.goal);
    }
    v.prompt = `${v.start.toUpperCase()} → ${v.goal.toUpperCase()}`;
  }
  if (s.id === "taptarget") {
    v.prompt = "Find the requested color and shape";
    v.tap = tapFrames(
      Math.ceil((s.settings.seconds * 1000) / tapWindow(s)) + 1,
      ctx.rand,
    );
  }
  if (s.id === "riskit") {
    v.prompt = "Bank your points, or risk them for double";
    v.risk = shuffle(
      QUESTIONS.filter((q) => s.settings.packs.includes(q.pack)),
      ctx.rand,
    )
      .slice(0, 6)
      .map((q) => {
        const answer = q.options[q.correct],
          options = shuffle(q.options, ctx.rand);
        return {
          prompt: q.prompt,
          options,
          correct: options.indexOf(answer),
          explanation: q.explanation,
        };
      });
  }
  return v;
}
const plural = (n: number, one: string, many = `${one}s`) =>
  `${n} ${n === 1 ? one : many}`;
function next(s: State, ctx: GameCtx) {
  if (s.round >= s.settings.rounds) return stage(s, "recap", null, ctx);
  s.round++;
  s.item = item(s, ctx);
  s.participants = ctx.players.map((p) => p.id);
  s.players = Object.fromEntries(
    s.participants.map((id) => [id, freshPlayer(s)]),
  );
  for (const id of s.participants) s.scores[id] ??= 0;
  s.gains = {};
  s.rejected = [];
  stage(s, "ready", 5, ctx);
}
function remainingBonus(s: State, p: Player, cap = 20) {
  if (p.finishedAt === null) return 0;
  const endsAt =
    s.timer.endsAt ??
    (s.pausedAt !== null && s.timer.pausedMs !== null
      ? s.pausedAt + s.timer.pausedMs
      : p.finishedAt);
  const total = s.timer.total ?? s.settings.seconds * 1000;
  return Math.round(
    cap * Math.max(0, Math.min(1, (endsAt - p.finishedAt) / total)),
  );
}
function results(s: State, id: string) {
  const p = s.players[id];
  let words = [...p.words],
    points = 0,
    correct = 0,
    detail = "";
  if (s.id === "wordrush") {
    words = words.filter(
      (w) =>
        !s.settings.uniqueWords ||
        s.participants.filter((pid) => s.players[pid]?.words.includes(w))
          .length === 1,
    );
    points = words.reduce((n, w) => n + wordPoints(w.length), 0);
    detail = plural(words.length, "scoring word");
  }
  if (s.id === "tiletangle") {
    const check = checkTiles(s.item.letters, p.layout);
    words = check.words;
    points = check.points;
    detail = check.connected
      ? check.invalid.length
        ? `Invalid crossings: ${check.invalid.join(", ")}`
        : plural(words.length, "distinct word")
      : "Tiles must form one connected crossword";
  }
  if (s.id === "categorysprint") {
    words = words.filter((w) => !s.rejected.includes(normalized(w)));
    points = words.reduce(
      (n, w) =>
        n +
        1 +
        (s.participants.filter((pid) =>
          s.players[pid]?.words.some((x) => normalized(x) === normalized(w)),
        ).length === 1
          ? 1
          : 0),
      0,
    );
    detail = `${plural(words.length, "accepted answer")} · unique answers count double`;
  }
  if (s.id === "memorydash") {
    correct = s.item.board.filter((w, i) => p.memory[i] === w).length;
    points =
      correct * 10 +
      (correct === s.item.board.length ? 20 + remainingBonus(s, p) : 0);
    detail = `${correct} of ${s.item.board.length} positions remembered`;
  }
  if (s.id === "codebreak") {
    correct = Math.max(0, ...p.guesses.map((g) => g.exact));
    points = p.solved
      ? 100 + (10 - p.guesses.length) * 10 + remainingBonus(s, p)
      : correct * 10;
    detail = p.solved
      ? `Cracked in ${p.guesses.length} guesses`
      : `Best guess: ${correct} in the right position`;
  }
  if (s.id === "quicksort") {
    const rank = new Map(s.item.sortAnswer.map((id, i) => [id, i]));
    for (let i = 0; i < p.order.length; i++)
      for (let j = i + 1; j < p.order.length; j++)
        if (rank.get(p.order[i])! < rank.get(p.order[j])!) correct++;
    const total =
      (s.item.sortAnswer.length * (s.item.sortAnswer.length - 1)) / 2;
    points = correct * 5 + (correct === total ? 50 + remainingBonus(s, p) : 0);
    detail = `${correct} of ${total} pairs in order`;
  }
  if (s.id === "patternpanic") {
    points = p.best * 10 + (p.best === 10 ? remainingBonus(s, p) : 0);
    detail = `Longest sequence: ${p.best}`;
  }
  if (s.id === "oneletter") {
    points = p.solved
      ? 100 + Math.max(0, 20 - (p.chain.length - 1)) * 5 + remainingBonus(s, p)
      : 0;
    detail = p.solved
      ? `${p.chain.length - 1} steps · shortest possible ${s.item.ladder.length - 1}`
      : "Chain not finished";
  }
  if (s.id === "taptarget") {
    points = p.tapPoints;
    correct = Object.values(p.tapAttempts).filter(Boolean).length;
    detail = `${correct} correct · ${plural(Object.values(p.tapAttempts).filter((x) => !x).length, "miss", "misses")}`;
  }
  if (s.id === "riskit") {
    points = p.banked;
    detail = p.banked
      ? `Banked ${p.banked}`
      : p.pot
        ? "Unbanked points expired"
        : "No points banked";
  }
  return {
    id,
    words,
    points: p.roundPoints ?? points,
    correct,
    detail,
    layout: s.id === "tiletangle" ? p.layout : [],
    chain: s.id === "oneletter" ? p.chain : [],
    memory: s.id === "memorydash" ? p.memory : [],
    order: s.id === "quicksort" ? p.order : [],
    best: p.best,
    solved: p.solved,
    attempts: p.guesses.length,
  };
}
function reveal(s: State, ctx: GameCtx) {
  s.gains = {};
  for (const id of s.participants) {
    if (!s.players[id] || !ctx.players.some((p) => p.id === id)) continue;
    const n = results(s, id).points;
    s.players[id].roundPoints = n;
    s.gains[id] = n;
    addPoints(s.scores, id, n);
  }
  s.history.push({ round: s.round, gains: { ...s.gains } });
  stage(
    s,
    "reveal",
    s.settings.autoNext ? Math.max(15, s.participants.length * 4) : null,
    ctx,
  );
}
function close(s: State, ctx: GameCtx) {
  if (s.id === "categorysprint") stage(s, "judge", null, ctx);
  else reveal(s, ctx);
}
function finish(p: Player, ctx: GameCtx) {
  p.done = true;
  // Speed bonuses count from arrival, like Trivia's (write retries aren't the player's fault).
  p.finishedAt = ctx.receivedAt ?? ctx.now;
}
function digitsFeedback(code: number[], guess: number[]): Guess {
  const exact = code.filter((n, i) => n === guess[i]).length;
  let total = 0;
  for (let n = 1; n <= 6; n++)
    total += Math.min(
      code.filter((x) => x === n).length,
      guess.filter((x) => x === n).length,
    );
  return { digits: guess, exact, misplaced: total - exact };
}
function positions(raw: unknown, size: number, count: number) {
  if (
    !Array.isArray(raw) ||
    raw.length !== count ||
    raw.some((p) => !Number.isInteger(p) || p < -1 || p >= size)
  )
    throw new GameError("That tile layout isn't valid.");
  const used = raw.filter((p) => p >= 0);
  if (new Set(used).size !== used.length)
    throw new GameError("Two tiles cannot share a cell.");
  return raw as number[];
}
export function categoryGroups(s: State) {
  const groups = new Map<
    string,
    { key: string; text: string; players: string[]; accepted: boolean }
  >();
  for (const id of s.participants)
    for (const text of s.players[id]?.words ?? []) {
      const key = normalized(text),
        g = groups.get(key) ?? {
          key,
          text,
          players: [],
          accepted: !s.rejected.includes(key),
        };
      g.players.push(id);
      groups.set(key, g);
    }
  return [...groups.values()].sort((a, b) => a.text.localeCompare(b.text));
}
/**
 * Public per-player progress for the TV while a round is live. Counts only: no
 * words, codes, placements or answers leave the server before the reveal.
 */
export interface Progress {
  id: string;
  /** 0–1 bar length. */
  frac: number;
  label: string;
  done: boolean;
}
function progress(s: State): Progress[] {
  const rows = s.participants
    .filter((id) => s.players[id])
    .map((id) => {
      const p = s.players[id];
      let value = 0,
        max = 1,
        label = "";
      switch (s.id) {
        case "wordrush":
        case "categorysprint":
          value = p.words.length;
          label = plural(value, s.id === "wordrush" ? "word" : "answer");
          max = -1;
          break;
        case "tiletangle":
          value = p.layout.filter((c) => c >= 0).length;
          max = s.item.letters.length;
          label = `${value}/${max} tiles`;
          break;
        case "memorydash":
          value = p.memory.filter((x) => x !== null).length;
          max = s.item.board.length;
          label = `${value}/${max} placed`;
          break;
        case "codebreak":
          value = p.solved ? 10 : p.guesses.length;
          max = 10;
          label = p.solved
            ? `Cracked in ${plural(p.guesses.length, "guess", "guesses")}`
            : `${plural(p.guesses.length, "guess", "guesses")}`;
          break;
        case "quicksort":
          value = p.done ? 1 : 0;
          label = p.done ? "Locked" : "Sorting…";
          break;
        case "patternpanic":
          value = p.best;
          max = 10;
          label = `Level ${p.best}${p.done ? "" : ` · ${"♥".repeat(Math.max(0, p.lives))}`}`;
          break;
        case "oneletter":
          value = p.solved ? 1 : 0;
          label = p.solved
            ? `Done in ${plural(p.chain.length - 1, "step")}`
            : plural(Math.max(0, p.chain.length - 1), "step");
          break;
        case "taptarget":
          value = p.tapPoints;
          label = `${value} pts`;
          max = -1;
          break;
        case "riskit":
          value = p.riskIndex;
          max = s.item.risk.length;
          label = `Q${Math.min(p.riskIndex + 1, max)} · pot ${p.pot} · banked ${p.banked}`;
          break;
      }
      return { id, value, max, label, done: p.done };
    });
  // Open-ended counts are drawn relative to the current leader.
  const top = Math.max(1, ...rows.map((r) => r.value));
  return rows.map(({ id, value, max, label, done }) => ({
    id,
    label,
    done,
    frac: Math.min(1, value / (max < 0 ? top : max)),
  }));
}
function view(s: State, viewerId: string | null, ctx: GameCtx) {
  const revealed = s.phase === "reveal" || s.phase === "recap",
    now = logicalNow(s, ctx),
    p = viewerId ? s.players[viewerId] : null;
  const watching =
    p?.watchAt !== null && p?.watchAt !== undefined && now < watchEnd(p)!;
  const q = p ? s.item.risk[p.riskIndex] : null;
  const meta: GameMeta = {
    stageKey: `${s.phase}:${s.round}`,
    mood:
      s.phase === "recap"
        ? "recap"
        : revealed
          ? "reveal"
          : s.phase === "ready"
            ? "vote"
            : s.id === "categorysprint"
              ? "lobby"
              : "debate",
    cue:
      s.phase === "ready"
        ? "ready"
        : s.phase === "play"
          ? "go"
          : revealed
            ? "reveal"
            : s.phase === "study"
              ? "card"
              : null,
    endsAt: s.timer.endsAt,
    pausedMs: s.timer.pausedMs,
    timerTotal: s.timer.total,
    scores: s.scores,
    doneIds: s.participants.filter((id) => s.players[id]?.done),
    hideStrip: revealed || s.phase === "judge" || s.phase === "play",
    hostCue:
      s.phase === "judge"
        ? "finish checking answers"
        : s.phase === "reveal" && s.timer.total === null
          ? s.round >= s.settings.rounds
            ? "show the final scores"
            : "start the next round"
          : undefined,
    badge: `Round ${s.round} of ${s.settings.rounds}`,
    intense: s.phase === "play",
  };
  return {
    meta,
    id: s.id,
    settings: s.settings,
    phase: s.phase,
    phaseId: s.phaseId,
    round: s.round,
    now,
    startedAt: s.startedAt,
    prompt: s.phase === "ready" ? "" : s.item.prompt,
    board:
      (s.id === "wordrush" && s.phase !== "ready") ||
      (s.id === "memorydash" && (s.phase === "study" || revealed))
        ? s.item.board
        : [],
    palette: s.phase !== "ready" ? s.item.palette : [],
    letters: s.phase !== "ready" ? s.item.letters : [],
    category: s.phase === "ready" ? "" : s.item.category,
    letter: s.phase === "ready" ? "" : s.item.letter,
    code: revealed ? s.item.code : [],
    codeLength: s.item.code.length,
    sequence: revealed ? s.item.sequence : [],
    items: (s.phase === "ready" ? [] : s.item.sortItems).map((x) => ({
      id: x.id,
      label: x.label,
      ...(revealed ? { value: x.value } : {}),
    })),
    sortAnswer: revealed ? s.item.sortAnswer : [],
    start: s.phase === "ready" ? "" : s.item.start,
    goal: s.phase === "ready" ? "" : s.item.goal,
    ladder: revealed ? s.item.ladder : [],
    tapDeck: s.phase === "play" ? s.item.tap : [],
    tapWindow: tapWindow(s),
    riskAnswers: revealed
      ? s.item.risk.map((q) => ({
          prompt: q.prompt,
          answer: q.options[q.correct],
          explanation: q.explanation,
        }))
      : [],
    solutions: revealed
      ? Object.entries(s.item.solutions)
          .sort((a, b) => b[0].length - a[0].length)
          .slice(0, 30)
          .map(([word, path]) => ({ word, path }))
      : [],
    progress: s.phase === "play" ? progress(s) : [],
    done: s.participants.filter((id) => s.players[id]?.done).length,
    total: s.participants.length,
    gains: s.gains,
    scores: s.scores,
    results: revealed
      ? s.participants.filter((id) => s.players[id]).map((id) => results(s, id))
      : [],
    review:
      s.phase === "judge" && viewerId === ctx.hostId ? categoryGroups(s) : null,
    me: p
      ? {
          canPlay: s.participants.includes(viewerId!),
          words: p.words,
          layout: p.layout,
          revision: p.revision,
          tileCheck:
            s.id === "tiletangle" && s.phase !== "ready"
              ? checkTiles(s.item.letters, p.layout)
              : null,
          memory: p.memory,
          order: p.order,
          guesses: p.guesses,
          done: p.done,
          solved: p.solved,
          level: p.level,
          best: p.best,
          lives: p.lives,
          watchAt: p.watchAt,
          watchEndsAt: watchEnd(p),
          watching,
          sequence: watching ? s.item.sequence.slice(0, p.level) : [],
          chain: s.phase === "ready" ? [] : p.chain,
          tapAttempts: p.tapAttempts,
          tapPoints: p.tapPoints,
          riskIndex: p.riskIndex,
          pot: p.pot,
          banked: p.banked,
          riskDecision: p.riskDecision,
          riskLast: p.riskLast,
          riskQuestion:
            q && s.phase === "play" && !p.done && !p.riskDecision
              ? { prompt: q.prompt, options: q.options }
              : null,
        }
      : null,
  };
}
export type ArcadeView = ReturnType<typeof view>;
export function arcadeGame(id: ArcadeId): GameModule<State, Settings> {
  const defaults: Settings = {
    rounds: 3,
    seconds:
      id === "tiletangle"
        ? 120
        : id === "memorydash"
          ? 60
          : id === "taptarget"
            ? 45
            : 90,
    difficulty: "standard",
    uniqueWords: false,
    autoNext: false,
    packs: ["general"],
  };
  return {
    id,
    minPlayers: 1,
    defaultSettings: defaults,
    patchSettings(current, raw) {
      const p = { ...current, ...obj(raw) };
      const packs = Array.isArray(p.packs)
        ? PACKS.map((x) => x.id).filter((x) => p.packs.includes(x))
        : current.packs;
      return {
        rounds: pick(Number(p.rounds), [3, 5], 3),
        seconds: pick(
          Number(p.seconds),
          [30, 45, 60, 90, 120, 180],
          defaults.seconds,
        ),
        difficulty: pick(
          p.difficulty,
          ["easy", "standard", "hard"] as const,
          "standard",
        ),
        uniqueWords: typeof p.uniqueWords === "boolean" ? p.uniqueWords : false,
        autoNext: typeof p.autoNext === "boolean" ? p.autoNext : false,
        packs: packs.length ? packs : ["general"],
      };
    },
    start(settings, ctx) {
      const count =
        id === "quicksort"
          ? SORTS.length
          : id === "categorysprint"
            ? CATEGORIES.length
            : id === "oneletter"
              ? LADDERS.length
              : 5;
      const s: State = {
        id,
        settings: { ...defaults, ...settings },
        phase: "ready",
        phaseId: 0,
        round: 0,
        timer: noTimer(),
        startedAt: ctx.now,
        pausedAt: null,
        participants: [],
        players: {},
        scores: {},
        gains: {},
        item: {} as Item,
        contentOrder: shuffle(
          Array.from({ length: count }, (_, i) => i),
          ctx.rand,
        ),
        rejected: [],
        history: [],
      };
      next(s, ctx);
      return s;
    },
    apply(s, actor, raw, ctx) {
      const a = obj(raw);
      // A background autosave or batched tap flush that lands just after the round
      // closed is harmless; drop it quietly instead of flashing an error on the phone.
      const isBackgroundFlush =
        (["layout", "memory", "order"].includes(str(a.type)) && a.final !== true) ||
        a.type === "taps";
      if (Number(a.phaseId) !== s.phaseId && isBackgroundFlush) return;
      if (Number(a.phaseId) !== s.phaseId)
        throw new GameError(
          "That round has moved on. Try the current screen.",
          409,
        );
      if (
        ["pause", "resume", "addTime", "advance", "judge"].includes(str(a.type))
      ) {
        if (!ctx.isHost(actor))
          throw new GameError("Only the host can do that.", 403);
        if (a.type === "advance") {
          if (s.phase === "ready" || s.phase === "study")
            throw new GameError(
              "Let everyone see the countdown and study time.",
              409,
            );
          if (s.phase === "play") close(s, ctx);
          else if (s.phase === "judge") reveal(s, ctx);
          else if (s.phase === "reveal") next(s, ctx);
          return;
        }
        if (a.type === "judge") {
          if (s.phase !== "judge")
            throw new GameError("Answer judging isn't open.", 409);
          const key = str(a.key);
          if (!categoryGroups(s).some((g) => g.key === key))
            throw new GameError("That answer isn't in this round.");
          if (typeof a.accepted !== "boolean")
            throw new GameError("Choose accept or reject.");
          s.rejected = s.rejected.filter((x) => x !== key);
          if (!a.accepted) s.rejected.push(key);
          return;
        }
        if (a.type === "pause" && s.timer.endsAt !== null && s.timer.pausedMs === null)
          s.pausedAt = ctx.now;
        if (a.type === "resume" && s.pausedAt !== null) {
          const delta = ctx.now - s.pausedAt;
          s.startedAt += delta;
          for (const p of Object.values(s.players)) {
            if (p.watchAt !== null) p.watchAt += delta;
            if (p.finishedAt !== null) p.finishedAt += delta;
          }
          s.pausedAt = null;
        }
        timerAction(s.timer, a, ctx.now);
        // Extra time needs extra targets, or phones run out of things to tap.
        if (s.id === "taptarget" && s.phase === "play" && s.timer.total !== null)
          s.item.tap.push(
            ...tapFrames(
              Math.ceil(s.timer.total / tapWindow(s)) + 1 - s.item.tap.length,
              ctx.rand,
            ),
          );
        return;
      }
      if (s.phase !== "play")
        throw new GameError("Wait for the playing round.", 409);
      if (s.timer.pausedMs !== null)
        throw new GameError("The host paused the round.", 409);
      // Judged by arrival: a write retrying under load shouldn't cost the answer.
      const arrival = ctx.receivedAt ?? ctx.now;
      if (timerExpired(s.timer, arrival)) {
        // Accept a final TapTarget batch arriving within TAP_GRACE_MS of deadline,
        // and silently drop late non-final autosaves/taps rather than flashing an error.
        if (
          s.id === "taptarget" &&
          a.type === "taps" &&
          !timerExpired(s.timer, arrival - TAP_GRACE_MS)
        ) {
          // Allowed through to record taps made right before the buzzer.
        } else if (isBackgroundFlush) {
          return;
        } else {
          throw new GameError("Time is up. Wait for the reveal.", 409);
        }
      }
      if (
        actor.kind !== "player" ||
        !s.participants.includes(actor.id) ||
        !ctx.players.some((p) => p.id === actor.id)
      )
        throw new GameError("You're in for the next round.", 403);
      const p = s.players[actor.id];
      if (p.done) throw new GameError("Your round is already locked in.", 409);
      if (a.type === "finish") {
        finish(p, ctx);
        return;
      }
      if (s.id === "wordrush" && a.type === "word") {
        const word = pathWord(s.item.board, 5, a.path);
        if (!word)
          throw new GameError(
            "Connect neighboring letters without reusing a tile.",
          );
        if (!WORDS.has(word))
          throw new GameError("That word isn't in this game's dictionary.");
        if (p.words.includes(word)) return;
        if (p.words.length >= 200)
          throw new GameError("You've found the maximum 200 words this round.");
        p.words.push(word);
        p.paths.push(a.path as number[]);
        return;
      }
      if (s.id === "tiletangle" && a.type === "layout") {
        const rev = Number(a.revision);
        if (!Number.isInteger(rev) || rev < 1 || rev > 1000000)
          throw new GameError("That layout revision isn't valid.");
        if (rev < p.revision)
          throw new GameError("A newer layout is already saved.", 409);
        const layout = positions(a.positions, 81, s.item.letters.length);
        if (rev === p.revision) {
          if (JSON.stringify(layout) !== JSON.stringify(p.layout))
            throw new GameError(
              "That revision already belongs to a different layout.",
              409,
            );
        } else {
          p.layout = layout;
          p.revision = rev;
        }
        if (a.final === true) finish(p, ctx);
        return;
      }
      if (s.id === "categorysprint" && a.type === "category") {
        const text = str(a.text).trim().replace(/\s+/g, " "),
          key = normalized(text);
        if (text.length > 40 || !key || key[0] !== s.item.letter.toLowerCase())
          throw new GameError(
            `Use an answer beginning with ${s.item.letter}, up to 40 characters.`,
          );
        if (p.words.some((x) => normalized(x) === key)) return;
        if (p.words.length >= 30)
          throw new GameError("Thirty answers is the limit for this round.");
        p.words.push(text);
        return;
      }
      if (s.id === "memorydash" && a.type === "memory") {
        if (
          !Array.isArray(a.values) ||
          a.values.length !== s.item.board.length ||
          a.values.some((v) => v !== null && !s.item.palette.includes(v))
        )
          throw new GameError("Place symbols from the tray.");
        const used = a.values.filter((v) => v !== null);
        if (new Set(used).size !== used.length)
          throw new GameError("Use each symbol once.");
        p.memory = a.values as (string | null)[];
        if (a.final === true) finish(p, ctx);
        return;
      }
      if (s.id === "codebreak" && a.type === "guess") {
        if (
          !Array.isArray(a.digits) ||
          a.digits.length !== s.item.code.length ||
          a.digits.some((n) => !Number.isInteger(n) || n < 1 || n > 6)
        )
          throw new GameError("Use digits 1–6 in every position.");
        if (Number(a.attempt) !== p.guesses.length)
          throw new GameError("That guess is from an earlier attempt.", 409);
        const guess = digitsFeedback(s.item.code, a.digits as number[]);
        p.guesses.push(guess);
        if (guess.exact === s.item.code.length) {
          p.solved = true;
          finish(p, ctx);
        } else if (p.guesses.length === 10) finish(p, ctx);
        return;
      }
      if (s.id === "quicksort" && a.type === "order") {
        if (
          !Array.isArray(a.order) ||
          a.order.length !== s.item.sortItems.length ||
          new Set(a.order).size !== a.order.length ||
          a.order.some((id) => !s.item.sortItems.some((x) => x.id === id))
        )
          throw new GameError("Use every item exactly once.");
        p.order = a.order as string[];
        if (a.final === true) finish(p, ctx);
        return;
      }
      if (s.id === "patternpanic" && a.type === "watch") {
        if (Number(a.level) !== p.level)
          throw new GameError("That sequence has moved on.", 409);
        if (p.watchAt === null) p.watchAt = ctx.receivedAt ?? ctx.now;
        return;
      }
      if (s.id === "patternpanic" && a.type === "pattern") {
        if (
          Number(a.level) !== p.level ||
          p.watchAt === null ||
          ctx.now < watchEnd(p)!
        )
          throw new GameError("Watch the whole sequence first.", 409);
        if (
          !Array.isArray(a.values) ||
          a.values.length !== p.level ||
          a.values.some((n) => !Number.isInteger(n) || n < 0 || n > 3)
        )
          throw new GameError("Repeat the whole sequence.");
        const correct = a.values.every((n, i) => n === s.item.sequence[i]);
        if (correct) {
          p.best = p.level;
          p.level++;
          p.watchAt = null;
          if (p.best === 10) {
            p.solved = true;
            finish(p, ctx);
          }
        } else {
          p.lives--;
          p.watchAt = null;
          if (p.lives === 0) finish(p, ctx);
        }
        return;
      }
      if (s.id === "oneletter" && a.type === "ladder") {
        const word = str(a.word).trim().toLowerCase();
        if (
          !/^[a-z]+$/.test(word) ||
          !WORDS.has(word) ||
          !oneApart(p.chain[p.chain.length - 1], word)
        )
          throw new GameError(
            "Change exactly one letter to make a dictionary word.",
          );
        if (p.chain.includes(word))
          throw new GameError("That word is already in your chain.");
        if (p.chain.length >= 21)
          throw new GameError(
            "Twenty steps is the limit. Undo a step to try another route.",
          );
        p.chain.push(word);
        if (word === s.item.goal) {
          p.solved = true;
          finish(p, ctx);
        }
        return;
      }
      if (s.id === "oneletter" && a.type === "undo") {
        if (p.chain.length > 1) p.chain.pop();
        return;
      }
      if (s.id === "taptarget" && a.type === "tap") {
        // Judge the tap by when it arrived, not when a busy room got to it.
        const at = ctx.receivedAt ?? ctx.now;
        const index = Number(a.index),
          cell = Number(a.cell),
          current = Math.floor((at - s.startedAt) / tapWindow(s));
        const lag = at - s.startedAt - current * tapWindow(s);
        if (
          !Number.isInteger(index) ||
          (index !== current && !(index === current - 1 && lag < TAP_GRACE_MS)) ||
          !s.item.tap[index] ||
          !Number.isInteger(cell) ||
          cell < 0 ||
          cell >= 12
        )
          throw new GameError("That target has changed.", 409);
        if (String(index) in p.tapAttempts)
          throw new GameError("One tap per target.", 409);
        scoreTap(s, p, index, cell, at);
        return;
      }
      if (s.id === "taptarget" && a.type === "taps") {
        if (!Array.isArray(a.taps) || a.taps.length === 0 || a.taps.length > TAP_BATCH_MAX_SIZE)
          throw new GameError("Send between 1 and 32 taps.");
        const receivedAt = ctx.receivedAt ?? ctx.now;
        const win = tapWindow(s);
        const deadline = s.timer.endsAt ?? receivedAt;
        const effectiveNow = Math.min(receivedAt, deadline);
        const current = Math.floor((effectiveNow - s.startedAt) / win);
        for (const rawEntry of a.taps) {
          const entry = obj(rawEntry);
          const index = Number(entry.index);
          const cell = Number(entry.cell);
          if (
            !Number.isInteger(index) ||
            index < 0 ||
            index >= s.item.tap.length ||
            !Number.isInteger(cell) ||
            cell < 0 ||
            cell >= 12
          ) {
            throw new GameError("That tap isn't valid.");
          }
          if (index > current) {
            throw new GameError("That target hasn't appeared yet.", 409);
          }
          if (String(index) in p.tapAttempts) continue;
          const frameStart = s.startedAt + index * win;
          const frameEnd = frameStart + win;
          const rawAt =
            typeof entry.at === "number" && Number.isFinite(entry.at) ? entry.at : null;
          let tapAt: number;
          if (receivedAt <= frameEnd + TAP_GRACE_MS) {
            tapAt = rawAt !== null ? Math.max(frameStart, Math.min(receivedAt, rawAt)) : receivedAt;
          } else if (rawAt !== null && receivedAt - frameEnd <= TAP_BATCH_SPEED_WINDOW_MS) {
            tapAt = Math.max(frameStart, Math.min(frameEnd, rawAt));
          } else {
            tapAt = frameEnd;
          }
          scoreTap(s, p, index, cell, tapAt);
        }
        return;
      }
      if (s.id === "riskit" && a.type === "riskVote") {
        if (p.riskDecision || Number(a.question) !== p.riskIndex)
          throw new GameError("That question is already locked.", 409);
        const q = s.item.risk[p.riskIndex],
          choice = Number(a.choice);
        if (!q || !Number.isInteger(choice) || choice < 0 || choice > 3)
          throw new GameError("Choose an answer.");
        p.riskLast = choice === q.correct;
        if (!p.riskLast) {
          p.pot = 0;
          finish(p, ctx);
        } else {
          p.pot = p.pot ? p.pot * 2 : 10;
          p.riskDecision = true;
          if (p.riskIndex === s.item.risk.length - 1) {
            p.banked = p.pot;
            finish(p, ctx);
          }
        }
        return;
      }
      if (s.id === "riskit" && (a.type === "bank" || a.type === "risk")) {
        if (!p.riskDecision || Number(a.question) !== p.riskIndex)
          throw new GameError("Answer the current question first.", 409);
        if (a.type === "bank") {
          p.banked = p.pot;
          finish(p, ctx);
        } else {
          p.riskIndex++;
          p.riskDecision = false;
        }
        return;
      }
      throw new GameError("That action isn't available.", 409);
    },
    maintain(s, ctx) {
      if (s.phase === "ready" && timerExpired(s.timer, ctx.now)) {
        stage(
          s,
          s.id === "memorydash" ? "study" : "play",
          s.id === "memorydash" ? 12 : s.settings.seconds,
          ctx,
        );
        return;
      }
      if (s.phase === "study" && timerExpired(s.timer, ctx.now)) {
        stage(s, "play", s.settings.seconds, ctx);
        return;
      }
      if (
        s.phase === "reveal" &&
        s.settings.autoNext &&
        timerExpired(s.timer, ctx.now)
      ) {
        next(s, ctx);
        return;
      }
      if (s.phase !== "play") return;
      const active = s.participants.filter(
        (id) => ctx.connected(id) && ctx.players.some((p) => p.id === id),
      );
      if (
        timerExpired(s.timer, ctx.now) ||
        (s.timer.pausedMs === null &&
          active.length > 0 &&
          active.every((id) => s.players[id]?.done))
      )
        close(s, ctx);
    },
    end(s, ctx) {
      stage(s, "recap", null, ctx);
    },
    finished: (s) => s.phase === "recap",
    winners: (s) => leaders(s.scores),
    onPlayerRemoved(s, id) {
      s.participants = s.participants.filter((x) => x !== id);
      delete s.players[id];
      delete s.scores[id];
      delete s.gains[id];
    },
    view,
  };
}
