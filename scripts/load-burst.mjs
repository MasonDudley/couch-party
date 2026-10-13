// Write-contention check: a full room answering Trivia in the same instant,
// while every phone also polls. Each answer is a compare-and-set write on one
// room row, so this is the worst case for "The room is busy" errors.
//
//   node scripts/load-burst.mjs http://localhost:3001 [players=12] [rounds=3]
//
// Creates its own phones-only room; never touches an existing one. Point it at a
// server backed by Supabase (not the in-memory dev store) for a realistic test,
// and expect it to create one room there (cleaned up by the nightly cron).
import assert from "node:assert/strict";

const base = process.argv[2] ?? "http://localhost:3001";
const players = Number(process.argv[3] ?? 12);
const rounds = Number(process.argv[4] ?? 3);
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function call(path, token, body) {
  const started = performance.now();
  const r = await fetch(base + path, {
    method: body ? "POST" : "GET",
    headers: { "Content-Type": "application/json", ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  const data = await r.json();
  return { ok: r.ok, status: r.status, data, ms: performance.now() - started };
}
async function api(path, token, body) {
  const res = await call(path, token, body);
  assert.ok(res.ok, res.data.error ?? String(res.status));
  return res.data;
}

const room = await api("/api/rooms", null, { noTv: true });
const path = `/api/rooms/${room.code}`;
const seats = [];
for (let i = 0; i < players; i++)
  seats.push(await api(`${path}/join`, null, { name: `Bot ${i + 1}`, avatar: "🤖", color: "#6e8bff" }));
const host = seats[0];
const read = async (token) => (await api(path, token)).view;
const hub = (a) => api(`${path}/action`, host.token, a);

// Every phone polls about once a second, like a room without realtime.
let polling = true;
const pollers = seats.map(async (s, i) => {
  await sleep(i * 80);
  while (polling) {
    await call(path, s.token).catch(() => {});
    await sleep(1000 + Math.random() * 200);
  }
});

async function phase(expected) {
  const until = Date.now() + 30000;
  while (Date.now() < until) {
    const v = await read(host.token);
    if (v.game?.view.phase === expected) return v;
    await sleep(100);
  }
  throw Error(`Timed out waiting for ${expected}`);
}

const results = [];
try {
  await hub({ type: "selectGame", game: "trivia" });
  await hub({ type: "gameSettings", patch: { rounds: Math.max(5, rounds), seconds: 25, readySeconds: 3, autoNext: false } });
  await hub({ type: "startGame" });
  for (let round = 1; round <= rounds; round++) {
    const v = await phase("answer");
    const { phaseId, options } = v.game.view;
    // Everyone taps at once.
    const burst = await Promise.all(
      seats.map((s) =>
        call(`${path}/action`, s.token, {
          type: "game",
          action: { type: "vote", phaseId, choice: options[Math.floor(Math.random() * options.length)].id },
        }),
      ),
    );
    results.push(...burst);
    const failed = burst.filter((r) => !r.ok);
    const slowest = Math.max(...burst.map((r) => r.ms));
    console.log(
      `Round ${round}: ${burst.length - failed.length}/${burst.length} answers saved, slowest ${Math.round(slowest)} ms` +
        (failed.length ? ` · failures: ${[...new Set(failed.map((r) => r.data.error ?? r.status))].join("; ")}` : ""),
    );
    await phase("reveal");
    if (round < rounds) await hub({ type: "game", action: { type: "advance", phaseId: (await read(host.token)).game.view.phaseId } });
  }
} finally {
  polling = false;
  await Promise.all(pollers);
}

const failed = results.filter((r) => !r.ok).length;
const sorted = results.map((r) => r.ms).sort((a, b) => a - b);
console.log(
  `${results.length - failed}/${results.length} answers saved in room ${room.code} · median ${Math.round(sorted[sorted.length >> 1])} ms · p95 ${Math.round(sorted[Math.floor(sorted.length * 0.95)])} ms`,
);
process.exit(failed ? 1 : 0);
