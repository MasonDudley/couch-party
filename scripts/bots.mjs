// Fills a room with bot players for solo testing. Bots stay connected, write
// cards in Crowd mode, and vote randomly (sometimes switching sides).
// Usage: node scripts/bots.mjs CODE [count] [baseUrl]
const [code, count = "3", BASE = "http://localhost:3000"] = process.argv.slice(2);
if (!code) throw new Error("Usage: node scripts/bots.mjs CODE [count] [baseUrl]");
const NAMES = ["Ava", "Ben", "Cleo", "Dev", "Eli", "Fay", "Gus", "Hana"];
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

const bots = [];
for (let i = 0; i < Number(count); i++) {
  const seat = await call(`/api/rooms/${code}/join`, null, { name: NAMES[i], avatar: AVATARS[i], color: COLORS[i] });
  if (seat.error) throw new Error(seat.error);
  bots.push({ ...seat, name: NAMES[i], acted: new Set() });
  console.log(`${NAMES[i]} joined`);
}

const pick = () => (Math.random() < 0.5 ? "A" : "B");
setInterval(async () => {
  for (const bot of bots) {
    const { view } = await call(`/api/rooms/${code}`, bot.token);
    if (!view?.me) continue;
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
