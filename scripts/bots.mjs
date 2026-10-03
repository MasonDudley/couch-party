// Fills a room with bot players for solo testing. Bots stay connected, write
// cards in Crowd mode, and vote randomly (sometimes switching sides).
// Usage: node scripts/bots.mjs CODE [count] [baseUrl]
const [code, count = "3", BASE = "http://localhost:3000"] =
  process.argv.slice(2);
if (!code)
  throw new Error("Usage: node scripts/bots.mjs CODE [count] [baseUrl]");
// BOT_OFFSET=4 picks different names (Eli, Fay, …) when earlier bots are still listed.
const OFFSET = Number(process.env.BOT_OFFSET ?? 0);
const NAMES = [
  "Ava",
  "Ben",
  "Cleo",
  "Dev",
  "Eli",
  "Fay",
  "Gus",
  "Hana",
  "Iris",
  "Jules",
  "Kai",
  "Lev",
]
  .slice(OFFSET)
  .concat(["Ava", "Ben", "Cleo", "Dev"].slice(0, OFFSET));
const AVATARS = ["🦊", "🐸", "🦉", "🐙", "🦄", "🐼", "🐯", "🦖"];
const COLORS = [
  "#ff5fa2",
  "#6e8bff",
  "#3ee0a1",
  "#b57bff",
  "#ff7a45",
  "#4fd1ff",
  "#f5e663",
  "#ffb020",
];

