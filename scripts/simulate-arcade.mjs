// Exercise every arcade game through public HTTP views, without answer keys.
import assert from "node:assert/strict";
import { writeFileSync } from "node:fs";
const BASE = process.argv[2] ?? "http://localhost:3001";
async function call(path, token, body) {
  const res = await fetch(BASE + path, {
    method: body ? "POST" : "GET",
    headers: {
      "Content-Type": "application/json",
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  const data = await res.json();
  assert.ok(res.ok, `${path}: ${data.error ?? res.status}`);
  return data;
}
const room = await call("/api/rooms", null, {}),
  seats = [];
for (let i = 0; i < 3; i++)
  seats.push(
    await call(`/api/rooms/${room.code}/join`, null, {
      name: `Arcade QA ${i + 1}`,
      avatar: "🎮",
      color: "#4fd1ff",
    }),
  );
const read = async (i = 0) =>
  (await call(`/api/rooms/${room.code}`, seats[i].token)).view;
const hub = async (action) =>
  (await call(`/api/rooms/${room.code}/action`, seats[0].token, action)).view;
const game = async (i, action) =>
  (
    await call(`/api/rooms/${room.code}/action`, seats[i].token, {
      type: "game",
      action: { ...action, phaseId: (await read(i)).game.view.phaseId },
    })
  ).view;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const heartbeat = setInterval(
  () => Promise.all(seats.map((_, i) => read(i))).catch(() => {}),
  4000,
);
try {
  for (const id of [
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
  ]) {
    await hub({ type: "selectGame", game: id });
    await hub({
      type: "gameSettings",
      patch: { rounds: 3, seconds: 30, autoNext: false },
    });
    await hub({ type: "startGame" });
    for (let round = 1; round <= 3; round++) {
      let g = (await read()).game.view;
      assert.equal(g.phase, "ready");
      await sleep(5200);
      g = (await read()).game.view;
      if (g.phase === "study") {
        for (const seat of seats) seat.memory = [...g.board];
        await sleep(12200);
        g = (await read()).game.view;
        assert.deepEqual(g.board, []);
      }
      assert.equal(g.phase, "play");
      const tv = (await call(`/api/rooms/${room.code}`, room.displayToken)).view
        .game.view;
      assert.equal(tv.me, null);
      assert.deepEqual(tv.code, []);
      assert.deepEqual(tv.sequence, []);
      assert.deepEqual(tv.riskAnswers, []);
      assert.deepEqual(tv.sortAnswer, []);
      for (let i = 0; i < seats.length; i++) {
        const v = (await read(i)).game.view;
        if (id === "tiletangle") {
          const positions = v.letters.map(() => -1);
          for (const [cell, c] of [..."PLANET"].entries()) {
            const tile = v.letters.findIndex(
              (x, j) => x === c && positions[j] === -1,
            );
            positions[tile] = cell;
          }
          await game(i, { type: "layout", positions, revision: 1 });
        }
        if (id === "categorysprint")
          await game(i, { type: "category", text: `${v.letter} sample ${i}` });
        if (id === "memorydash")
          await game(i, { type: "memory", values: seats[i].memory });
        if (id === "codebreak")
          await game(i, {
            type: "guess",
            digits: Array(v.codeLength).fill(1),
            attempt: 0,
          });
        if (id === "quicksort")
          await game(i, { type: "order", order: v.items.map((x) => x.id) });
        if (id === "patternpanic") await game(i, { type: "watch", level: 1 });
        if (id === "taptarget") {
          const index = Math.floor((v.now - v.startedAt) / v.tapWindow),
            frame = v.tapDeck[index];
          await game(i, {
            type: "tap",
            index,
            cell: frame.cells.indexOf(frame.target),
          });
        }
        if (id === "riskit") {
          assert.ok(!("correct" in v.me.riskQuestion));
          await game(i, { type: "riskVote", question: 0, choice: i });
          const next = (await read(i)).game.view;
          if (next.me.riskDecision && !next.me.done)
            await game(i, { type: "bank", question: 0 });
        }
      }
      if (id === "patternpanic") {
        await sleep(1500);
        for (let i = 0; i < seats.length; i++)
          await game(i, { type: "pattern", level: 1, values: [0] });
      }
      if ((await read()).game.view.phase === "play")
        await game(0, { type: "advance" });
      if ((await read()).game.view.phase === "judge")
        await game(0, { type: "advance" });
      g = (await read()).game.view;
      assert.equal(g.phase, "reveal");
      if (id === "tiletangle") assert.equal(g.gains[seats[0].playerId], 3);
      if (id === "memorydash") assert.ok(g.gains[seats[0].playerId] >= 110);
      await game(0, { type: "advance" });
    }
    assert.equal((await read()).game.finished, true);
    await hub({ type: "backToLobby" });
    console.log(
      `✓ ${id}: three rounds, private views, scoring, recap and lobby`,
    );
  }
  if (process.env.QA_FIXTURE)
    writeFileSync(process.env.QA_FIXTURE, JSON.stringify({ room, seats }), {
      mode: 0o600,
    });
} finally {
  clearInterval(heartbeat);
}
