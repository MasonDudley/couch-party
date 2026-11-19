import "server-only";
import {
  clampText,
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
export const INK_COLORS = [
  "#20242f",
  "#ed476f",
  "#3f6fe0",
  "#21855b",
  "#f0a12b",
  "#ffffff",
];
export interface Stroke {
  color: string;
  width: number;
  points: [number, number][];
}
export interface Entry {
  kind: "word" | "draw" | "guess" | "pass";
  author: string | null;
  text?: string;
  strokes?: Stroke[];
  /** Drawing canvas width ÷ height; older drawings are the 3:2 original. */
  aspect?: number;
}
export interface Chain {
  owner: string;
  entries: Entry[];
}
export interface Settings {
  steps: number;
  drawSeconds: number;
  guessSeconds: number;
}
export interface State {
  settings: Settings;
  phase: "draw" | "guess" | "replay" | "recap";
  phaseId: number;
  timer: Timer;
  players: string[];
  step: number;
  steps: number;
  chains: Chain[];
  submissions: Record<string, Entry>;
  replayChain: number;
  replayEntry: number;
  /** Per-player selected chain index in recap so TV-room phones paginate one chain at a time. */
  recapChains?: Record<string, number>;
}
const PROMPTS = [
  "A penguin on a skateboard",
  "A dragon making pancakes",
  "A cat running for mayor",
  "A pirate at the dentist",
  "A robot walking a dog",
  "A giraffe in a tiny car",
  "A superhero doing laundry",
  "A wizard at a birthday party",
  "A snowman on vacation",
  "A dinosaur with an umbrella",
  "An octopus playing drums",
  "A turtle winning a race",
  "A dog ordering pizza",
  "A frog lifting weights",
  "A mermaid at a coffee shop",
  "A bear doing ballet",
  "A spaceship stuck in traffic",
  "A chicken playing chess",
  "A fox painting a portrait",
  "A hamster climbing a mountain",
  "An elephant on roller skates",
  "A monkey opening a present",
  "A knight taking a selfie",
  "A crab conducting an orchestra",
  "A ghost eating spaghetti",
  "A raccoon washing dishes",
  "A unicorn mowing the lawn",
  "A fish in a hot air balloon",
  "A witch at the grocery store",
  "A lion with a bad haircut",
  "A squirrel stealing a crown",
  "A vampire sunbathing",
  "A volcano erupting",
  "A sandcastle hit by a wave",
  "A cowboy riding a giant snail",
  "A haunted house",
  "A shark at a birthday party",
  "A tree house with a slide",
  "A dog stuck in a sweater",
  "Brain freeze",
  "A rainy day",
  "A traffic jam of ducks",
  "A lighthouse in a storm",
  "A sloth napping in a hammock",
  "An alien beaming up a cow",
  "A grandma on a motorcycle",
  "A bee making honey",
  "A camel in the snow",
  "Spaghetti and meatballs",
  "A treasure map",
  "A kangaroo with boxing gloves",
  "A beaver building a dam",
  "A melting ice cream cone",
  "A tornado picking up a house",
  "A caveman discovering fire",
  "A llama at the hair salon",
  "A mail carrier running from a dog",
  "A teddy bear picnic",
  "A hippo in a bubble bath",
  "A rocket launching",
  "A roller coaster loop",
  "Stepping on a toy brick",
  "A cat knocking a cup off a table",
  "Pizza delivered by helicopter",
  "A family road trip",
  "A mouse sneaking cheese from a trap",
  "A polar bear at the beach",
  "Monday morning",
  "A sunflower taller than a house",
  "A knight fighting a tiny dragon",
  "An owl reading a bedtime story",
  "A popcorn explosion",
  "A cactus giving a hug",
  "Butterflies in your stomach",
  "A whale wearing a top hat",
  "A sock puppet show",
  "A shooting star",
  "A bunny pulling a magician out of a hat",
  "A goldfish escaping its bowl",
  "A dragon guarding a pile of donuts",
  "A train going through a tunnel",
  "A skunk at a perfume store",
  "A detective with a magnifying glass",
  "An umbrella flipped inside out",
  "A pig in a mud puddle",
  "A monster hiding under the bed",
  "A queen bee on her throne",
  "An elephant parade",
  "A giant sneeze",
  "A worm with a backpack",
  "A snowball fight",
  "Noah's ark",
  "A hedgehog getting a hug",
  "A clown juggling on a unicycle",
  "A dentist pulling a giant tooth",
  "Fireworks over a city",
  "A runaway shopping cart",
];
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
export function cleanStrokes(raw: unknown): Stroke[] {
  if (!Array.isArray(raw) || raw.length < 1 || raw.length > 80)
    throw new GameError("Use 1–80 strokes in your drawing.");
  let total = 0;
  const strokes = raw.map((value) => {
    const s = obj(value);
    if (
      !INK_COLORS.includes(str(s.color)) ||
      typeof s.width !== "number" ||
      !Number.isFinite(s.width) ||
      s.width < 2 ||
      s.width > 20 ||
      !Array.isArray(s.points) ||
      s.points.length < 1 ||
      s.points.length > 200
    )
      throw new GameError("That drawing couldn't be read. Try again.");
    const points = s.points.map((p) => {
      if (
        !Array.isArray(p) ||
        p.length !== 2 ||
        p.some(
          (n) => typeof n !== "number" || !Number.isFinite(n) || n < 0 || n > 1,
        )
      )
        throw new GameError("That drawing has an invalid point.");
      return p.map((n) => Math.round(n * 1000) / 1000) as [number, number];
    });
    total += points.length;
    return { color: str(s.color), width: s.width, points: simplifyStroke(points) };
  });
  if (total > 4000)
    throw new GameError(
      "That's a very detailed drawing. Undo a few strokes before sending.",
    );
  return strokes;
}
/**
 * Drops points that sit within `eps` of the line between their neighbours
 * (Ramer–Douglas–Peucker). Invisible at whiteboard size, and it roughly halves
 * what every room write and TV poll carries.
 */
export function simplifyStroke(points: [number, number][], eps = 0.0015): [number, number][] {
  if (points.length < 3) return points;
  const keep = points.map((_, i) => i === 0 || i === points.length - 1);
  const spans: [number, number][] = [[0, points.length - 1]];
  while (spans.length) {
    const [a, b] = spans.pop()!;
    const [ax, ay] = points[a],
      [bx, by] = points[b];
    const dx = bx - ax,
      dy = by - ay,
      len = Math.hypot(dx, dy);
    let far = -1,
      max = eps;
    for (let i = a + 1; i < b; i++) {
      const [px, py] = points[i];
      const d = len
        ? Math.abs(dy * px - dx * py + bx * ay - by * ax) / len
        : Math.hypot(px - ax, py - ay);
      if (d > max) {
        max = d;
        far = i;
      }
    }
    if (far >= 0) {
      keep[far] = true;
      spans.push([a, far], [far, b]);
    }
  }
  return points.filter((_, i) => keep[i]);
}
export function cleanAspect(raw: unknown): number {
  if (raw === undefined || raw === null) return 1.5;
  if (typeof raw !== "number" || !Number.isFinite(raw) || raw < 0.5 || raw > 2)
    throw new GameError("That drawing couldn't be read. Try again.");
  return Math.round(raw * 1000) / 1000;
}
/**
 * Phones pass on whatever is on the whiteboard (or typed in the guess box) as
 * the clock runs out, so each phase stays open briefly past zero for those
 * last-second sends.
 */
export const DRAW_GRACE_MS = 3000;

/**
 * Passes in a game: one per player, rounded down to an even number so every
 * chain ends on a guess (the punchline) rather than a drawing nobody names.
 */
export function chainSteps(setting: number, players: number) {
  const steps = Math.min(setting || players, players);
  return Math.max(2, steps - (steps % 2));
}

/**
 * What the next player works from. A missed turn leaves a placeholder in the
 * chain, so look past it: drawers get the last word or guess, guessers get the
 * last drawing. Only if there is none yet does the placeholder come through.
 */
export function promptFor(chain: Chain, phase: "draw" | "guess"): Entry {
  const wanted = phase === "draw" ? ["word", "guess"] : ["draw"];
  for (let i = chain.entries.length - 1; i >= 0; i--) {
    const e = chain.entries[i];
    if (wanted.includes(e.kind)) return e;
  }
  return chain.entries[chain.entries.length - 1];
}
function chainFor(s: State, id: string) {
  return s.chains.findIndex(
    (_, i) => s.players[(i + s.step) % s.players.length] === id,
  );
}
function passOn(s: State, ctx: GameCtx) {
  s.chains.forEach((chain, i) => {
    const id = s.players[(i + s.step) % s.players.length];
    const seated = ctx.players.some((p) => p.id === id);
    // Keep the original rotation slots so a removal cannot shift assignments
    // or flip a chain's draw/guess parity. A missing slot still gets a pass.
    chain.entries.push(
      s.submissions[id] ?? { kind: "pass", author: seated ? id : null, text: seated ? "Time ran out" : "Player left" },
    );
  });
  s.submissions = {};
  s.step++;
  if (s.step >= s.steps) {
    s.replayChain = 0;
    s.replayEntry = 0;
    phase(s, "replay", null, ctx);
  } else
    phase(
      s,
      s.step % 2 ? "guess" : "draw",
      s.step % 2 ? s.settings.guessSeconds : s.settings.drawSeconds,
      ctx,
    );
}
function nextReplay(s: State, ctx: GameCtx) {
  if (s.replayEntry < s.chains[s.replayChain].entries.length - 1)
    s.replayEntry++;
  else if (s.replayChain < s.chains.length - 1) {
    s.replayChain++;
    s.replayEntry = 0;
  } else phase(s, "recap", null, ctx);
}
function view(s: State, viewerId: string | null, ctx: GameCtx) {
  const revealed = s.phase === "replay" || s.phase === "recap";
  // Only the TV and phones-only rooms (which feed the RoomScreen) receive all
  // chains at once in recap. TV-room phones always receive the single active
  // chain in replay and paginate one chain at a time in recap to avoid
  // multiplying recap polling bandwidth by up to 12x.
  const full = viewerId === null || ctx.noTv;
  const i = viewerId ? chainFor(s, viewerId) : -1;
  const chain = i >= 0 ? s.chains[i] : null;
  const maxChain = Math.max(0, s.chains.length - 1);
  const chainIndex =
    s.phase === "recap" && viewerId !== null
      ? Math.min(Math.max(0, s.recapChains?.[viewerId] ?? 0), maxChain)
      : Math.min(Math.max(0, s.replayChain), maxChain);
  const activeChain = s.chains[chainIndex] ?? null;
  const meta: GameMeta = {
    stageKey: `${s.phase}:${s.step}:${s.replayChain}:${s.replayEntry}`,
    mood:
      s.phase === "draw"
        ? "lobby"
        : s.phase === "guess"
          ? "vote"
          : s.phase === "replay"
            ? "reveal"
            : "recap",
    cue:
      s.phase === "replay"
        ? "scribble"
        : s.phase === "recap"
          ? "fanfare"
          : "card",
    endsAt: s.timer.endsAt,
    pausedMs: s.timer.pausedMs,
    timerTotal: s.timer.total,
    doneIds: revealed ? null : Object.keys(s.submissions).filter((id) => ctx.players.some((p) => p.id === id)),
    scores: null,
    badge: revealed
      ? `Chain ${s.replayChain + 1} of ${s.chains.length}`
      : `Pass ${s.step + 1} of ${s.steps}`,
    hideStrip: revealed,
    hostCue: s.phase === "replay" ? "show the next drawing" : undefined,
  };
  return {
    meta,
    phase: s.phase,
    phaseId: s.phaseId,
    settings: s.settings,
    step: s.step,
    steps: s.steps,
    total: s.players.filter((id) => ctx.players.some((p) => p.id === id)).length,
    done: Object.keys(s.submissions).filter((id) => ctx.players.some((p) => p.id === id)).length,
    replayChain: s.replayChain,
    replayEntry: s.replayEntry,
    chainCount: s.chains.length,
    chainOwners: revealed ? s.chains.map((c) => c.owner) : null,
    chain:
      revealed && activeChain
        ? {
            index: chainIndex,
            owner: activeChain.owner,
            entries:
              s.phase === "recap"
                ? activeChain.entries
                : activeChain.entries.slice(0, s.replayEntry + 1),
            length: activeChain.entries.length,
          }
        : null,
    allChains: s.phase === "recap" && full ? s.chains : null,
    me: viewerId
      ? {
          canPlay: i >= 0,
          prompt:
            !revealed && chain && (s.phase === "draw" || s.phase === "guess")
              ? promptFor(chain, s.phase)
              : null,
          submission: s.submissions[viewerId] ?? null,
        }
      : null,
  };
}
export type DoodleView = ReturnType<typeof view>;
export const doodle: GameModule<State, Settings> = {
  id: "doodle",
  minPlayers: 3,
  defaultSettings: { steps: 0, drawSeconds: 90, guessSeconds: 45 },
  patchSettings(current, raw) {
    const p = { ...current, ...obj(raw) };
    return {
      steps: pick(Number(p.steps), [0, 4, 6, 8], 0),
      drawSeconds: pick(Number(p.drawSeconds), [60, 90, 120], 90),
      guessSeconds: pick(Number(p.guessSeconds), [30, 45, 60], 45),
    };
  },
  start(settings, ctx) {
    const players = shuffle(
      ctx.players.map((p) => p.id),
      ctx.rand,
    );
    const words = shuffle(PROMPTS, ctx.rand);
    return {
      settings,
      phase: "draw",
      phaseId: 1,
      timer: startTimer(settings.drawSeconds * 1000, ctx.now),
      players,
      step: 0,
      steps: chainSteps(settings.steps, players.length),
      chains: players.map((owner, i) => ({
        owner,
        entries: [{ kind: "word", author: null, text: words[i] }],
      })),
      submissions: {},
      replayChain: 0,
      replayEntry: 0,
    };
  },
  apply(s, actor, raw, ctx) {
    const a = obj(raw);
    if (Number(a.phaseId) !== s.phaseId)
      throw new GameError("That drawing has already been passed on.", 409);
    if (["pause", "resume", "addTime"].includes(str(a.type))) {
      host(ctx, actor);
      timerAction(s.timer, a, ctx.now);
      return;
    }
    if (a.type === "advance") {
      host(ctx, actor);
      if (s.phase === "draw" || s.phase === "guess") passOn(s, ctx);
      else if (s.phase === "replay") nextReplay(s, ctx);
      return;
    }
    if (a.type === "replay" && s.phase === "replay") {
      host(ctx, actor);
      const chain = Number(a.chain),
        entry = Number(a.entry);
      if (
        !Number.isInteger(chain) ||
        !s.chains[chain] ||
        !Number.isInteger(entry) ||
        entry < 0 ||
        entry >= s.chains[chain].entries.length
      )
        throw new GameError("Choose a valid replay frame.");
      s.replayChain = chain;
      s.replayEntry = entry;
      return;
    }
    if (a.type === "recapChain" && s.phase === "recap") {
      if (actor.kind !== "player" || !ctx.players.some((p) => p.id === actor.id))
        throw new GameError("You're not in this room.", 403);
      const chain = Number(a.chain);
      if (!Number.isInteger(chain) || !s.chains[chain])
        throw new GameError("Choose a valid chain.");
      s.recapChains ??= {};
      s.recapChains[actor.id] = chain;
      return;
    }
    if (
      actor.kind !== "player" ||
      !s.players.includes(actor.id) ||
      !ctx.players.some((p) => p.id === actor.id)
    )
      throw new GameError("You'll join the next game.", 403);
    if (actor.id in s.submissions)
      throw new GameError("Your contribution is already passed on.", 409);
    if (a.type === "draw" && s.phase === "draw") {
      s.submissions[actor.id] = {
        kind: "draw",
        author: actor.id,
        strokes: cleanStrokes(a.strokes),
        aspect: cleanAspect(a.aspect),
      };
      return;
    }
    if (a.type === "guess" && s.phase === "guess") {
      const text = clampText(a.text, 100);
      if (!text) throw new GameError("Write what you think it is.");
      s.submissions[actor.id] = { kind: "guess", author: actor.id, text };
      return;
    }
    throw new GameError("That action isn't available right now.", 409);
  },
  maintain(s, ctx) {
    // A paused pass stays put even if everyone finishes; resuming moves it on.
    if ((s.phase !== "draw" && s.phase !== "guess") || s.timer.pausedMs !== null) return;
    const active = s.players.filter(
      (id) => ctx.connected(id) && ctx.players.some((p) => p.id === id),
    );
    if (
      timerExpired(s.timer, ctx.now - DRAW_GRACE_MS) ||
      (active.length > 0 && active.every((id) => id in s.submissions))
    )
      passOn(s, ctx);
  },
  end(s, ctx) {
    phase(s, "recap", null, ctx);
  },
  finished: (s) => s.phase === "recap",
  winners: () => [],
  // Submitted work and rotation slots survive a removal. passOn records a
  // placeholder only if the removed player had not submitted this step.
  view,
};
