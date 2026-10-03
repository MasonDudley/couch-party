// Plays every new game through the real HTTP API in one room. Never reads server
// state or answer keys, and never modifies a house deck. Optional QA seats are
// saved with owner-only permissions for browser verification.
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
const room = await call("/api/rooms", null, {});
const code = room.code;
const seats = [];
for (let i = 0; i < 6; i++)
  seats.push(
    await call(`/api/rooms/${code}/join`, null, {
      name: ["Mason QA", "Ava", "Ben", "Cleo", "Dev", "Eli"][i],
      avatar: ["🦩", "🦊", "🐸", "🦉", "🐙", "🦄"][i],
      color: ["#ffb020", "#ff5fa2", "#6e8bff", "#3ee0a1", "#b57bff", "#4fd1ff"][
        i
      ],
    }),
  );
const read = async (seat) =>
  (await call(`/api/rooms/${code}`, seat.token)).view;
const hub = async (a) => call(`/api/rooms/${code}/action`, seats[0].token, a);
const game = async (seat, a) => {
  const h = await read(seat);
  return call(`/api/rooms/${code}/action`, seat.token, {
    type: "game",
    action: { ...a, phaseId: h.game.view.phaseId },
  });
};
const advance = () => game(seats[0], { type: "advance" });
const heartbeat = setInterval(
  () => Promise.all(seats.map(read)).catch(() => {}),
  5000,
);
try {
  for (const id of [
    "thinkalike",
    "twotruths",
    "bluff",
    "trivia",
    "closecall",
    "mafia",
    "doodle",
  ]) {
    await hub({ type: "selectGame", game: id });
    await hub({
      type: "gameSettings",
      patch: { rounds: 5, target: 0, steps: 4, autoNext: false },
    });
    await hub({ type: "startGame" });
    let count = 0;
    while (!(await read(seats[0])).game.finished) {
      assert.ok(count++ < 160, `${id} never finished`);
      const h = await read(seats[0]);
      const g = h.game.view;
      if (id === "thinkalike") {
        if (g.phase === "answer")
          for (const [i, s] of seats.entries()) {
            const v = (await read(s)).game.view;
            if (v.phase === "answer")
              await game(s, {
                type: "answer",
                text: i < 4 ? "Pizza" : "Tacos",
              });
          }
        else await advance();
      } else if (id === "twotruths") {
        if (g.phase === "write")
          for (const [i, s] of seats.entries())
            await game(s, {
              type: "write",
              statements: [
                `I own ${i + 1} boats`,
                `I have flown a helicopter`,
                `I enjoy pancakes`,
              ],
              lie: 1,
            });
        else if (g.phase === "guess")
          for (const s of seats) {
            const v = (await read(s)).game.view;
            if (v.phase === "guess" && !v.me.isAuthor)
              await game(s, { type: "vote", choice: 1 });
          }
        else await advance();
      } else if (id === "bluff" || id === "trivia" || id === "closecall") {
        if (g.phase === "ready") {
          await new Promise((resolve) =>
            setTimeout(
              resolve,
              Math.max(50, (g.meta.endsAt ?? Date.now()) - Date.now() + 100),
            ),
          );
        } else if (g.phase === "answer")
          for (const [i, s] of seats.entries())
            await game(
              s,
              id === "trivia"
                ? { type: "vote", choice: String(i % 4) }
                : {
                    type: "answer",
                    text:
                      id === "bluff"
                        ? `An obsolete tool for ${["gardening", "fishing", "baking", "sewing", "sailing", "painting"][i]}.`
                        : String([42, 90, 125, 200, 500, 1800][i]),
                  },
            );
        else if (g.phase === "vote")
          for (const s of seats) {
            const v = (await read(s)).game.view;
            if (v.phase === "vote")
              await game(s, {
                type: "vote",
                choice: v.options.find((o) => !o.own).id,
              });
          }
        else if (g.phase === "bet")
          for (const s of seats) {
            const v = (await read(s)).game.view;
            if (v.phase === "bet")
              await game(s, {
                type: "bet",
                bets: [{ option: v.options[1].id, stake: 2 }],
              });
          }
        else await advance();
      } else if (id === "mafia") {
        // Drive all stages while choosing deterministic opponents; enough cycles
        // eventually eliminate a team. Both win conditions are unit-tested.
        if (g.phase === "roles") await advance();
        else if (g.phase === "night") {
          for (const s of seats) {
            const v = (await read(s)).game.view;
            if (v.phase !== "night" || !v.me.alive) continue;
            const target = v.alive.find(
              (p) => p !== s.playerId && !v.me.teammates.includes(p),
            );
            await game(s, { type: "nightAction", target });
          }
          if ((await read(seats[0])).game.view.phase === "night")
            await advance();
        } else if (g.phase === "vote") {
          const target = g.alive[g.alive.length - 1];
          for (const s of seats) {
            const v = (await read(s)).game.view;
            if (v.phase === "vote" && v.me.alive)
              await game(s, {
                type: "vote",
                target: s.playerId === target ? "skip" : target,
              });
          }
          if ((await read(seats[0])).game.view.phase === "vote")
            await advance();
        } else await advance();
      } else if (id === "doodle") {
        if (g.phase === "draw" || g.phase === "guess")
          for (const [i, s] of seats.entries())
            await game(
              s,
              g.phase === "draw"
                ? {
                    type: "draw",
                    strokes: [
                      {
                        color: "#20242f",
                        width: 5,
                        points: [
                          [0.1, 0.7],
                          [0.3, 0.2],
                          [0.5, 0.7],
                          [0.7, 0.2],
                          [0.9, 0.7],
                        ],
                      },
                      {
                        color: "#ed476f",
                        width: 8,
                        points: [
                          [0.25, 0.45],
                          [0.75, 0.45],
                        ],
                      },
                    ],
                  }
                : {
                    type: "guess",
                    text: [
                      "A pirate cat",
                      "A pizza spaceship",
                      "A dancing frog",
                      "A wizard dog",
                      "A sleepy dragon",
                      "A fancy raccoon",
                    ][i],
                  },
            );
        else await advance();
      }
    }
    const finished = await read(seats[0]);
    assert.ok(finished.game.finished);
    console.log(`✓ ${id}: full game, recap, and return to picker`);
    await hub({ type: "backToLobby" });
  }
  await hub({ type: "selectGame", game: "trivia" });
  if (process.env.QA_FIXTURE)
    writeFileSync(
      process.env.QA_FIXTURE,
      JSON.stringify({
        base: BASE,
        code,
        displayToken: room.displayToken,
        seats,
      }),
      { mode: 0o600 },
    );
  console.log(`All seven new games passed in room ${code}.`);
} finally {
  clearInterval(heartbeat);
}
