// Browser QA for the post-game feedback sticker in a phones-only room: a host
// phone and a guest phone (real UI) plus bots play games to the end. Checks the
// sticker appears on both phones, that sending and skipping work, and that the
// leaderboard and host buttons stay usable. Screenshots: /tmp/qa/feedback/.
//
// Usage: BASE=http://localhost:3001 node scripts/qa-feedback.mjs [games=quicksort,taptarget,trivia]
// Needs an in-memory server (empty Supabase variables) so /api/feedback is open.
import assert from "node:assert/strict";
import puppeteer from "puppeteer-core";
import { spawn } from "node:child_process";
import { mkdirSync } from "node:fs";

const BASE = process.env.BASE ?? "http://localhost:3001";
const games = (process.argv[2] ?? "quicksort,taptarget,trivia").split(",");
const OUT = "/tmp/qa/feedback";
mkdirSync(OUT, { recursive: true });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const STICKER = "section[aria-label^='Feedback on']";

const browser = await puppeteer.launch({
  executablePath: process.env.CHROME ?? "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
  headless: true,
  args: ["--no-sandbox"],
});
const problems = [];
async function newPhone(label) {
  // Separate contexts: each phone keeps its own seat in localStorage.
  const page = await (await browser.createIncognitoBrowserContext()).newPage();
  page.on("pageerror", (e) => problems.push(`${label} pageerror: ${e.message}`));
  page.on("console", (m) => m.type() === "error" && !/WebSocket|favicon|404/.test(m.text()) && problems.push(`${label}: ${m.text().slice(0, 200)}`));
  await page.setViewport({ width: 390, height: 844, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
  return page;
}
const shot = async (page, name) => {
  await sleep(700);
  await page.screenshot({ path: `${OUT}/${name}.png` });
  console.log("  📸", name);
};
const clickText = async (page, text, tag = "button") => {
  const [el] = await page.$x(`//${tag}[contains(., ${JSON.stringify(text)})]`);
  assert.ok(el, `no ${tag} containing "${text}"`);
  await el.click();
};
async function join(page, code, name) {
  await page.waitForSelector("form input");
  await page.type("form input", name);
  await clickText(page, "Join the room");
  await page.waitForFunction(() => !document.querySelector("form input[autocomplete='nickname']"), { timeout: 10000 }).catch(() => {});
  await sleep(1500);
}

// Host starts a phones-only room from /join; a guest joins by link.
const host = await newPhone("host");
await host.goto(BASE + "/join", { waitUntil: "networkidle2" });
await clickText(host, "phones-only room");
await host.waitForFunction(() => location.pathname.startsWith("/play/"), { timeout: 20000 });
const code = (await host.evaluate(() => location.pathname)).split("/").pop();
await join(host, code, "Mason");
const guest = await newPhone("guest");
await guest.goto(`${BASE}/play/${code}`, { waitUntil: "networkidle2" });
await join(guest, code, "Gina");
console.log("room", code);

const bots = spawn("node", ["scripts/bots.mjs", code, "2", BASE], { cwd: new URL("..", import.meta.url).pathname, stdio: "ignore" });
await sleep(3000);
const token = await host.evaluate((c) => JSON.parse(localStorage.getItem(`cp.seat.${c}`)).token, code);
const api = (path, body) =>
  fetch(`${BASE}${path}`, {
    method: body ? "POST" : "GET",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
    body: body ? JSON.stringify(body) : undefined,
  }).then((r) => r.json());
const hub = (a) => api(`/api/rooms/${code}/action`, a);

const visible = (page) => page.$(STICKER).then(Boolean);
/** The element at the center of `xpath` is that element (nothing covers it). */
const reachable = (page, xpath) =>
  page.evaluate((xp) => {
    const el = document.evaluate(xp, document, null, XPathResult.FIRST_ORDERED_NODE_TYPE, null).singleNodeValue;
    if (!el) return false;
    el.scrollIntoView({ block: "center" });
    const r = el.getBoundingClientRect();
    const hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
    return el === hit || el.contains(hit);
  }, xpath);

async function playToEnd(id, viaUi) {
  console.log(`\n▶ ${id}`);
  if (!viaUi) {
    const v = await hub({ type: "selectGame", game: id });
    assert.ok(!v.error, v.error);
    await hub({ type: "gameSettings", patch: { rounds: id === "trivia" ? 5 : 3, seconds: id === "trivia" ? 15 : 30, autoNext: true, revealSeconds: 5 } });
    await hub({ type: "startGame" });
  }
  const t0 = Date.now();
  let view;
  for (;;) {
    view = (await api(`/api/rooms/${code}`)).view;
    if (view.game?.finished) break;
    assert.ok(Date.now() - t0 < 300_000, `${id} did not finish within 5 minutes`);
    assert.equal(await visible(guest), false, "sticker showed mid-game");
    await sleep(3000);
  }
  console.log(`  finished in ${Math.round((Date.now() - t0) / 1000)}s`);
  await host.waitForSelector(STICKER, { timeout: 15000 });
  await guest.waitForSelector(STICKER, { timeout: 15000 });
  await shot(host, `${id}-1-host-sticker`);
  await shot(guest, `${id}-1-guest-sticker`);
  // The room screen's leaderboard and the host's buttons stay reachable with the sticker up.
  assert.ok(await reachable(host, `//button[contains(., 'again')]`), "Play again is covered by the sticker");
  assert.ok(await reachable(guest, "//*[@aria-label='Open the room screen full size']"), "room screen is covered");
  return view;
}

async function send(page, chip, text) {
  await clickText(page, chip, "button[@role='radio']");
  await page.type(`${STICKER} input`, text);
  await clickText(page, "Send");
  await page.waitForFunction(() => document.body.innerText.includes("Thanks!"), { timeout: 8000 });
  await shot(page, `sent-${chip.replace(/\W+/g, "")}`);
  await page.waitForFunction((s) => !document.querySelector(s), { timeout: 5000 }, STICKER);
}
async function skip(page) {
  await page.click(`${STICKER} button[aria-label='Skip feedback']`);
  await page.waitForFunction((s) => !document.querySelector(s), { timeout: 3000 }, STICKER);
}

try {
  // 1. Guest sends a bug report; host skips and plays again from their phone.
  await playToEnd(games[0]);
  await send(guest, "Bug", "QA: the sort timer felt short");
  await skip(host);
  await shot(host, `${games[0]}-2-host-after-skip`);
  assert.equal(await visible(guest), false);
  await host.reload({ waitUntil: "networkidle2" });
  await sleep(1500);
  assert.equal(await visible(host), false, "skipped sticker came back after reload");
  await clickText(host, "again");
  await host.waitForFunction(() => !document.body.innerText.includes("Pick another game"), { timeout: 10000 });
  await sleep(3000);
  assert.equal(await visible(host), false, "sticker shown during the replay");
  await hub({ type: "endGame" });
  await host.waitForSelector(STICKER, { timeout: 15000 });
  console.log("  replay ended early: sticker is back for the new game number");
  await skip(host);
  await skip(guest);
  await clickText(host, "Pick another game");
  await sleep(1500);

  // 2. Everyone skips.
  await playToEnd(games[1]);
  await skip(host);
  await skip(guest);
  await shot(guest, `${games[1]}-2-guest-after-skip`);
  await clickText(host, "Pick another game");
  await sleep(1500);

  // 3. Host requests a game; the guest ignores the sticker and the next game simply clears it.
  await playToEnd(games[2]);
  await send(host, "Game request", "QA: please add Codenames");
  await clickText(host, "again");
  await guest.waitForFunction((s) => !document.querySelector(s), { timeout: 10000 }, STICKER);
  await shot(guest, `${games[2]}-2-guest-next-game`);
  await hub({ type: "endGame" });

  const { feedback } = await api("/api/feedback");
  const mine = feedback.filter((f) => f.roomCode === code);
  console.log("\nstored:", mine.map((f) => `${f.category} · ${f.gameName} · ${f.playerName}: ${f.message}`));
  assert.deepEqual(mine.map((f) => [f.category, f.playerName]), [["game_request", "Mason"], ["bug", "Gina"]]);

  const admin = await newPhone("admin");
  await admin.setViewport({ width: 1100, height: 900 });
  await admin.goto(`${BASE}/feedback`, { waitUntil: "networkidle2" });
  await admin.waitForFunction(() => document.body.innerText.includes("submission"), { timeout: 10000 });
  await shot(admin, "admin-all");
  await clickText(admin, "Bug");
  // Earlier runs may have left entries in memory; only bugs should remain listed.
  await admin.waitForFunction(() => {
    const items = [...document.querySelectorAll("main li")].map((li) => li.innerText);
    return items.length > 0 && items.every((t) => t.includes("Bug"));
  }, { timeout: 10000 });
  await shot(admin, "admin-bugs");
} catch (err) {
  problems.push(`FAILED: ${err.message}`);
  await shot(host, "zz-fail-host").catch(() => {});
  await shot(guest, "zz-fail-guest").catch(() => {});
}
console.log("\nproblems:", problems.length ? "\n" + problems.join("\n") : "none");
bots.kill();
await browser.close();
process.exit(problems.length ? 1 : 0);
