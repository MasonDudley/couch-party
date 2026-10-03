// Verifies the synchronized automatic Trivia Night flow through the real API.
// Creates its own room and players. Never touches a user's existing room.
import assert from "node:assert/strict";
import { writeFileSync } from "node:fs";
const base = process.argv[2] ?? "http://localhost:3001";
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
async function api(path, token, body) {
  const r = await fetch(base + path, {
    method: body ? "POST" : "GET",
    headers: {
      "Content-Type": "application/json",
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  const data = await r.json();
  assert.ok(r.ok, data.error ?? String(r.status));
  return data;
}
const room = await api("/api/rooms", null, {});
const path = `/api/rooms/${room.code}`;
const seats = [];
for (const name of ["Mason QA", "Ava", "Ben"])
  seats.push(
    await api(path + "/join", null, { name, avatar: "🦊", color: "#ffb020" }),
  );
const read = async (token) => (await api(path, token)).view;
const hub = (a) => api(path + "/action", seats[0].token, a);
const game = async (seat, a) => {
  const v = await read(seat.token);
  return api(path + "/action", seat.token, {
    type: "game",
    action: { ...a, phaseId: v.game.view.phaseId },
  });
};
const heartbeat = setInterval(
  () => Promise.all(seats.map((s) => read(s.token))).catch(() => {}),
  3000,
);
async function phase(expected) {
  const until = Date.now() + 25000;
  while (Date.now() < until) {
    const v = await read(seats[0].token);
    if (v.game.view.phase === expected) return v;
    await sleep(200);
  }
  throw Error(`Timed out waiting for ${expected}`);
}
try {
  await hub({ type: "selectGame", game: "trivia" });
  await hub({
    type: "gameSettings",
    patch: {
      rounds: 5,
      packs: ["general"],
      seconds: 15,
      readySeconds: 3,
      revealSeconds: 5,
      autoNext: true,
    },
  });
  await hub({ type: "startGame" });
  let ready = await phase("ready");
  for (const token of [room.displayToken, ...seats.map((s) => s.token)]) {
    const v = (await read(token)).game.view;
    assert.equal(v.prompt, "");
    assert.deepEqual(v.options, []);
    assert.equal(v.answer, null);
  }
  console.log("✓ question hidden on all screens during ready countdown");
  const seen = new Set();
  for (let round = 1; round <= 5; round++) {
    const v = await phase("answer"),
      g = v.game.view;
    assert.equal(g.round, round);
    assert.ok(!seen.has(g.prompt));
    seen.add(g.prompt);
    for (const seat of seats)
      await game(seat, { type: "vote", choice: g.options[0].id });
    let revealed = await phase("reveal");
    assert.ok(revealed.game.view.answer);
    assert.ok(revealed.game.view.options.some((o) => o.truth));
    if (round === 1) {
      await game(seats[0], { type: "pause" });
      await sleep(5500);
      assert.equal((await read(seats[0].token)).game.view.phase, "reveal");
      await game(seats[0], { type: "resume" });
      console.log("✓ paused reveal waits until the host resumes");
    }
    if (round < 5) {
      ready = await phase("ready");
      assert.equal(ready.game.view.round, round + 1);
      assert.equal(ready.game.view.prompt, "");
    }
    console.log(
      `✓ question ${round}: answer locks, reveal, and automatic ${round === 5 ? "finale" : "next countdown"}`,
    );
  }
  const recap = await phase("recap");
  assert.equal(recap.game.finished, true);
  assert.equal(recap.players.length, 3);
  await hub({ type: "backToLobby" });
  assert.equal((await read(seats[0].token)).game, null);
  console.log("Automatic trivia passed in room", room.code);
  if (process.env.QA_FIXTURE)
    writeFileSync(
      process.env.QA_FIXTURE,
      JSON.stringify({
        base,
        code: room.code,
        displayToken: room.displayToken,
        seats,
      }),
      { mode: 0o600 },
    );
} finally {
  clearInterval(heartbeat);
}
