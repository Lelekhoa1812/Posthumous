#!/usr/bin/env node
// Browser check of the silence nudge (C-G13) with no login, no database and no sound.
//
// Bundles the real `useSilenceNudge` hook, the real `talk.module.css` and the real EN/VI copy into a tiny page that
// mirrors the room's nudge markup, then drives it in headless Chromium launched with `--mute-audio`. The page has no
// audio element, no AudioContext and no microphone. Playwright's fake clock jumps the 20 s wait.
//
// Checks: hidden before 20 s; the line and the chip glow appear at 20 s; activity hides both at once and restarts
// the wait; reduced motion drops the fade; the open-question variant shows when there are no suggestions.
//
// Run: node scripts/ui/nudge-check.mjs [--shot path.png]
import { createRequire } from "node:module";
import http from "node:http";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { statSync } from "node:fs";
import { chromium } from "playwright";

const here = dirname(fileURLToPath(import.meta.url));
const REPO = resolve(here, "../..");
const WEB = resolve(REPO, "apps/web");
const require = createRequire(resolve(WEB, "package.json"));
const esbuild = (() => {
  try {
    return require("esbuild");
  } catch {
    return createRequire(require.resolve("tsx/package.json"))("esbuild");
  }
})();

const ENTRY = `
import React, { useState } from "react";
import { createRoot } from "react-dom/client";
import styles from "${WEB}/src/components/talk/talk.module.css";
import { useSilenceNudge, SILENCE_NUDGE_MS } from "${WEB}/src/components/talk/use-silence-nudge.ts";
import { talkCopy } from "${WEB}/src/lib/i18n/talk.ts";

const chips = ["What was the market like?", "Tell me about your father."];

function Room({ locale, suggestions }) {
  const copy = talkCopy(locale);
  const [idle, setIdle] = useState(true);
  const due = useSilenceNudge(idle);
  return (
    <div className={styles.room}>
      {due ? <p className={styles.nudge} role="status" aria-live="polite">{suggestions.length > 0 ? copy.silenceNudge : copy.silenceNudgeOpen}</p> : null}
      {suggestions.length > 0 ? (
        <ul className={styles.chips} aria-label={copy.suggestions} data-nudge={due ? "on" : undefined}>
          {suggestions.map((text) => (
            <li key={text}><button type="button" className={styles.chip + " " + styles.control}>{text}</button></li>
          ))}
        </ul>
      ) : null}
      <button id="activity" type="button" onClick={() => setIdle(false)}>activity</button>
      <button id="idle" type="button" onClick={() => setIdle(true)}>idle</button>
    </div>
  );
}

const params = new URLSearchParams(location.search);
const locale = params.get("locale") === "vi" ? "vi" : "en";
const suggestions = params.get("open") === "1" ? [] : chips;
window.__NUDGE_MS__ = SILENCE_NUDGE_MS;
createRoot(document.getElementById("root")).render(<Room locale={locale} suggestions={suggestions} />);
window.__READY__ = true;
`;

async function build() {
  const result = await esbuild.build({
    stdin: { contents: ENTRY, resolveDir: WEB, loader: "tsx", sourcefile: "nudge-entry.tsx" },
    bundle: true,
    format: "iife",
    platform: "browser",
    target: ["es2022"],
    write: false,
    outdir: "out",
    jsx: "automatic",
    loader: { ".module.css": "local-css" },
    define: { "process.env.NODE_ENV": '"production"' },
    nodePaths: [resolve(WEB, "node_modules"), resolve(REPO, "node_modules")],
    plugins: [
      {
        name: "web-alias",
        setup(b) {
          b.onResolve({ filter: /^@\// }, (args) => {
            const base = resolve(WEB, "src", args.path.slice(2));
            for (const ext of ["", ".ts", ".tsx", "/index.ts", "/index.tsx"]) {
              try {
                if (statSync(base + ext).isFile()) return { path: base + ext };
              } catch {
                /* try next */
              }
            }
            return { path: base };
          });
        },
      },
    ],
  });
  const js = result.outputFiles.find((f) => f.path.endsWith(".js"))?.text;
  const css = result.outputFiles.find((f) => f.path.endsWith(".css"))?.text ?? "";
  if (!js) throw new Error("empty bundle");
  return { js, css };
}

