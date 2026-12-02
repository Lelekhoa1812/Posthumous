// Still plates for README.md. Open the interactive book at docs/readme/index.html.
// Usage: node docs/readme/capture.mjs
import { mkdirSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright";

const root = new URL("./", import.meta.url);
const shots = new URL("./shots/", import.meta.url);
mkdirSync(shots, { recursive: true });

const plates = ["home", "overview", "voice", "talk", "grounded", "create", "landing", "signin", "empty", "terms", "listener", "preview", "stories"];
const browser = await chromium.launch();
const page = await browser.newPage({
  viewport: { width: 1280, height: 800 },
  deviceScaleFactor: 2,
});

async function openShot(query) {
  await page.goto(new URL(`index.html?${query}`, root).href, { waitUntil: "domcontentloaded" });
  await page.evaluate(() => document.fonts.ready);
  await page.waitForTimeout(250);
}

for (const id of plates) {
  await openShot(`shot=${id}`);
  await page.locator("#frame").screenshot({ path: fileURLToPath(new URL(`${id}.png`, shots)) });
  console.log(id);
}

await openShot("shot=grounded&evidence=ev-cousin");
await page.locator("#frame").screenshot({ path: fileURLToPath(new URL("grounded-conflict.png", shots)) });
console.log("grounded-conflict");

await openShot("shot=stories&evidence=story-roof");
await page.locator("#frame").screenshot({ path: fileURLToPath(new URL("stories-roof.png", shots)) });
console.log("stories-roof");

await openShot("shot=home&locale=vi");
await page.locator("#frame").screenshot({ path: fileURLToPath(new URL("home-vi.png", shots)) });
console.log("home-vi");

await browser.close();
