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

const pick = () => (Math.random() < 0.5 ? "A" : "B");
setInterval(async () => {
  for (const bot of bots) {
    const { view } = await call(`/api/rooms/${code}`, bot.token);
    if (!view?.me) continue;
    // Bots never keep the host role: hand it to the first real person.
    if (view.me.isHost) {
      const human = view.players.find((p) => !botIds.has(p.id) && p.connected);
      if (human) {
        await call(`/api/rooms/${code}/action`, bot.token, { type: "passHost", playerId: human.id });
        console.log(`${bot.name} handed host to ${human.name}`);
      }
    }
    const key = `${view.phase}:${view.phaseId}`;
    if (bot.acted.has(key)) continue;
    const delay = Math.random() < 0.5;
    if (delay) continue; // stagger bots across polls
    if (view.phase === "opening_vote" && view.me.canVote) {
      await call(`/api/rooms/${code}/action`, bot.token, { type: "vote", phaseId: view.phaseId, side: pick() });
    } else if (view.phase === "final_vote" && view.me.canVote) {
      const keep = view.me.openingVote ?? pick();
      const side = Math.random() < 0.3 ? (keep === "A" ? "B" : "A") : keep;
      await call(`/api/rooms/${code}/action`, bot.token, { type: "vote", phaseId: view.phaseId, side });
    } else if (view.phase === "keep" && view.me.canKeepVote) {
      await call(`/api/rooms/${code}/action`, bot.token, { type: "keepVote", keep: Math.random() < 0.7 });
    } else if (view.phase === "submit") {
      for (let n = view.me.submissions.length; n < view.settings.crowd.cardsPerPlayer; n++) {
        const versus = view.settings.crowd.format === "versus" || (view.settings.crowd.format === "any" && Math.random() < 0.5);
        const card = versus
          ? { format: "versus", sideA: `${bot.name}'s pet goldfish`, sideB: "A very determined toddler", context: "Three-round staring contest." }
          : { format: "position", text: `${bot.name} thinks naps should be mandatory for adults.` };
        await call(`/api/rooms/${code}/action`, bot.token, { type: "submit", id: `${bot.name}-${n}-${view.gameNumber}`, card });
      }
    }
    bot.acted.add(key);
  }
}, 1500);