function serve({ js, css }) {
  const html = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><style>body{margin:0;background:#0f0b1a;font-family:system-ui,sans-serif}${css}</style></head><body><div id="root"></div><script src="/app.js"></script></body></html>`;
  const server = http.createServer((req, res) => {
    if (req.url?.startsWith("/app.js")) {
      res.writeHead(200, { "content-type": "text/javascript" });
      res.end(js);
    } else {
      res.writeHead(200, { "content-type": "text/html" });
      res.end(html);
    }
  });
  return new Promise((ok) => server.listen(0, "127.0.0.1", () => ok(server)));
}

const results = [];
function check(name, pass, detail = "") {
  results.push({ name, pass, detail });
  console.log(`[${pass ? "PASS" : "FAIL"}] ${name}${detail ? ` — ${detail}` : ""}`);
}

async function open(browser, base, query, { reducedMotion = "no-preference" } = {}) {
  const context = await browser.newContext({ viewport: { width: 900, height: 700 }, reducedMotion });
  const page = await context.newPage();
  await page.clock.install();
  await page.goto(`${base}/?${query}`);
  await page.waitForFunction(() => window.__READY__ === true);
  return { page, context };
}

const nudgeText = (page) => page.locator('[role="status"]').first();
const glow = (page) => page.locator('ul[data-nudge="on"]').count();

async function main() {
  const shotArg = process.argv.indexOf("--shot");
  const shotPath = shotArg > 0 ? process.argv[shotArg + 1] : null;
  const bundle = await build();
  const server = await serve(bundle);
  const base = `http://127.0.0.1:${server.address().port}`;
  // Audio is impossible here: headless, --mute-audio, and the page creates no audio element or AudioContext.
  const browser = await chromium.launch({ args: ["--mute-audio"] });
  try {
    {
      const { page, context } = await open(browser, base, "locale=en");
      const ms = await page.evaluate(() => window.__NUDGE_MS__);
      check("wait is 20 s", ms === 20_000, `${ms} ms`);
      await page.clock.runFor(19_000);
      check("hidden before 20 s", (await page.locator('[role="status"]').count()) === 0 && (await glow(page)) === 0);
      await page.clock.runFor(1_500);
      await page.waitForSelector('[role="status"]');
      const text = (await nudgeText(page).innerText()).trim();
      check("line shows at 20 s", text.startsWith("Take your time"), text.slice(0, 40));
      check("chips glow at 20 s", (await glow(page)) === 1);
      // CSS transitions run on the real clock, not Playwright's fake one.
      await page.waitForTimeout(900);
      const shadow = await page.locator("button", { hasText: "What was the market" }).evaluate((el) => getComputedStyle(el).boxShadow);
      check("glow is a real box-shadow", shadow !== "none" && shadow.includes("246"), shadow.slice(0, 60));
      check("line is announced politely", (await page.locator('[role="status"][aria-live="polite"]').count()) === 1);
      await page.clock.runFor(1_000);
      if (shotPath) await page.screenshot({ path: shotPath });
      await page.click("#activity");
      check("activity hides line and glow at once", (await page.locator('[role="status"]').count()) === 0 && (await glow(page)) === 0);
      await page.click("#idle");
      await page.clock.runFor(19_000);
      check("wait restarts after activity", (await page.locator('[role="status"]').count()) === 0);
      await page.clock.runFor(1_500);
      await page.waitForSelector('[role="status"]');
      check("nudge returns after a fresh 20 s", (await page.locator('[role="status"]').count()) === 1);
      await context.close();
    }
    {
      const { page, context } = await open(browser, base, "locale=en&open=1");
      await page.clock.runFor(20_500);
      await page.waitForSelector('[role="status"]');
      const text = (await nudgeText(page).innerText()).trim();
      check("open-question wording without suggestions", text.startsWith("Take your time. Ask whenever") && (await glow(page)) === 0, text.slice(0, 50));
      await context.close();
    }
    {
      const { page, context } = await open(browser, base, "locale=vi");
      await page.clock.runFor(20_500);
      await page.waitForSelector('[role="status"]');
      const text = (await nudgeText(page).innerText()).trim();
      check("Vietnamese copy", text.length > 10 && !text.startsWith("Take your time"), text.slice(0, 40));
      await context.close();
    }
    {
      const { page, context } = await open(browser, base, "locale=en", { reducedMotion: "reduce" });
      await page.clock.runFor(20_500);
      await page.waitForSelector('[role="status"]');
      const animation = await nudgeText(page).evaluate((el) => getComputedStyle(el).animationName);
      check("reduced motion drops the fade", animation === "none", animation);
      await context.close();
    }
  } finally {
    await browser.close();
    server.close();
  }
  const failed = results.filter((r) => !r.pass);
  console.log(`Summary: ${results.length - failed.length}/${results.length} PASS`);
  process.exit(failed.length ? 1 : 0);
}

main().catch((error) => {
  console.error("nudge-check failed:", error instanceof Error ? error.message : error);
  process.exit(1);
});
