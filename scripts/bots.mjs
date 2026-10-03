// Fills a room with bot players for solo testing. Bots stay connected, write
// cards in Crowd mode, and vote randomly (sometimes switching sides).
// Usage: node scripts/bots.mjs CODE [count] [baseUrl]
const [code, count = "3", BASE = "http://localhost:3000"] = process.argv.slice(2);
if (!code) throw new Error("Usage: node scripts/bots.mjs CODE [count] [baseUrl]");
// BOT_OFFSET=4 picks different names (Eli, Fay, …) when earlier bots are still listed.
const OFFSET = Number(process.env.BOT_OFFSET ?? 0);
const NAMES = ["Ava", "Ben", "Cleo", "Dev", "Eli", "Fay", "Gus", "Hana"].slice(OFFSET).concat(["Ava", "Ben", "Cleo", "Dev"].slice(0, OFFSET));
const AVATARS = ["🦊", "🐸", "🦉", "🐙", "🦄", "🐼", "🐯", "🦖"];
const COLORS = ["#ff5fa2", "#6e8bff", "#3ee0a1", "#b57bff", "#ff7a45", "#4fd1ff", "#f5e663", "#ffb020"];

async function call(path, token, body) {
  const res = await fetch(BASE + path, {
    method: body ? "POST" : "GET",
    headers: { "Content-Type": "application/json", ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  return res.json();
}

// Seats are saved so re-running the script reuses the same bots instead of adding more.
import { existsSync, readFileSync, writeFileSync } from "node:fs";
const SAVE = `/tmp/sway-bots-${code}.json`;
const saved = existsSync(SAVE) ? JSON.parse(readFileSync(SAVE, "utf8")) : [];
const bots = [];
for (let i = 0; i < Number(count); i++) {
  let seat = saved[i];
  if (seat && (await call(`/api/rooms/${code}`, seat.token)).view) {
    console.log(`${seat.name} is back`);
  } else {
    seat = await call(`/api/rooms/${code}/join`, null, { name: NAMES[i], avatar: AVATARS[i], color: COLORS[i] });
    if (seat.error) throw new Error(seat.error);
    seat.name = NAMES[i];
    console.log(`${NAMES[i]} joined`);
  }
  bots.push({ ...seat, acted: new Set() });
}
writeFileSync(SAVE, JSON.stringify(bots.map(({ token, playerId, name }) => ({ token, playerId, name }))));
const botIds = new Set(bots.map((b) => b.playerId));

const coin = (p = 0.5) => Math.random() < p;
const pick = () => (coin() ? "A" : "B");
const any = (list) => list[Math.floor(Math.random() * list.length)];

// How a bot plays each game. `g` is the game's own view; `act` sends a game action.
const PLAY = {
  sway: async (bot, hub, g, act) => {
    if (g.phase === "opening_vote" && g.me?.canVote) await act({ type: "vote", phaseId: g.phaseId, side: pick() });
    else if (g.phase === "final_vote" && g.me?.canVote) {
      const was = g.me.openingVote ?? pick();
      await act({ type: "vote", phaseId: g.phaseId, side: coin(0.3) ? (was === "A" ? "B" : "A") : was });
    } else if (g.phase === "keep" && g.me?.canKeepVote) await act({ type: "keepVote", keep: coin(0.7) });
    else if (g.phase === "submit") {
      for (let n = g.me.submissions.length; n < g.settings.crowd.cardsPerPlayer; n++) {
        const versus = g.settings.crowd.format === "versus" || (g.settings.crowd.format === "any" && coin());
        const card = versus
          ? { format: "versus", sideA: `${bot.name}'s pet goldfish`, sideB: "A very determined toddler", context: "Three-round staring contest." }
          : { format: "position", text: `${bot.name} thinks naps should be mandatory for adults.` };
        await act({ type: "submit", id: `${bot.name}-${n}-${hub.gameNumber}`, card });
      }
    }
  },
};

setInterval(async () => {
  for (const bot of bots) {
    const { view: hub } = await call(`/api/rooms/${code}`, bot.token);
    if (!hub?.me) continue;
    // Bots never keep the host role: hand it to the first real person.
    if (hub.me.isHost) {
      const human = hub.players.find((p) => !botIds.has(p.id) && p.connected);
      if (human) {
        await call(`/api/rooms/${code}/action`, bot.token, { type: "passHost", playerId: human.id });
        console.log(`${bot.name} handed host to ${human.name}`);
      }
    }
    const g = hub.game?.view;
    if (!g || hub.game.finished) continue;
    const key = `${hub.gameNumber}:${g.meta.stageKey}`;
    if (bot.acted.has(key)) continue;
    if (coin()) continue; // stagger bots across polls
    const act = (action) => call(`/api/rooms/${code}/action`, bot.token, { type: "game", action });
    await PLAY[hub.game.id]?.(bot, hub, g, act, any);
    bot.acted.add(key);
  }
}, 1500);
