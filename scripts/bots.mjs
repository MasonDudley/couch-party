import { planGolf } from "./golf-ai.mjs";
import { planPool, placeCue } from "./pool-ai.mjs";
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

// Bots use only the same public/private view their own phone receives.
const ARCADE = [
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
];
for (const id of ARCADE)
  PLAY[id] = async (bot, hub, g, act) => {
    if (g.phase === "study") {
      bot.memory = [...g.board];
      return;
    }
    if (
      g.phase !== "play" ||
      !g.me?.canPlay ||
      g.me.done ||
      g.meta.pausedMs !== null
    )
      return;
    const send = (a) => act({ ...a, phaseId: g.phaseId });
    if (id === "tiletangle") {
      const positions = g.letters.map(() => -1);
      for (const [cell, c] of [..."PLANET"].entries())
        positions[
          g.letters.findIndex((x, i) => x === c && positions[i] === -1)
        ] = cell;
      await send({
        type: "layout",
        positions,
        revision: g.me.revision + 1,
        final: true,
      });
    } else if (id === "memorydash")
      await send({
        type: "memory",
        values: bot.memory ?? g.me.memory,
        final: true,
      });
    else if (id === "codebreak")
      await send({
        type: "guess",
        digits: Array.from(
          { length: g.codeLength },
          () => 1 + Math.floor(Math.random() * 6),
        ),
        attempt: g.me.guesses.length,
      });
    else if (id === "quicksort")
      await send({
        type: "order",
        order: [...g.items].sort(() => Math.random() - 0.5).map((x) => x.id),
        final: true,
      });
    else if (id === "categorysprint") {
      const words = {
        B: ["Bear", "Bat", "Bird", "Bread"],
        S: ["Snake", "Shark", "Singer", "Spoon"],
        C: ["Cat", "Chair", "Coffee"],
        P: ["Pizza", "Pasta", "Piano"],
        T: ["Table", "Train", "Truck"],
        M: ["Miami", "Milk", "Money"],
        R: ["River", "Rock", "Rain"],
      };
      const word = (words[g.letter] ?? []).find((x) => !g.me.words.includes(x));
      if (word) await send({ type: "category", text: word });
      else await send({ type: "finish" });
    } else if (id === "patternpanic") {
      if (g.me.watchAt === null) {
        const response = await send({ type: "watch", level: g.me.level });
        bot.pattern = response.view?.game?.view?.me?.sequence;
      } else if (!g.me.watching)
        await send({
          type: "pattern",
          level: g.me.level,
          values: bot.pattern ?? Array(g.me.level).fill(0),
        });
    } else if (id === "taptarget") {
      const index = Math.floor((g.now - g.startedAt) / g.tapWindow),
        frame = g.tapDeck[index];
      if (frame && !(String(index) in g.me.tapAttempts))
        await send({
          type: "tap",
          index,
          cell: coin(0.8)
            ? frame.cells.indexOf(frame.target)
            : Math.floor(Math.random() * 12),
        });
    } else if (id === "riskit") {
      if (g.me.riskDecision)
        await send({
          type: coin(0.6) ? "bank" : "risk",
          question: g.me.riskIndex,
        });
      else
        await send({
          type: "riskVote",
          question: g.me.riskIndex,
          choice: Math.floor(Math.random() * 4),
        });
    } else if (id === "wordrush") {
      const candidates = [
        "cat",
        "dog",
        "car",
        "art",
        "star",
        "rat",
        "ate",
        "eat",
        "tea",
        "ear",
        "are",
        "one",
        "ten",
        "net",
        "red",
        "run",
        "sun",
        "sea",
        "see",
        "tree",
        "line",
        "tone",
        "stone",
        "rain",
        "train",
        "play",
        "plane",
      ];
      function find(word, path = []) {
        if (path.length === word.length) return path;
        for (let i = 0; i < g.board.length; i++)
          if (
            g.board[i].toLowerCase() === word[path.length] &&
            !path.includes(i)
          ) {
            const last = path.at(-1);
            if (
              last === undefined ||
              (Math.abs((i % 5) - (last % 5)) <= 1 &&
                Math.abs(Math.floor(i / 5) - Math.floor(last / 5)) <= 1)
            ) {
              const next = find(word, [...path, i]);
              if (next) return next;
            }
          }
        return null;
      }
      for (const word of candidates.filter((w) => !g.me.words.includes(w))) {
        const path = find(word);
        if (path) {
          await send({ type: "word", path });
          return;
        }
      }
      await send({ type: "finish" });
    } else if (id === "oneletter") {
      const routes = {
        cold: ["wold", "wald", "ward", "warm"],
        head: ["tead", "teal", "taal", "tail"],
        cat: ["cot", "dot", "dog"],
        hit: ["cit", "cot", "cog"],
        lead: ["load", "goad", "gold"],
        love: ["hove", "have", "hate"],
        rock: ["sock", "sack", "sank", "sand"],
        milk: ["mile", "male", "make", "cake"],
        bird: ["birk", "firk", "fisk", "fish"],
        game: ["came", "cams", "caas", "chas", "chay", "clay", "play"],
      };
      const word = routes[g.start]?.[g.me.chain.length - 1];
      if (word) {
        const response = await send({ type: "ladder", word });
        if (response.error) await send({ type: "finish" });
      } else await send({ type: "finish" });
    }
  };

PLAY.minigolf = async (bot, hub, g, act) => {
  if(g.phase!=="play" || !g.canPlay || !g.me || g.me.done || g.me.until>g.now || g.meta.pausedMs!==null) return;
  await act({type:"shoot",phaseId:g.phaseId,stroke:g.me.strokes,...planGolf(g.me.ball,g.course,g.now+350-g.courseEpoch)});
};
PLAY.pool = async (bot, hub, g, act) => {
  if(!g.canShoot) return;
  await act(g.ballInHand ? {type:"place",phaseId:g.phaseId,...placeCue(g.balls)} : {type:"shoot",phaseId:g.phaseId,...planPool(g)});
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
      if (bot.acted.has(key) && !([...ARCADE,"pool","minigolf"].includes(hub.game.id))) continue;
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
