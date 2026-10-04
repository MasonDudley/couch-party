// Visual QA for the screens around games: empty lobby, full lobby, host picker,
// a guest's phone, end-of-game recap and "play again". Screenshots go to
// /tmp/qa/flow-<players>/. Bots fill the room (BOTS, default 3; try 11 for a full room).
//
// Usage: BASE=http://localhost:3000 BOTS=11 node scripts/qa-flow.mjs [game=taptarget]
import puppeteer from "puppeteer-core";
import { spawn } from "node:child_process";
import { mkdirSync } from "node:fs";

const BASE = process.env.BASE ?? "http://localhost:3000";
const BOTS = Number(process.env.BOTS ?? 3);
const game = process.argv[2] ?? "taptarget";
const OUT = `/tmp/qa/flow-${BOTS + 2}`;
mkdirSync(OUT, { recursive: true });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const call = async (path, token, body) => {
  const res = await fetch(BASE + path, {
    method: body ? "POST" : "GET",
    headers: { "Content-Type": "application/json", ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  return res.json();
};
const browser = await puppeteer.launch({
  executablePath: process.env.CHROME ?? "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
  headless: true,
  args: ["--no-sandbox"],
});
const problems = [];
async function page(label, w, h, mobile) {
  // Each device gets its own profile so seats in localStorage don't collide.
  const p = await (await browser.createIncognitoBrowserContext()).newPage();
  p.on("pageerror", (e) => problems.push(`${label} pageerror: ${e.message}`));
  p.on("console", (m) => m.type() === "error" && !/WebSocket|favicon|404/.test(m.text()) && problems.push(`${label}: ${m.text().slice(0, 200)}`));
  await p.setViewport({ width: w, height: h, deviceScaleFactor: mobile ? 2 : 1, isMobile: mobile, hasTouch: mobile });
  return p;
}
async function shot(p, name) {
  await p.bringToFront();
  await sleep(1200);
  const o = await p.evaluate(() => ({ h: document.scrollingElement.scrollWidth > innerWidth + 2, v: document.scrollingElement.scrollHeight > innerHeight + 2 }));
  await p.screenshot({ path: `${OUT}/${name}.png` });
  console.log(name, o.h ? "⚠ horizontal overflow" : "", o.v ? "(scrolls)" : "");
}

const tv = await page("tv", 1920, 1080, false);
await tv.goto(BASE + "/tv", { waitUntil: "networkidle2" });
await tv.waitForFunction(() => /^\/tv\/[A-Z]{4}/.test(location.pathname), { timeout: 30000 });
const code = (await tv.evaluate(() => location.pathname)).split("/").pop();
await shot(tv, "01-tv-empty-lobby");

const seat = async (name, avatar, color) => call(`/api/rooms/${code}/join`, null, { name, avatar, color });
const phoneFor = async (label, s) => {
  const p = await page(label, 390, 844, true);
  await p.goto(BASE + "/", { waitUntil: "domcontentloaded" });
  await p.evaluate((c, v) => localStorage.setItem(`cp.seat.${c}`, JSON.stringify(v)), code, { token: s.token, playerId: s.playerId });
  await p.goto(`${BASE}/play/${code}`, { waitUntil: "networkidle2" });
  return p;
};
const host = await seat("Mason", "🦩", "#f5e663");
const hostPhone = await phoneFor("host", host);
const guest = await seat("Grandma Jo", "🌵", "#3ee0a1");
const guestPhone = await phoneFor("guest", guest);
const bots = spawn("node", ["scripts/bots.mjs", code, String(BOTS), BASE], { cwd: new URL("..", import.meta.url).pathname, stdio: "ignore", env: { ...process.env, BOT_OFFSET: "0" } });
await sleep(4000);
await shot(tv, "02-tv-lobby");
await shot(hostPhone, "03-host-picker");
await shot(guestPhone, "04-guest-lobby");

const hub = (a) => call(`/api/rooms/${code}/action`, host.token, a);
await hub({ type: "selectGame", game });
await hub({ type: "gameSettings", patch: { rounds: 3, seconds: 30, autoNext: true, difficulty: "hard" } });
await sleep(1500);
await shot(tv, "05-tv-lobby-selected");
await hub({ type: "startGame" });
await sleep(20000);
await shot(tv, "06-tv-playing");
await shot(guestPhone, "07-guest-playing");
// Play to the natural end (EARLY=1 ends it from the host menu instead).
if (process.env.EARLY) await hub({ type: "endGame" });
else
  for (let i = 0; i < 200; i++) {
    const v = (await call(`/api/rooms/${code}`, host.token)).view;
    if (v?.game?.view?.phase === "recap") break;
    // Skip through reveals; the last one also waits for "See final scores".
    const g = v?.game?.view;
    if (g?.phase === "reveal")
      await call(`/api/rooms/${code}/action`, host.token, { type: "game", action: { type: "advance", phaseId: g.phaseId } });
    await sleep(2000);
  }
await sleep(3000);
await shot(tv, "08-tv-recap");
await shot(hostPhone, "09-host-recap");
await shot(guestPhone, "10-guest-recap");
await hub({ type: "backToLobby" });
await sleep(2500);
await shot(tv, "11-tv-lobby-after");
await shot(hostPhone, "12-host-picker-after");
console.log("problems:", problems.length ? problems.join("\n") : "none");
bots.kill();
await browser.close();
process.exit(0);
