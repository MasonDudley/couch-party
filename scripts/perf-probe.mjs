// Perf probe: TV + host phone main-thread load and room-poll rate per game under CPU throttling.
// Usage: BASE=http://localhost:3001 node scripts/perf-probe.mjs "minigolf,pool,trivia" [seconds=12] [throttle=4]
import puppeteer from "puppeteer-core";
import { spawn } from "node:child_process";

const BASE = process.env.BASE ?? "http://localhost:3000";
const [list, secs = "12", rate = "4"] = process.argv.slice(2);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const call = async (path, token, body) => (await fetch(BASE + path, {
  method: body ? "POST" : "GET",
  headers: { "Content-Type": "application/json", ...(token ? { Authorization: `Bearer ${token}` } : {}) },
  body: body ? JSON.stringify(body) : undefined,
})).json();
const launch = () => puppeteer.launch({
  executablePath: process.env.CHROME ?? "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
  headless: true,
  args: ["--no-sandbox"],
});
// Separate browsers so neither page is a throttled background tab.
const [tvBrowser, phoneBrowser] = [await launch(), await launch()];
const tv = await tvBrowser.newPage();
await tv.setViewport({ width: 1920, height: 1080 });
await tv.goto(BASE + "/tv", { waitUntil: "networkidle2" });
await tv.waitForFunction(() => /^\/tv\/[A-Z]{4}/.test(location.pathname), { timeout: 30000 });
const code = (await tv.evaluate(() => location.pathname)).split("/").pop();
const host = await call(`/api/rooms/${code}/join`, null, { name: "Host", avatar: "🦩", color: "#f5e663" });
const phone = await phoneBrowser.newPage();
await phone.setViewport({ width: 390, height: 844, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
await phone.goto(BASE + "/", { waitUntil: "domcontentloaded" });
await phone.evaluate((c, s) => localStorage.setItem(`cp.seat.${c}`, JSON.stringify(s)), code, { token: host.token, playerId: host.playerId });
await phone.goto(`${BASE}/play/${code}`, { waitUntil: "networkidle2" });
const bots = spawn("node", ["scripts/bots.mjs", code, "4", BASE], { cwd: new URL("..", import.meta.url).pathname, stdio: "ignore" });
await sleep(2500);

const gets = [0, 0], errors = [];
[tv, phone].forEach((p, i) => {
  p.on("request", (r) => r.method() === "GET" && r.url().includes(`/api/rooms/${code}`) && gets[i]++);
  p.on("pageerror", (e) => errors.push(e.message));
  p.on("requestfailed", (r) => r.url().includes("/api/") && errors.push(`failed ${r.url()}`));
});
const sessions = [];
for (const p of [tv, phone]) {
  const s = await p.target().createCDPSession();
  await s.send("Performance.enable");
  await s.send("Emulation.setCPUThrottlingRate", { rate: Number(rate) });
  sessions.push(s);
}
const metrics = async (s) => Object.fromEntries((await s.send("Performance.getMetrics")).metrics.map((m) => [m.name, m.value]));
const hub = (action) => call(`/api/rooms/${code}/action`, host.token, action);

for (const game of list.split(",")) {
  await hub({ type: "selectGame", game });
  await hub({ type: "startGame" });
  await sleep(6000); // past the ready countdown
  const before = await Promise.all(sessions.map(metrics));
  gets[0] = gets[1] = 0;
  const t0 = await tv.evaluate(() => { window.__f = 0; window.__long = 0; const f = () => { window.__f++; requestAnimationFrame(f); }; if (!window.__loop) { window.__loop = 1; requestAnimationFrame(f); } return performance.now(); });
  await sleep(Number(secs) * 1000);
  const fps = await tv.evaluate((t) => window.__f / ((performance.now() - t) / 1000), t0);
  const after = await Promise.all(sessions.map(metrics));
  const row = ["tv", "phone"].map((label, i) => {
    const d = (k) => after[i][k] - before[i][k];
    return `${label} busy ${(100 * d("TaskDuration") / Number(secs)).toFixed(0)}% polls/min ${(gets[i] * 60 / Number(secs)).toFixed(0)}`;
  });
  console.log(`${game.padEnd(14)} tv fps ${fps.toFixed(0)} | ${row.join(" | ")}`);
  await hub({ type: "endGame" });
  await sleep(1000);
  await hub({ type: "backToLobby" });
  await sleep(1000);
}
console.log("errors:", errors.length ? errors.slice(0, 10).join("\n") : "none");
bots.kill();
await tvBrowser.close();
await phoneBrowser.close();
process.exit(0);
