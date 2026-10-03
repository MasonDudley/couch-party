// End-to-end smoke test against a running server: a display plus N bot phones
// pick Sway in the hub and play a full Crowd-mode game through the HTTP API.
// Usage: node scripts/simulate.mjs [baseUrl] [players]
const BASE = process.argv[2] ?? "http://localhost:3000";
const N = Number(process.argv[3] ?? 4);

async function call(path, { token, body, method } = {}) {
  const res = await fetch(BASE + path, {
    method: method ?? (body ? "POST" : "GET"),
    headers: { "Content-Type": "application/json", ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  const json = await res.json();
  if (!res.ok) throw new Error(`${path} ${res.status}: ${json.error}`);
  return json;
}
const assert = (cond, msg) => {
  if (!cond) throw new Error(`Assertion failed: ${msg}`);
  console.log(`  ✓ ${msg}`);
};

const HOUSE_KEY = `simulation-${crypto.randomUUID()}`;
const room = await call("/api/rooms", { body: { houseKey: HOUSE_KEY } });
console.log(`Room ${room.code}, join at ${room.joinOrigin}`);
const players = [];
for (let i = 0; i < N; i++) {
  players.push(await call(`/api/rooms/${room.code}/join`, { body: { name: `Bot ${i}`, avatar: "🤖", color: "#ffb020" } }));
}
const hubView = async (i) => (await call(`/api/rooms/${room.code}`, { token: players[i].token })).view;
const tv = async () => (await call(`/api/rooms/${room.code}`, { token: room.displayToken })).view;
const hub = async (i, action) => (await call(`/api/rooms/${room.code}/action`, { token: players[i].token, body: action })).view;
const game = async (i, action) => (await hub(i, { type: "game", action })).game?.view;
const view = async (i) => (await hubView(i)).game?.view;
for (let i = 0; i < N; i++) await hubView(i); // mark everyone present

let h = await hubView(0);
assert(h.me.isHost, "first player is host");
assert(h.game === null && h.selectedGame === "sway", "lobby starts with Sway selected");
await hub(1, { type: "startGame" }).then(
  () => assert(false, "non-host cannot start"),
  (e) => assert(/host/i.test(e.message), "non-host start rejected"),
);

await hub(0, { type: "gameSettings", patch: { mode: "crowd", rounds: 0, crowd: { cardsPerPlayer: 1, format: "any", pool: "mixed" }, decks: ["marvel"], maxHeat: 1 } });
let v = (await hub(0, { type: "startGame" })).game.view;
assert(v.phase === "submit", "crowd mode opens submissions");
for (let i = 0; i < N; i++) {
  const card = i % 2 ? { format: "versus", sideA: `Hero ${i}`, sideB: `Villain ${i}`, context: "Arena" } : { format: "position", text: `Statement number ${i}` };
  await game(i, { type: "submit", id: `sub-${i}`, card });
}
let t = await tv();
assert(t.game.view.submitProgress.done === N, "display sees submission progress");
assert(!JSON.stringify(t).includes("Statement number"), "display never sees submission text");
v = await game(0, { type: "beginReview", phaseId: t.game.view.phaseId });
assert(v.host.review.length === N, "host sees the review queue with authors");
for (const item of v.host.review) await game(0, { type: "review", id: item.id, status: "approved" });
v = await game(0, { type: "finishReview", phaseId: v.phaseId });
assert(v.phase === "opening_vote", "game starts after review");
const total = v.round.total;
console.log(`  playing ${total} cards`);

let keptAny = false;
for (let r = 0; r < total; r++) {
  v = await view(0);
  assert(v.phase === "opening_vote", `card ${r + 1}: opening vote`);
  for (let i = 0; i < N; i++) await game(i, { type: "vote", phaseId: v.phaseId, side: i < N / 2 ? "A" : "B" });
  t = await tv();
  const tg = t.game.view;
  assert(tg.phase === "split" && tg.round.split.a + tg.round.split.b === N, `card ${r + 1}: split revealed after all votes`);
  assert(!JSON.stringify(t).includes('"openingVote":"'), `card ${r + 1}: display has no individual votes`);
  v = await game(0, { type: "advance", phaseId: tg.phaseId });
  v = await game(0, { type: "advance", phaseId: v.phaseId });
  assert(v.phase === "final_vote", `card ${r + 1}: final vote`);
  for (let i = 0; i < N; i++) await game(i, { type: "vote", phaseId: v.phaseId, side: i === N - 1 ? "A" : i < N / 2 ? "A" : "B" });
  v = await view(0);
  assert(v.phase === "result" && v.round.result.movedToA === 1, `card ${r + 1}: one conversion counted`);
  v = await game(0, { type: "advance", phaseId: v.phaseId });
  if (v.phase === "keep") {
    for (let i = 0; i < N; i++) {
      const pv = await view(i);
      if (pv.me.canKeepVote) await game(i, { type: "keepVote", keep: true });
    }
    v = await view(0);
    assert(v.round.keep.resolved && v.round.keep.kept, `card ${r + 1}: custom card kept`);
    keptAny = true;
    v = await game(0, { type: "advance", phaseId: v.phaseId });
  }
}
t = await tv();
assert(t.game.finished && t.game.view.phase === "recap", "game reaches the recap");
assert(t.game.view.recap.scores.length === N, "recap lists every player");
assert(keptAny && t.game.view.recap.kept.length > 0, "recap lists kept cards");
assert(t.players.some((p) => p.trophies > 0), "winners get a trophy");
const house = await call("/api/house", { token: HOUSE_KEY });
assert(house.cards.length === t.game.view.recap.kept.length, "kept cards persisted to the house deck");
h = await hub(0, { type: "backToLobby" });
assert(h.game === null && h.players.length === N, "back to the game picker with everyone still in the room");
console.log("\nAll good ✔");

// Clean up this run's house deck so test runs don't leave data behind.
for (const c of house.cards) await call(`/api/house?id=${c.houseCardId}`, { token: HOUSE_KEY, method: "DELETE" });
