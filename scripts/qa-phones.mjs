// Visual QA for phones-only rooms: starts a room from /join on a phone, fills it
// with bots, plays a game and screenshots the phone (inline room screen) and the
// full-screen room screen. Output: /tmp/qa/phones/.
//
// Usage: BASE=http://localhost:3000 node scripts/qa-phones.mjs [game=trivia] [seconds=40]
import puppeteer from "puppeteer-core";
import { spawn } from "node:child_process";
import { mkdirSync } from "node:fs";

const BASE = process.env.BASE ?? "http://localhost:3000";
const game = process.argv[2] ?? "trivia";
const secs = Number(process.argv[3] ?? 40);
const OUT = `/tmp/qa/phones/${game}`;
mkdirSync(OUT, { recursive: true });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const browser = await puppeteer.launch({
  executablePath: process.env.CHROME ?? "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
  headless: true,
  args: ["--no-sandbox"],
});
const problems = [];
const phone = await browser.newPage();
phone.on("pageerror", (e) => problems.push(`pageerror: ${e.message}`));
phone.on("console", (m) => m.type() === "error" && !/WebSocket|favicon|404/.test(m.text()) && problems.push(m.text().slice(0, 200)));
await phone.setViewport({ width: 390, height: 844, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
const shot = async (name) => {
  await sleep(1500);
  await phone.screenshot({ path: `${OUT}/${name}.png` });
  console.log(name);
};

await phone.goto(BASE + "/join", { waitUntil: "networkidle2" });
await shot("01-join");
const [start] = await phone.$x("//button[contains(., 'phones-only room')]");
await start.click();
await phone.waitForFunction(() => location.pathname.startsWith("/play/"), { timeout: 20000 });
const code = (await phone.evaluate(() => location.pathname)).split("/").pop();
await phone.waitForSelector("form input");
await phone.type("form input", "Mason");
const [joinBtn] = await phone.$x("//button[contains(., 'Join the room')]");
await joinBtn.click();
await sleep(2500);
await shot("02-host-lobby");

const bots = spawn("node", ["scripts/bots.mjs", code, "3", BASE], { cwd: new URL("..", import.meta.url).pathname, stdio: "ignore" });
await sleep(3000);
const token = await phone.evaluate((c) => JSON.parse(localStorage.getItem(`cp.seat.${c}`)).token, code);
const hub = (a) =>
  fetch(`${BASE}/api/rooms/${code}/action`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
    body: JSON.stringify(a),
  }).then((r) => r.json());
await hub({ type: "selectGame", game });
await hub({ type: "startGame" });
const t0 = Date.now();
let i = 3;
while (Date.now() - t0 < secs * 1000) {
  await sleep(7000);
  await shot(`${String(i++).padStart(2, "0")}-phone`);
}
const [enlarge] = await phone.$x("//button[@aria-label='Open the room screen full size']");
if (enlarge) {
  await enlarge.click();
  await shot("90-fullscreen-portrait");
  await phone.setViewport({ width: 844, height: 390, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
  await shot("91-fullscreen-landscape");
} else problems.push("no room screen found");
console.log("code", code, "problems:", problems.length ? problems.join("\n") : "none");
bots.kill();
await browser.close();
process.exit(0);
