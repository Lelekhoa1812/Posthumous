// Hero probe: viewport shots of the landing scene before and after a named lantern release.
// Usage: node scripts/ui/hero.mjs <round> [--base http://localhost:3000] [--width 1440 --height 900]
import { chromium } from "playwright";
import { mkdirSync } from "node:fs";

const args = process.argv.slice(2);
const round = args[0] ?? "hero";
const opt = (k, d) => (args.includes(k) ? args[args.indexOf(k) + 1] : d);
const base = opt("--base", "http://localhost:3000");
const width = Number(opt("--width", 1440));
const height = Number(opt("--height", 900));
const out = `.ui-shots/${round}`;
mkdirSync(out, { recursive: true });

const browser = await chromium.launch({ args: ["--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist"] });
const page = await browser.newPage({ viewport: { width, height }, deviceScaleFactor: width < 600 ? 2 : 1 });
const logs = [];
page.on("console", (m) => (m.type() === "error" || m.type() === "warning") && logs.push(`${m.type()}: ${m.text()}`));
page.on("pageerror", (e) => logs.push(`pageerror: ${e.message}`));

await page.goto(base + "/", { waitUntil: "networkidle" });
await page.screenshot({ path: `${out}/hero-${width}-0-poster.png` });
const live = await page
  .waitForSelector('.hero-backdrop[data-mode="live"]', { timeout: 20000 })
  .then(() => true)
  .catch(() => false);
await page.waitForTimeout(2500);
await page.screenshot({ path: `${out}/hero-${width}-1-live.png` });
if (live) {
  await page.fill("#lantern-name", "Bà Nội Lan");
  await page.click(".lantern-row button");
  await page.waitForTimeout(2200);
  await page.screenshot({ path: `${out}/hero-${width}-2-released.png` });
}
const total = await page.evaluate(() => document.documentElement.scrollHeight);
for (let y = 0, i = 0; y < total; y += height, i++) {
  await page.evaluate((top) => window.scrollTo(0, top), y);
  await page.waitForTimeout(700);
  await page.screenshot({ path: `${out}/screen-${width}-${String(i).padStart(2, "0")}.png` });
}
await page.screenshot({ path: `${out}/full-${width}.png`, fullPage: true }).catch(() => logs.push("full-page capture skipped: page too tall"));
console.log(JSON.stringify({ live, logs }, null, 2));
await browser.close();
