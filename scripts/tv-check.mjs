// Plays a whole game on an old Chromium (like a smart TV's built-in browser):
// the "TV" opens the site untouched, bot phones join over HTTP, and we
// screenshot every phase and report any script errors.
//
// Usage: CHROMIUM=/path/to/old/Chromium node scripts/tv-check.mjs [baseUrl] [width] [height]
// Get an old build with: npx @puppeteer/browsers install chromium@882387 --platform mac_arm
import puppeteer from "puppeteer-core";

const BASE = process.argv[2] ?? "http://localhost:3000";
const W = Number(process.argv[3] ?? 1920);
const H = Number(process.argv[4] ?? 1080);
const executablePath = process.env.CHROMIUM;
if (!executablePath) throw new Error("Set CHROMIUM to an old Chromium binary.");
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const browser = await puppeteer.launch({ executablePath, headless: true, args: ["--no-sandbox"] });
const page = await browser.newPage();
await page.setViewport({ width: W, height: H });
const problems = [];
page.on("pageerror", (e) => problems.push(`pageerror: ${e.message}`));
page.on("console", (m) => m.type() === "error" && !m.text().includes("WebSocket") && problems.push(`console: ${m.text()}`));
console.log("Browser:", await browser.version(), `${W}x${H}`);

// /tv always hosts (the home page asks laptops which role they play).
await page.goto(BASE + "/tv", { waitUntil: "networkidle2", timeout: 60000 });
await page.waitForFunction(() => location.pathname.startsWith("/tv/"), { timeout: 30000 });
const code = (await page.evaluate(() => location.pathname)).split("/").pop();
await sleep(2500);

async function shot(name) {
  // Let entrance animations finish so the screenshot shows the settled layout.
  await sleep(2500);
  const overflow = await page.evaluate(() => {
    const el = document.scrollingElement;
    return el.scrollHeight > innerHeight + 2 || el.scrollWidth > innerWidth + 2;
  });
  const file = `/tmp/tv-${W}-${name}.png`;
  await page.screenshot({ path: file });
  console.log(`${name.padEnd(12)} ${file}${overflow ? "  ⚠ page overflows the screen" : ""}`);
}
await shot("lobby");

const api = async (path, token, body) => {
  const res = await fetch(`${BASE}/api/rooms/${code}${path}`, {
    method: body ? "POST" : "GET",
    headers: { "content-type": "application/json", ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  return res.json();
};
const names = ["Mason", "Ava", "Ben", "Cleo", "Dev"];
const seats = [];
for (const n of names) seats.push(await api("/join", null, { name: n, avatar: "🦊", color: "#ffb020" }));
const view = async () => (await api("", seats[0].token)).view;
const act = async (i, a) => api("/action", seats[i].token, { ...a, phaseId: (await view()).phaseId });
await shot("lobby-full");

await act(0, { type: "settings", patch: { decks: ["starwars"], rounds: 3, maxHeat: 1 } });
await act(0, { type: "start" });
await sleep(1200);
await shot("card");
for (let i = 0; i < seats.length; i++) await act(i, { type: "vote", side: i < 3 ? "A" : "B" });
await shot("split");
await act(0, { type: "advance" });
await shot("debate");
await act(0, { type: "advance" });
for (let i = 0; i < seats.length; i++) await act(i, { type: "vote", side: i < 2 ? "A" : "B" });
await sleep(1500);
await shot("result");
await act(0, { type: "endGame" });
await shot("recap");

console.log(problems.length ? problems.join("\n") : "no script errors");
await browser.close();