async function call(path, token, body) {
  const res = await fetch(BASE + path, {
    method: body ? "POST" : "GET",
    headers: {
      "Content-Type": "application/json",
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  return res.json();
}

// Seats are saved so re-running the script reuses the same bots instead of adding more.
import { existsSync, readFileSync, writeFileSync } from "node:fs";
const SAVE = `/tmp/couch-party-bots-${code}.json`;
const saved = existsSync(SAVE) ? JSON.parse(readFileSync(SAVE, "utf8")) : [];
const bots = [];
for (let i = 0; i < Number(count); i++) {
  let seat = saved[i];
  if (seat && (await call(`/api/rooms/${code}`, seat.token)).view) {
    console.log(`${seat.name} is back`);
  } else {
    seat = await call(`/api/rooms/${code}/join`, null, {
      name: NAMES[i],
      avatar: AVATARS[i % AVATARS.length],
      color: COLORS[i % COLORS.length],
    });
    if (seat.error) throw new Error(seat.error);
    seat.name = NAMES[i];
    console.log(`${NAMES[i]} joined`);
  }
  bots.push({ ...seat, acted: new Set() });
}
writeFileSync(
  SAVE,
  JSON.stringify(
    bots.map(({ token, playerId, name }) => ({ token, playerId, name })),
  ),
);
const botIds = new Set(bots.map((b) => b.playerId));

const coin = (p = 0.5) => Math.random() < p;
const pick = () => (coin() ? "A" : "B");
const any = (list) => list[Math.floor(Math.random() * list.length)];

const HERD = [
  "pizza",
  "dogs",
  "red",
  "blue",
  "summer",
  "pepperoni",
  "Spider-Man",
  "pancakes",
  "chocolate",
  "Christmas",
];

// How a bot plays each game. `g` is the game's own view; `act` sends a game action.
const FACTS = [
  "I've been skydiving",
  "I can juggle four balls",
  "I once ate a whole pizza alone",
  "I've never seen Star Wars",
  "I was born on a holiday",
  "I've met a president",
  "I can speak three languages",
  "I've been on TV",
];
const PLAY = {
  bluff: async (bot, hub, g, act) => {
    if (g.phase === "answer" && g.me?.canPlay && !g.me.answer)
      await act({
        type: "answer",
        phaseId: g.phaseId,
        text: `An old word for ${bot.name}'s favorite fishing tool.`,
      });
    else if (g.phase === "vote" && g.me?.canPlay && g.me.choice === null)
      await act({
        type: "vote",
        phaseId: g.phaseId,
        choice: any(g.options.filter((o) => !o.own)).id,
      });
  },
  trivia: async (bot, hub, g, act) => {
    if (g.phase === "answer" && g.me?.canPlay && g.me.choice === null)
      await act({
        type: "vote",
        phaseId: g.phaseId,
        choice: any(g.options).id,
      });
  },
  closecall: async (bot, hub, g, act) => {
    if (g.phase === "answer" && g.me?.canPlay && !g.me.answer)
      await act({
        type: "answer",
        phaseId: g.phaseId,
        text: String(Math.floor(Math.random() * 2000)),
      });
    else if (g.phase === "bet" && g.me?.canPlay && !g.me.bets)
      await act({
        type: "bet",
        phaseId: g.phaseId,
        bets: [{ option: any(g.options).id, stake: 2 }],
      });
  },
  mafia: async (bot, hub, g, act) => {
    if (g.phase === "roles" && g.me?.role && !g.me.ready)
      await act({ type: "ready", phaseId: g.phaseId });
    else if (g.phase === "night" && g.me?.alive && !g.me.ready)
      await act({
        type: "nightAction",
        phaseId: g.phaseId,
        target: any(
          g.alive.filter(
            (id) => id !== bot.playerId && !g.me.teammates.includes(id),
          ),
        ),
      });
    else if (g.phase === "vote" && g.me?.alive && !g.me.vote)
      await act({
        type: "vote",
        phaseId: g.phaseId,
        target: any(g.alive.filter((id) => id !== bot.playerId)),
      });
  },
  doodle: async (bot, hub, g, act) => {
    if (!g.me?.canPlay || g.me.submission) return;
    if (g.phase === "draw")
      await act({
        type: "draw",
        phaseId: g.phaseId,
        strokes: [
          {
            color: "#20242f",
            width: 5,
            points: [
              [0.2, 0.7],
              [0.5, 0.2],
              [0.8, 0.7],
              [0.2, 0.7],
            ],
          },
        ],
      });
    else if (g.phase === "guess")
      await act({
        type: "guess",
        phaseId: g.phaseId,
        text: any([
          "A wizard's hat",
          "A pizza slice",
          "A tiny mountain",
          "A spaceship",
        ]),
      });
  },
  twotruths: async (bot, hub, g, act) => {
    if (g.phase === "write" && !g.me?.entry) {
      const facts = [...FACTS]
        .sort(() => Math.random() - 0.5)
        .slice(0, 3)
        .map((f) => `${f} (${bot.name})`);
      await act({
        type: "write",
        statements: facts,
        lie: Math.floor(Math.random() * 3),
      });
    } else if (g.phase === "guess" && !g.me?.isAuthor && g.me?.vote === null) {
      await act({
        type: "vote",
        phaseId: g.phaseId,
        choice: Math.floor(Math.random() * 3),
      });
    }
  },
  thinkalike: async (bot, hub, g, act) => {
    if (g.phase === "answer" && g.me?.canAnswer && !g.me.answer)
      await act({ type: "answer", text: coin(0.6) ? "pizza" : any(HERD) });
  },
  sway: async (bot, hub, g, act) => {
    if (g.phase === "opening_vote" && g.me?.canVote)
      await act({ type: "vote", phaseId: g.phaseId, side: pick() });
    else if (g.phase === "final_vote" && g.me?.canVote) {
      const was = g.me.openingVote ?? pick();
      await act({
        type: "vote",
        phaseId: g.phaseId,
        side: coin(0.3) ? (was === "A" ? "B" : "A") : was,
      });
    } else if (g.phase === "keep" && g.me?.canKeepVote)
      await act({ type: "keepVote", keep: coin(0.7) });
    else if (g.phase === "submit") {
      for (
        let n = g.me.submissions.length;
        n < g.settings.crowd.cardsPerPlayer;
        n++
      ) {
        const versus =
          g.settings.crowd.format === "versus" ||
          (g.settings.crowd.format === "any" && coin());
        const card = versus
          ? {
              format: "versus",
              sideA: `${bot.name}'s pet goldfish`,
              sideB: "A very determined toddler",
              context: "Three-round staring contest.",
            }
          : {
              format: "position",
              text: `${bot.name} thinks naps should be mandatory for adults.`,
            };
        await act({
          type: "submit",
          id: `${bot.name}-${n}-${hub.gameNumber}`,
          card,
        });
      }
    }
  },
};

let polling = false;
setInterval(async () => {
  if (polling) return;
  polling = true;
  try {
    for (const bot of bots) {
      const { view: hub } = await call(`/api/rooms/${code}`, bot.token);
      if (!hub?.me) continue;
      // Bots never keep the host role: hand it to the first real person.
      if (hub.me.isHost) {
        const human = hub.players.find((p) => !botIds.has(p.id) && p.connected);
        if (human) {
          await call(`/api/rooms/${code}/action`, bot.token, {
            type: "passHost",
            playerId: human.id,
          });
          console.log(`${bot.name} handed host to ${human.name}`);
        }
      }
      const g = hub.game?.view;
      if (!g || hub.game.finished) continue;
      const key = `${hub.gameNumber}:${g.meta.stageKey}`;
      if (bot.acted.has(key)) continue;
      if (coin()) continue; // stagger bots across polls
      const act = (action) =>
        call(`/api/rooms/${code}/action`, bot.token, { type: "game", action });
      await PLAY[hub.game.id]?.(bot, hub, g, act, any);
      bot.acted.add(key);
    }
  } catch (err) {
    console.error("Bot poll:", err.message);
  } finally {
    polling = false;
  }
}, 1500);
