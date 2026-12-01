// Renders the landing hero scene without the interface and saves it as the poster (LCP image and
// reduced-motion fallback). Usage: node scripts/ui/poster.mjs [--base http://localhost:3000]
import { chromium } from "playwright";
import { execFileSync } from "node:child_process";

const args = process.argv.slice(2);
const base = args.includes("--base") ? args[args.indexOf("--base") + 1] : "http://localhost:3000";
const png = "/tmp/hero-poster.png";
const jpg = "apps/web/public/landing/hero-poster.jpg";

const browser = await chromium.launch({ args: ["--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist"] });
const page = await browser.newPage({ viewport: { width: 1920, height: 1080 } });
await page.goto(base + "/", { waitUntil: "networkidle" });
await page.waitForSelector('.hero-backdrop[data-mode="live"]', { timeout: 30000 });
await page.addStyleTag({
  content: ".lp-nav,.lp-hero-inner,.lantern-form,.hero-veil,nextjs-portal{display:none!important}",
});
await page.waitForTimeout(6000);
await page.locator(".lp-hero").screenshot({ path: png });
await browser.close();
execFileSync("sips", ["-s", "format", "jpeg", "-s", "formatOptions", "72", png, "--out", jpg], { stdio: "ignore" });
console.log(`wrote ${jpg}`);
