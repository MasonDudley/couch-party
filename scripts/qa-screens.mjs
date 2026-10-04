// Visual QA: opens a TV (1920×1080) and the host's phone (390×844) in headless Chrome,
// fills the room with bots, plays each listed game and screenshots both screens every
// few seconds into /tmp/qa/<game>/. Reports page errors and unexpected scrolling.
//
// Usage: node scripts/qa-screens.mjs "<game>[@seconds[@settings]],..." [seconds=60] [interval=7] [settingsJSON]
//   settings use ";" instead of "," inside a list entry, e.g.
//   node scripts/qa-screens.mjs 'wordrush@45@{"rounds":3;"seconds":30;"autoNext":true},pool@90'
// Env: BASE (default http://localhost:3000), BOTS (default 3), CHROME (Chrome binary),
//      HOSTPLAY=1 to have the host press "advance" each tick, KEEP=1 to leave Chrome open.
import puppeteer from "puppeteer-core";
import { spawn } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";

const BASE = process.env.BASE ?? "http://localhost:3000";
const [gameList, secs = "60", every = "7", patchJson = "{}"] = process.argv.slice(2);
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
  args: ["--no-sandbox", "--autoplay-policy=no-user-gesture-required"],
});
const problems = [];
const watch = (page, label) => {
  page.on("pageerror", (e) => problems.push(`${label} pageerror: ${e.message}`));
  page.on("console", (m) => m.type() === "error" && !/WebSocket|favicon|404/.test(m.text()) && problems.push(`${label} console: ${m.text().slice(0, 300)}`));
};
const tv = await browser.newPage();
watch(tv, "tv");
await tv.setViewport({ width: 1920, height: 1080 });
await tv.goto(BASE + "/tv", { waitUntil: "networkidle2" });
await tv.waitForFunction(() => /^\/tv\/[A-Z]{4}/.test(location.pathname), { timeout: 30000 });
const code = (await tv.evaluate(() => location.pathname)).split("/").pop();

const host = await call(`/api/rooms/${code}/join`, null, { name: "Mason", avatar: "🦩", color: "#f5e663" });
const phone = await browser.newPage();
watch(phone, "phone");
await phone.setViewport({ width: 390, height: 844, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
await phone.setUserAgent("Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1");
await phone.goto(BASE + "/", { waitUntil: "domcontentloaded" });
await phone.evaluate((c, s) => localStorage.setItem(`cp.seat.${c}`, JSON.stringify(s)), code, { token: host.token, playerId: host.playerId });
await phone.goto(`${BASE}/play/${code}`, { waitUntil: "networkidle2" });

const nBots = Number(process.env.BOTS ?? 3);
const bots = spawn("node", ["scripts/bots.mjs", code, String(nBots), BASE], { cwd: new URL("..", import.meta.url).pathname, stdio: ["ignore", "pipe", "pipe"] });
let botLog = "";
bots.stdout.on("data", (d) => (botLog += d));
bots.stderr.on("data", (d) => (botLog += d));
await sleep(2500);

const hub = (action) => call(`/api/rooms/${code}/action`, host.token, action);
const overflow = (p) => p.evaluate(() => {
  const el = document.scrollingElement;
  const wide = [...document.querySelectorAll("body *")].filter((e) => { const r = e.getBoundingClientRect(); return r.width > 0 && r.right > innerWidth + 1; }).slice(0, 3).map((e) => `${e.tagName}.${String(e.className).slice(0, 50)}`);
  return { vScroll: el.scrollHeight > innerHeight + 2, hScroll: el.scrollWidth > innerWidth + 2, wide };
});
for (const entry of gameList.split(",")) {
const [gameId, gsecs = secs, gpatch = patchJson] = entry.split("@").map((x, i) => (i === 2 ? x.replaceAll(";", ",") : x));
const OUT = `/tmp/qa/${gameId}`;
mkdirSync(OUT, { recursive: true });
const r1 = await hub({ type: "selectGame", game: gameId });
if (r1.error) problems.push("selectGame: " + r1.error);
const patch = JSON.parse(gpatch);
if (Object.keys(patch).length) {
  const r = await hub({ type: "gameSettings", patch });
  if (r.error) problems.push("settings: " + r.error);
}
await sleep(1500);
await phone.screenshot({ path: `${OUT}/00-phone-picker.png` });
await tv.screenshot({ path: `${OUT}/00-tv-picker.png` });
const r2 = await hub({ type: "startGame" });
if (r2.error) problems.push("startGame: " + r2.error);

const t0 = Date.now();
let i = 1;
const log = [];
while (Date.now() - t0 < Number(gsecs) * 1000) {
  await sleep(Number(every) * 1000);
  await sleep(900); // let phase transitions settle before the shot
  const v = (await call(`/api/rooms/${code}`, host.token)).view;
  const phase = v?.game?.view?.phase ?? v?.game?.view?.stage ?? (v?.game ? "?" : "lobby");
  const n = String(i++).padStart(2, "0");
  // Background tabs throttle animations; bring each to the front so transitions settle.
  await tv.bringToFront();
  await sleep(700);
  await tv.screenshot({ path: `${OUT}/${n}-tv-${phase}.png` });
  await phone.bringToFront();
  await sleep(700);
  await phone.screenshot({ path: `${OUT}/${n}-phone-${phase}.png` });
  const [ot, op] = [await overflow(tv), await overflow(phone)];
  log.push(`${n} phase=${phase} tv=${JSON.stringify(ot)} phone=${JSON.stringify(op)}`);
  if (process.env.HOSTPLAY) {
    // nudge host-controlled reveals forward
    const gv = v?.game?.view;
    if (gv?.phaseId !== undefined) await call(`/api/rooms/${code}/action`, host.token, { type: "game", action: { type: "advance", phaseId: gv.phaseId } });
  }
  if (!v?.game) break;
}
writeFileSync(`${OUT}/log.txt`, [...log, "--- problems", ...problems].join("\n"));
console.log(gameId, "\n" + log.join("\n"));
console.log(gameId, "problems:", problems.length ? problems.join("\n") : "none");
problems.length = 0;
await hub({ type: "endGame" });
await sleep(1500);
await hub({ type: "backToLobby" });
await sleep(1500);
}
writeFileSync(`/tmp/qa/bots-${code}.log`, botLog);
console.log("code", code);
bots.kill();
if (!process.env.KEEP) await browser.close();
process.exit(0);
