#!/usr/bin/env node
// Real-Page Next.js Playwright E2E Harness (Wave 17C).
//
// Zero-secret by default: boots `pnpm --filter web start` (or targets `--base <url>`) and runs
// deterministic Chromium E2E checks across real built Next.js routes without any mock auth bypass
// (strict Invariant 8 compliance):
//   - Bilingual trust pages (/privacy, /terms, /vi/privacy, /vi/terms) & landing footer links
//   - Mobile 390px SectionMenu Sign In link navigation (/ & /vi)
//   - In-place EN <-> VI AuthLocaleSwitch preserving ?redirect=/app on /auth/sign-in
//   - Password visibility toggle & locale-aware legal links on /auth/sign-up
//   - Dark-mode computed WCAG AA (>= 4.5:1) contrast on auth inputs & trust pages
//   - Invalid invite route (/invite/invalid-demo-token) & in-place EN <-> VI switch without ejection
//   - Custom Candlelight 404 page in EN & VI (/does-not-exist)
//   - Unauthenticated /app redirect to /auth/sign-in & /api/v1/* 401 no-store JSON gate
//
// Live authenticated mode (`--live`):
//   Uses real Neon Auth session cookies (`APP_E2E_SESSION_COOKIE`) or Neon `test`-branch email/password
//   credentials (`APP_E2E_EMAIL` + `APP_E2E_PASSWORD`) via `/api/auth/sign-in/email` to exercise
//   `/app`, `/app/new`, `/app/m/[subjectId]`, `/stories`, `/voice`, `/people`, `/exports`, and `/talk`
//   in EN & VI, light & dark modes.
//
// Usage:
//   node scripts/ui/app-e2e.mjs --start-server [--only id1,id2] [--json] [--out report.json]
//   node scripts/ui/app-e2e.mjs --base http://localhost:3000 --live [--json]

import { spawn } from "node:child_process";
import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import net from "node:net";
import { dirname, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { chromium, request as pwRequest } from "playwright";

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);
export const REPO_ROOT = resolve(__dirname, "../..");
export const WEB_ROOT = resolve(REPO_ROOT, "apps/web");
export const NEXT_BUILD_ID = resolve(WEB_ROOT, ".next/BUILD_ID");

export const PUBLIC_E2E_CHECKS = [
  { id: "landing-trust-bilingual-nav", title: "Landing footer -> /privacy, /vi/privacy, /vi/terms, /terms bilingual nav" },
  { id: "mobile-section-menu-signin", title: "Mobile 390px SectionMenu Sign In link (/ and /vi)" },
  { id: "auth-inplace-locale-switch", title: "In-place EN <-> VI AuthLocaleSwitch preserves /auth/sign-in?redirect=/app" },
  { id: "auth-password-toggle-and-signup-legal", title: "Password visibility toggle & locale-aware legal links on /auth/sign-up" },
  { id: "dark-mode-computed-contrast", title: "Dark-mode computed WCAG AA (>= 4.5:1) contrast on auth inputs & trust pages" },
  { id: "invite-invalid-token-and-inplace-locale", title: "Invalid invite route & in-place EN <-> VI switch without ejection" },
  { id: "custom-candlelight-404-en-vi", title: "Custom Candlelight 404 boundary in EN & VI (/privacy/does-not-exist, /vi/does-not-exist)" },
  { id: "unauthenticated-app-and-api-gate", title: "Unauthenticated /app & /does-not-exist -> /auth/sign-in redirect & /api/v1/* 401 no-store" },
];

export const LIVE_E2E_CHECKS = [
  { id: "live-auth-app-locale-and-new", title: "Authenticated /app LocaleSwitch refresh & /app/new (EN/VI)" },
  { id: "live-auth-memorial-overview-and-dialog", title: "Authenticated /app/m/[subjectId] overview & unchecked OpenMemorialDialog" },
  { id: "live-auth-stories-voice-people-exports", title: "Authenticated /stories, /voice, /people (<Dialog> focus trap), /exports (light/dark)" },
  { id: "live-auth-talk-room", title: "Authenticated /talk room (role=log, citations, Goodbye focus or waiting links)" },
];

function assert(condition, message) {
  if (!condition) throw new Error(message);
}

async function allocateFreePort() {
  return new Promise((resolvePort, reject) => {
    const srv = net.createServer();
    srv.unref();
    srv.on("error", reject);
    srv.listen(0, "127.0.0.1", () => {
      const address = srv.address();
      if (!address || typeof address === "string") {
        srv.close(() => reject(new Error("failed to allocate free TCP port")));
        return;
      }
      const { port } = address;
      srv.close((err) => (err ? reject(err) : resolvePort(port)));
    });
  });
}

async function waitForServer(baseUrl, child, stderrLines, timeoutMs = 30_000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (child.exitCode !== null) {
      throw new Error(
        `web server exited early (code=${child.exitCode}): ${stderrLines.slice(-10).join(" | ")}`,
      );
    }
    try {
      const res = await fetch(`${baseUrl}/`, { redirect: "manual" });
      if (res.status >= 200 && res.status < 400) return;
    } catch {
      // Server not ready yet.
    }
    await new Promise((r) => setTimeout(r, 250));
  }
  throw new Error(
    `timed out after ${timeoutMs}ms waiting for ${baseUrl}: ${stderrLines.slice(-10).join(" | ")}`,
  );
}

async function stopServer(child) {
  if (!child || child.exitCode !== null) return;
  const isPosix = process.platform !== "win32";
  const sendSignal = (sig) => {
    try {
      if (isPosix && child.pid) {
        process.kill(-child.pid, sig);
      } else {
        child.kill(sig);
      }
    } catch {
      // Already exited.
    }
  };
  sendSignal("SIGTERM");
  await new Promise((resolveExit) => {
    const timer = setTimeout(() => {
      sendSignal("SIGKILL");
      resolveExit();
    }, 3_000);
    timer.unref();
    child.once("exit", () => {
      clearTimeout(timer);
      resolveExit();
    });
  });
}

async function startLocalWebServer() {
  if (!existsSync(NEXT_BUILD_ID)) {
    throw new Error(
      `Missing ${NEXT_BUILD_ID}. Build apps/web first (e.g. pnpm --filter web build) before running --start-server.`,
    );
  }
  const port = await allocateFreePort();
  const baseUrl = `http://127.0.0.1:${port}`;
  const stderrLines = [];

  const env = {
    ...process.env,
    NODE_ENV: "production",
    HOSTNAME: "127.0.0.1",
    PORT: String(port),
    NEON_AUTH_BASE_URL: process.env.NEON_AUTH_BASE_URL || "https://auth.example.invalid",
    NEON_AUTH_COOKIE_SECRET: process.env.NEON_AUTH_COOKIE_SECRET || "0123456789abcdef0123456789abcdef",
    NEON_POSTGRES_URL:
      process.env.NEON_POSTGRES_URL || "postgres://placeholder:placeholder@127.0.0.1:5432/placeholder",
  };

  const child = spawn("pnpm", ["--filter", "web", "start", "-p", String(port), "-H", "127.0.0.1"], {
    cwd: REPO_ROOT,
    env,
    detached: process.platform !== "win32",
    stdio: ["ignore", "pipe", "pipe"],
  });

  child.stderr?.on("data", (chunk) => {
    const text = String(chunk).trim();
    if (text) stderrLines.push(text.slice(0, 200));
    if (stderrLines.length > 30) stderrLines.shift();
  });
  child.stdout?.resume();

  try {
    await waitForServer(baseUrl, child, stderrLines);
  } catch (err) {
    await stopServer(child);
    throw err;
  }
  return { baseUrl, child };
}

function attachErrorCollectors(page, { ignoreHttp404Console = false } = {}) {
  const pageErrors = [];
  const consoleErrors = [];
  page.on("pageerror", (err) => pageErrors.push(err.message.slice(0, 200)));
  page.on("console", (msg) => {
    if (msg.type() !== "error") return;
    const text = msg.text().slice(0, 200);
    if (ignoreHttp404Console && /status of 404/i.test(text)) return;
    consoleErrors.push(text);
  });
  return {
    assertZeroErrors(label) {
      assert(pageErrors.length === 0, `${label}: uncaught page error(s): ${pageErrors.join(" | ")}`);
      assert(consoleErrors.length === 0, `${label}: console error(s): ${consoleErrors.join(" | ")}`);
    },
  };
}

/** Computes WCAG AA contrast ratios on visible elements inside <main> (including <input>). */
async function checkMainComputedContrast(page) {
  return page.evaluate(() => {
    const parseHexOrRgb = (raw) => {
      const value = (raw || "").trim();
      const hexMatch = value.match(/^#([0-9a-f]{3}|[0-9a-f]{6})$/i);
      if (hexMatch) {
        let hex = hexMatch[1];
        if (hex.length === 3) hex = hex.split("").map((c) => c + c).join("");
        return [parseInt(hex.slice(0, 2), 16), parseInt(hex.slice(2, 4), 16), parseInt(hex.slice(4, 6), 16), 1];
      }
      const rgbMatch = value.match(/^rgba?\(\s*([\d.]+)[,\s]+([\d.]+)[,\s]+([\d.]+)(?:\s*[,/]\s*([\d.]+%?))?\s*\)$/i);
      if (rgbMatch) {
        let alpha = 1;
        if (rgbMatch[4] !== undefined) {
          alpha = rgbMatch[4].endsWith("%") ? parseFloat(rgbMatch[4]) / 100 : parseFloat(rgbMatch[4]);
        }
        return [Number(rgbMatch[1]), Number(rgbMatch[2]), Number(rgbMatch[3]), Number.isFinite(alpha) ? alpha : 1];
      }
      return null;
    };

    const compositeOver = (fg, bg) => {
      const a = fg[3] ?? 1;
      return [
        fg[0] * a + bg[0] * (1 - a),
        fg[1] * a + bg[1] * (1 - a),
        fg[2] * a + bg[2] * (1 - a),
        1,
      ];
    };

    const relativeLuminance = ([r, g, b]) => {
      const lin = [r, g, b].map((c) => {
        const s = c / 255;
        return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
      });
      return 0.2126 * lin[0] + 0.7152 * lin[1] + 0.0722 * lin[2];
    };

    const contrastRatio = (fg, bg) => {
      const l1 = relativeLuminance(fg);
      const l2 = relativeLuminance(bg);
      return (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
    };

    const resolveEffectiveBg = (el) => {
      const layers = [];
      let cur = el;
      while (cur) {
        const st = window.getComputedStyle(cur);
        if (st.backgroundImage && st.backgroundImage !== "none") {
          const bg = parseHexOrRgb(st.backgroundColor);
          if (!bg || bg[3] < 0.99) return null;
        }
        const parsed = parseHexOrRgb(st.backgroundColor);
        if (parsed && parsed[3] > 0) {
          layers.push(parsed);
          if (parsed[3] >= 0.99) break;
        }
        cur = cur.parentElement;
      }
      if (layers.length === 0) return null;
      let acc = layers[layers.length - 1];
      if (acc[3] < 0.99) return null;
      for (let i = layers.length - 2; i >= 0; i -= 1) {
        acc = compositeOver(layers[i], acc);
      }
      return acc;
    };

    const isVisible = (el) => {
      let cur = el;
      while (cur && cur !== document.documentElement) {
        if (cur.hasAttribute("hidden") || cur.getAttribute("aria-hidden") === "true") return false;
        const st = window.getComputedStyle(cur);
        if (st.display === "none" || st.visibility === "hidden" || Number(st.opacity) === 0) return false;
        cur = cur.parentElement;
      }
      const rect = el.getBoundingClientRect();
      return rect.width > 0 && rect.height > 0;
    };

    const nodes = [...document.querySelectorAll("main h1, main h2, main h3, main p, main label, main a[href], main input, main li")].filter(
      (el) => {
        if (el.classList.contains("ph-skip")) return false;
        if (!isVisible(el)) return false;
        const directText = [...el.childNodes]
          .filter((n) => n.nodeType === Node.TEXT_NODE)
          .map((n) => (n.textContent || "").trim())
          .join("");
        return Boolean(directText) || el.tagName === "INPUT";
      },
    );

    const failures = [];
    let checked = 0;
    let minRatioObserved = Infinity;
    for (const el of nodes) {
      const st = window.getComputedStyle(el);
      const fg = parseHexOrRgb(st.color);
      const bg = resolveEffectiveBg(el);
      if (!fg || !bg) continue;
      const effFg = fg[3] < 0.99 ? compositeOver(fg, bg) : fg;
      const ratio = contrastRatio(effFg, bg);
      checked += 1;
      if (ratio < minRatioObserved) minRatioObserved = ratio;
      const fontSize = parseFloat(st.fontSize) || 16;
      const fontWeight = parseInt(st.fontWeight, 10) || 400;
      const isLarge = fontSize >= 24 || (fontSize >= 18.66 && fontWeight >= 700);
      const threshold = el.tagName === "INPUT" ? 4.5 : isLarge ? 3.0 : 4.5;
      if (ratio < threshold) {
        failures.push(`<${el.tagName.toLowerCase()}> ratio=${ratio.toFixed(2)}:1 (< ${threshold}:1)`);
      }
    }
    return {
      checked,
      minRatio: Number.isFinite(minRatioObserved) ? Number(minRatioObserved.toFixed(2)) : null,
      failures,
    };
  });
}

async function runPublicChecks(browser, base, onlySet) {
  const results = [];

  async function runOne(spec, fn) {
    if (onlySet && !onlySet.has(spec.id)) return;
    const started = Date.now();
    try {
      const detail = await fn();
      results.push({ id: spec.id, title: spec.title, pass: true, durationMs: Date.now() - started, detail });
    } catch (err) {
      results.push({
        id: spec.id,
        title: spec.title,
        pass: false,
        durationMs: Date.now() - started,
        error: err instanceof Error ? err.message : String(err),
      });
    }
  }

  // 1. Landing footer -> /privacy, /vi/privacy, /vi/terms, /terms bilingual nav
  await runOne(PUBLIC_E2E_CHECKS[0], async () => {
    const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
    const page = await context.newPage();
    const errors = attachErrorCollectors(page);
    try {
      await page.goto(`${base}/`, { waitUntil: "networkidle" });
      assert((await page.getAttribute("html", "lang")) === "en-AU", "expected / to have lang=en-AU");

      const privacyFooterLink = page.locator('footer a[href="/privacy"]').first();
      assert(await privacyFooterLink.isVisible(), "expected Privacy Policy link in / footer");
      await privacyFooterLink.click();
      await page.waitForURL("**/privacy");
      assert((await page.getAttribute("html", "lang")) === "en-AU", "expected /privacy lang=en-AU");
      assert((await page.getByRole("heading", { level: 1 }).innerText()).trim() === "Privacy Policy", "expected Privacy Policy h1");
      const privacyBody = await page.locator("main:visible").innerText();
      assert(/train foundation models/i.test(privacyBody), "expected zero-training guarantee on /privacy");
      assert(/four ordered steps/i.test(privacyBody), "expected 4-step erasure explanation on /privacy");

      // Switch to VI via LegalLocaleSwitch
      await page.locator('header a[href="/vi/privacy"]:visible').click();
      await page.waitForURL("**/vi/privacy");
      assert((await page.getAttribute("html", "lang")) === "vi", "expected /vi/privacy lang=vi");
      assert((await page.getByRole("heading", { level: 1 }).innerText()).trim() === "Chính sách bảo mật", "expected VI privacy h1");

      // Navigate to companion /vi/terms
      await page.locator('main:visible a[href="/vi/terms"]').first().click();
      await page.waitForURL("**/vi/terms");
      assert((await page.getAttribute("html", "lang")) === "vi", "expected /vi/terms lang=vi");
      assert((await page.getByRole("heading", { level: 1 }).innerText()).trim() === "Điều khoản sử dụng", "expected VI terms h1");

      // Switch back to EN /terms
      await page.locator('header a[href="/terms"]:visible').click();
      await page.waitForURL((url) => new URL(url).pathname === "/terms");
      await page.waitForFunction(() => document.documentElement.lang === "en-AU");
      assert((await page.getAttribute("html", "lang")) === "en-AU", "expected /terms lang=en-AU");
      assert((await page.getByRole("heading", { level: 1 }).innerText()).trim() === "Terms of Service", "expected EN terms h1");

      errors.assertZeroErrors("landing-trust-bilingual-nav");
      return "verified / -> /privacy -> /vi/privacy -> /vi/terms -> /terms";
    } finally {
      await context.close();
    }
  });

  // 2. Mobile 390px SectionMenu Sign In link (/ and /vi)
  await runOne(PUBLIC_E2E_CHECKS[1], async () => {
    const context = await browser.newContext({
      viewport: { width: 390, height: 844 },
      deviceScaleFactor: 2,
      isMobile: true,
      hasTouch: true,
    });
    const page = await context.newPage();
    const errors = attachErrorCollectors(page);
    try {
      for (const route of ["/", "/vi"]) {
        await page.goto(`${base}${route}`, { waitUntil: "networkidle" });
        const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
        assert(overflow <= 1, `${route} mobile overflow=${overflow}px`);

        const menuBtn = page.locator("button.lp-menu-btn");
        assert(await menuBtn.isVisible(), `${route}: expected SectionMenu toggle visible at 390px`);
        await menuBtn.click();
        assert((await menuBtn.getAttribute("aria-expanded")) === "true", `${route}: menu should be aria-expanded=true`);

        const signInLink = page.locator('#lp-section-menu a.lp-menu-signin[href="/auth/sign-in"]');
        assert(await signInLink.isVisible(), `${route}: expected Sign In link inside SectionMenu`);
        const box = await signInLink.boundingBox();
        assert(box && box.height >= 43.5 && box.width >= 43.5, `${route}: mobile Sign In target too small`);

        if (route === "/") {
          await signInLink.click();
          await page.waitForURL("**/auth/sign-in");
          assert((await page.getByRole("heading", { level: 1 }).innerText()).trim().length > 0, "expected /auth/sign-in h1 after mobile nav");
        }
      }
      errors.assertZeroErrors("mobile-section-menu-signin");
      return "verified 390px SectionMenu Sign In on / and /vi";
    } finally {
      await context.close();
    }
  });

  // 3. In-place EN <-> VI AuthLocaleSwitch preserves /auth/sign-in?redirect=/app
  await runOne(PUBLIC_E2E_CHECKS[2], async () => {
    const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
    const page = await context.newPage();
    const errors = attachErrorCollectors(page);
    try {
      const targetUrl = `${base}/auth/sign-in?redirect=%2Fapp`;
      await page.goto(targetUrl, { waitUntil: "networkidle" });
      assert((await page.locator("h1").innerText()).trim() === "Sign in", "expected EN Sign in heading");

      await page.locator('[role="group"] button[lang="vi"]').click();
      await page.waitForFunction(() => document.querySelector("h1")?.textContent?.trim() === "Đăng nhập", {
        timeout: 10_000,
      });
      const viUrl = new URL(page.url());
      assert(viUrl.pathname === "/auth/sign-in", `expected path /auth/sign-in after VI switch, got ${viUrl.pathname}`);
      assert(viUrl.searchParams.get("redirect") === "/app", `lost ?redirect=/app after VI switch: ${page.url()}`);
      assert((await page.getAttribute("html", "lang")) === "vi", "expected lang=vi after in-place switch");

      await page.locator('[role="group"] button[lang="en"]').click();
      await page.waitForFunction(() => document.querySelector("h1")?.textContent?.trim() === "Sign in", {
        timeout: 10_000,
      });
      const enUrl = new URL(page.url());
      assert(enUrl.pathname === "/auth/sign-in", `expected path /auth/sign-in after EN switch, got ${enUrl.pathname}`);
      assert(enUrl.searchParams.get("redirect") === "/app", `lost ?redirect=/app after EN switch: ${page.url()}`);
      assert((await page.getAttribute("html", "lang")) === "en-AU", "expected lang=en-AU after switch back");

      errors.assertZeroErrors("auth-inplace-locale-switch");
      return "in-place EN <-> VI preserved /auth/sign-in?redirect=/app";
    } finally {
      await context.close();
    }
  });

  // 4. Password visibility toggle & locale-aware legal links on /auth/sign-up
  await runOne(PUBLIC_E2E_CHECKS[3], async () => {
    const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
    const page = await context.newPage();
    const errors = attachErrorCollectors(page);
    try {
      await page.goto(`${base}/auth/sign-up`, { waitUntil: "networkidle" });
      const pwInput = page.locator('input[name="password"]');
      const toggleBtn = page.locator('button[aria-pressed]').filter({ has: page.locator("svg") });

      assert((await pwInput.getAttribute("type")) === "password", "password input should start masked");
      assert((await toggleBtn.getAttribute("aria-pressed")) === "false", "toggle should start aria-pressed=false");
      await toggleBtn.click();
      assert((await pwInput.getAttribute("type")) === "text", "password input should unmask on toggle");
      assert((await toggleBtn.getAttribute("aria-pressed")) === "true", "toggle should set aria-pressed=true");
      await toggleBtn.click();
      assert((await pwInput.getAttribute("type")) === "password", "password input should remask on second toggle");

      // EN legal links
      assert(await page.locator('main a[href="/terms"]').isVisible(), "expected /terms link on EN sign-up");
      assert(await page.locator('main a[href="/privacy"]').isVisible(), "expected /privacy link on EN sign-up");

      // Switch to VI in-place and confirm links switch to /vi/terms and /vi/privacy
      await page.locator('[role="group"] button[lang="vi"]').click();
      await page.waitForFunction(() => document.querySelector("h1")?.textContent?.trim() === "Tạo tài khoản", {
        timeout: 10_000,
      });
      assert(new URL(page.url()).pathname === "/auth/sign-up", "VI switch must stay on /auth/sign-up");
      assert(await page.locator('main a[href="/vi/terms"]').isVisible(), "expected /vi/terms link on VI sign-up");
      assert(await page.locator('main a[href="/vi/privacy"]').isVisible(), "expected /vi/privacy link on VI sign-up");

      errors.assertZeroErrors("auth-password-toggle-and-signup-legal");
      return "verified password toggle + EN/VI /terms & /privacy sign-up links";
    } finally {
      await context.close();
    }
  });

  // 5. Dark-mode computed WCAG AA (>= 4.5:1) contrast on auth inputs & trust pages
  await runOne(PUBLIC_E2E_CHECKS[4], async () => {
    const context = await browser.newContext({
      viewport: { width: 1440, height: 900 },
      colorScheme: "dark",
    });
    const page = await context.newPage();
    const errors = attachErrorCollectors(page);
    try {
      const summaryParts = [];
      for (const route of ["/auth/sign-in", "/auth/sign-up", "/privacy", "/terms", "/vi/privacy", "/vi/terms"]) {
        await page.goto(`${base}${route}`, { waitUntil: "networkidle" });
        if (route.startsWith("/auth/")) {
          await page.fill('input[name="email"]', "family@example.test");
          await page.fill('input[name="password"]', "Candlelight123!");
        }
        const contrast = await checkMainComputedContrast(page);
        assert(contrast.checked > 0, `${route}: expected visible elements checked in dark mode`);
        assert(
          contrast.failures.length === 0,
          `${route} dark-mode contrast failures: ${contrast.failures.slice(0, 6).join("; ")}`,
        );
        summaryParts.push(`${route}(min=${contrast.minRatio}:1)`);
      }
      errors.assertZeroErrors("dark-mode-computed-contrast");
      return summaryParts.join(", ");
    } finally {
      await context.close();
    }
  });

  // 6. Invalid invite route & in-place EN <-> VI switch without ejection
  await runOne(PUBLIC_E2E_CHECKS[5], async () => {
    const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
    const page = await context.newPage();
    const errors = attachErrorCollectors(page);
    try {
      const invitePath = "/invite/invalid-demo-token";
      const res = await page.goto(`${base}${invitePath}`, { waitUntil: "networkidle" });
      assert(res && res.status() === 200, `expected HTTP 200 on ${invitePath}, got ${res?.status()}`);
      const enHeading = (await page.locator("h1").innerText()).trim();
      assert(enHeading.length > 0, "expected non-empty heading on invalid invite page");

      await page.locator('[role="group"] button[lang="vi"]').click();
      await page.waitForFunction(
        (prev) => {
          const cur = document.querySelector("h1")?.textContent?.trim() || "";
          return cur.length > 0 && cur !== prev;
        },
        enHeading,
        { timeout: 10_000 },
      );
      assert(new URL(page.url()).pathname === invitePath, `VI switch ejected from ${invitePath} to ${page.url()}`);
      assert((await page.getAttribute("html", "lang")) === "vi", "expected lang=vi on invite page");

      await page.locator('[role="group"] button[lang="en"]').click();
      await page.waitForFunction(
        (expected) => document.querySelector("h1")?.textContent?.trim() === expected,
        enHeading,
        { timeout: 10_000 },
      );
      assert(new URL(page.url()).pathname === invitePath, `EN switch ejected from ${invitePath} to ${page.url()}`);
      errors.assertZeroErrors("invite-invalid-token-and-inplace-locale");
      return `verified ${invitePath} in-place EN <-> VI`;
    } finally {
      await context.close();
    }
  });

  // 7. Custom Candlelight 404 in EN & VI
  await runOne(PUBLIC_E2E_CHECKS[6], async () => {
    const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
    const page = await context.newPage();
    const errors = attachErrorCollectors(page, { ignoreHttp404Console: true });
    try {
      const enRes = await page.goto(`${base}/privacy/does-not-exist`, { waitUntil: "networkidle" });
      assert(enRes && enRes.status() === 404, `expected HTTP 404 on /privacy/does-not-exist, got ${enRes?.status()}`);
      assert(
        (await page.getByRole("heading", { level: 1 }).innerText()).trim() === "This page could not be found",
        "expected EN custom Candlelight 404 heading",
      );
      assert(await page.locator('a[href="/"]').isVisible(), "expected home link on EN 404");

      await context.addCookies([{ name: "ph_locale", value: "vi-VN", url: base }]);
      const viRes = await page.goto(`${base}/vi/does-not-exist`, { waitUntil: "networkidle" });
      assert(viRes && viRes.status() === 404, `expected HTTP 404 on /vi/does-not-exist, got ${viRes?.status()}`);
      assert(
        (await page.getByRole("heading", { level: 1 }).innerText()).trim() === "Không tìm thấy trang này",
        "expected VI custom Candlelight 404 heading",
      );
      assert(await page.locator('a[href="/vi"]').isVisible(), "expected /vi home link on VI 404");
      errors.assertZeroErrors("custom-candlelight-404-en-vi");
      return "verified custom Candlelight 404 in EN (/privacy/does-not-exist) and VI (/vi/does-not-exist)";
    } finally {
      await context.close();
    }
  });

  // 8. Unauthenticated /app & /does-not-exist redirect & /api/v1/* 401 no-store JSON gate
  await runOne(PUBLIC_E2E_CHECKS[7], async () => {
    const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
    const page = await context.newPage();
    const errors = attachErrorCollectors(page);
    const apiCtx = await pwRequest.newContext({ baseURL: base });
    try {
      await page.goto(`${base}/app`, { waitUntil: "networkidle" });
      const finalPath = new URL(page.url()).pathname;
      assert(finalPath === "/auth/sign-in", `expected unauthenticated /app to redirect to /auth/sign-in, got ${finalPath}`);

      await page.goto(`${base}/does-not-exist`, { waitUntil: "networkidle" });
      const unknownPath = new URL(page.url()).pathname;
      assert(unknownPath === "/auth/sign-in", `expected fail-closed proxy redirect on /does-not-exist, got ${unknownPath}`);

      const apiRes = await apiCtx.get("/api/v1/memorials", { maxRedirects: 0 });
      assert(apiRes.status() === 401, `expected /api/v1/memorials unauthenticated status 401, got ${apiRes.status()}`);
      assert(
        (apiRes.headers()["cache-control"] || "").includes("no-store"),
        `expected cache-control: no-store on 401 API response, got ${apiRes.headers()["cache-control"]}`,
      );
      const body = await apiRes.json();
      assert(body && body.error === "unauthenticated", `expected { error: "unauthenticated" }, got ${JSON.stringify(body)}`);

      errors.assertZeroErrors("unauthenticated-app-and-api-gate");
      return "verified /app & /does-not-exist -> /auth/sign-in and /api/v1/memorials -> 401 no-store";
    } finally {
      await apiCtx.dispose();
      await context.close();
    }
  });

  return results;
}

function parseCookieHeaderToPlaywright(cookieHeader, baseUrl) {
  return cookieHeader
    .split(";")
    .map((part) => part.trim())
    .filter(Boolean)
    .map((pair) => {
      const idx = pair.indexOf("=");
      if (idx <= 0) return null;
      return {
        name: pair.slice(0, idx).trim(),
        value: pair.slice(idx + 1).trim(),
        url: baseUrl,
      };
    })
    .filter(Boolean);
}

async function resolveLiveAuth(base) {
  const cookieHeader = process.env.APP_E2E_SESSION_COOKIE?.trim();
  const email = process.env.APP_E2E_EMAIL?.trim();
  const password = process.env.APP_E2E_PASSWORD?.trim();

  if (cookieHeader) {
    const cookies = parseCookieHeaderToPlaywright(cookieHeader, base);
    assert(cookies.length > 0, "APP_E2E_SESSION_COOKIE was set but contained no valid name=value pairs");
    const apiCtx = await pwRequest.newContext({
      baseURL: base,
      extraHTTPHeaders: { cookie: cookieHeader, origin: base },
    });
    return { storageState: { cookies, origins: [] }, apiCtx };
  }

  if (email && password) {
    const apiCtx = await pwRequest.newContext({ baseURL: base, extraHTTPHeaders: { origin: base } });
    const res = await apiCtx.post("/api/auth/sign-in/email", { data: { email, password } });
    if (!res.ok()) {
      await apiCtx.dispose();
      throw new Error(`--live sign-in failed via /api/auth/sign-in/email (HTTP ${res.status()})`);
    }
    const storageState = await apiCtx.storageState();
    return { storageState, apiCtx };
  }

  throw new Error(
    "--live requires either APP_E2E_SESSION_COOKIE or APP_E2E_EMAIL + APP_E2E_PASSWORD (Neon test branch / local dev).",
  );
}

async function resolveLiveSubjectId(apiCtx) {
  const explicit = process.env.APP_E2E_SUBJECT_ID?.trim();
  if (explicit) return explicit;
  const listRes = await apiCtx.get("/api/v1/memorials");
  assert(listRes.ok(), `GET /api/v1/memorials failed: HTTP ${listRes.status()}`);
  const list = await listRes.json();
  if (Array.isArray(list.items) && list.items.length > 0) {
    return list.items[0].subjectId;
  }
  assert(
    process.env.APP_E2E_CREATE_MEMORIAL !== "0",
    "No memorials exist for --live account and APP_E2E_CREATE_MEMORIAL=0",
  );
  const created = await apiCtx.post("/api/v1/memorials", {
    data: {
      displayName: "Bà Nội Lan (E2E)",
      locale: "vi",
      kind: "deceased",
      deathConfirmed: true,
      adultConfirmed: true,
    },
  });
  assert(created.ok(), `POST /api/v1/memorials failed: HTTP ${created.status()}`);
  const payload = await created.json();
  return payload.subjectId;
}

async function runLiveAuthenticatedChecks(browser, base, onlySet) {
  const results = [];
  const { storageState, apiCtx } = await resolveLiveAuth(base);
  let subjectId = null;

  try {
    subjectId = await resolveLiveSubjectId(apiCtx);

    async function runOne(spec, fn) {
      if (onlySet && !onlySet.has(spec.id)) return;
      const started = Date.now();
      try {
        const detail = await fn();
        results.push({ id: spec.id, title: spec.title, pass: true, durationMs: Date.now() - started, detail });
      } catch (err) {
        results.push({
          id: spec.id,
          title: spec.title,
          pass: false,
          durationMs: Date.now() - started,
          error: err instanceof Error ? err.message : String(err),
        });
      }
    }

    // 9. Authenticated /app LocaleSwitch refresh & /app/new (EN/VI)
    await runOne(LIVE_E2E_CHECKS[0], async () => {
      const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, storageState });
      const page = await context.newPage();
      const errors = attachErrorCollectors(page);
      try {
        await page.goto(`${base}/app`, { waitUntil: "networkidle" });
        assert(new URL(page.url()).pathname === "/app", `expected /app, redirected to ${page.url()}`);
        const initialHeading = (await page.getByRole("heading", { level: 1 }).innerText()).trim();
        assert(initialHeading.length > 0, "expected /app h1");

        const viBtn = page.locator('[role="group"] button[lang="vi"]').first();
        await viBtn.click();
        await page.waitForFunction(
          () => document.documentElement.lang === "vi",
          { timeout: 10_000 },
        );
        const enBtn = page.locator('[role="group"] button[lang="en"]').first();
        await enBtn.click();
        await page.waitForFunction(
          () => document.documentElement.lang === "en-AU",
          { timeout: 10_000 },
        );

        await page.goto(`${base}/app/new`, { waitUntil: "networkidle" });
        assert((await page.getByRole("heading", { level: 1 }).innerText()).trim().length > 0, "expected /app/new h1");
        errors.assertZeroErrors("live-auth-app-locale-and-new");
        return "verified /app LocaleSwitch server refresh + /app/new";
      } finally {
        await context.close();
      }
    });

    // 10. Authenticated /app/m/[subjectId] overview & unchecked OpenMemorialDialog
    await runOne(LIVE_E2E_CHECKS[1], async () => {
      const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, storageState });
      const page = await context.newPage();
      const errors = attachErrorCollectors(page);
      try {
        await page.goto(`${base}/app/m/${subjectId}`, { waitUntil: "networkidle" });
        assert((await page.getByRole("heading", { level: 1 }).innerText()).trim().length > 0, "expected memorial overview h1");

        const openTrigger = page.getByRole("button", { name: /let family visit|mời gia đình vào/i });
        let dialogNote = "memorial already open";
        if (await openTrigger.isVisible().catch(() => false)) {
          await openTrigger.click();
          const dialog = page.locator("dialog[open]");
          await dialog.waitFor({ state: "visible", timeout: 5_000 });
          const voiceCheckbox = dialog.locator('input[type="checkbox"]').first();
          assert(!(await voiceCheckbox.isChecked()), "OpenMemorialDialog voice consent checkbox MUST default unchecked");
          await page.keyboard.press("Escape");
          await dialog.waitFor({ state: "hidden", timeout: 5_000 });
          dialogNote = "OpenMemorialDialog unchecked default verified";
        }

        errors.assertZeroErrors("live-auth-memorial-overview-and-dialog");
        return dialogNote;
      } finally {
        await context.close();
      }
    });

    // 11. Authenticated /stories, /voice, /people (<Dialog> focus trap), /exports (light/dark)
    await runOne(LIVE_E2E_CHECKS[2], async () => {
      for (const scheme of ["light", "dark"]) {
        const context = await browser.newContext({
          viewport: { width: 1440, height: 900 },
          colorScheme: scheme,
          storageState,
        });
        const page = await context.newPage();
        const errors = attachErrorCollectors(page);
        try {
          for (const sub of ["stories", "voice", "people", "exports"]) {
            await page.goto(`${base}/app/m/${subjectId}/${sub}`, { waitUntil: "networkidle" });
            assert((await page.getByRole("heading", { level: 1 }).innerText()).trim().length > 0, `expected /${sub} h1 (${scheme})`);
            const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
            assert(overflow <= 1, `/${sub} (${scheme}) overflow=${overflow}px`);

            if (scheme === "light" && sub === "people") {
              const dialogTrigger = page.getByRole("button", { name: /invite|mời|remove|gỡ/i }).first();
              if (await dialogTrigger.isVisible().catch(() => false)) {
                await dialogTrigger.click();
                const openDialog = page.locator("dialog[open]");
                if (await openDialog.isVisible().catch(() => false)) {
                  const focusInside = await page.evaluate(() => {
                    const dlg = document.querySelector("dialog[open]");
                    return Boolean(dlg && dlg.contains(document.activeElement));
                  });
                  assert(focusInside, "PeopleStudio <Dialog> should trap/receive focus when opened");
                  await page.keyboard.press("Escape");
                }
              }
            }
          }
          errors.assertZeroErrors(`live-auth-subpages-${scheme}`);
        } finally {
          await context.close();
        }
      }
      return "verified /stories, /voice, /people, /exports in light & dark modes";
    });

    // 12. Authenticated /talk room
    await runOne(LIVE_E2E_CHECKS[3], async () => {
      const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, storageState });
      const page = await context.newPage();
      const errors = attachErrorCollectors(page);
      try {
        await page.goto(`${base}/app/m/${subjectId}/talk`, { waitUntil: "networkidle" });
        const logRegion = page.locator('[role="log"]');
        let detail = "waiting-state verified";
        if (await logRegion.isVisible().catch(() => false)) {
          const citationTrigger = page.getByRole("button", { name: /source|citation|nguồn/i }).first();
          if (await citationTrigger.isVisible().catch(() => false)) {
            await citationTrigger.click();
            const dialog = page.locator("dialog[open]");
            await dialog.waitFor({ state: "visible", timeout: 5_000 });
            await page.keyboard.press("Escape");
          }
          const goodbyeBtn = page.getByRole("button", { name: /goodbye|tạm biệt/i }).first();
          if (await goodbyeBtn.isVisible().catch(() => false)) {
            await goodbyeBtn.focus();
            assert(await goodbyeBtn.evaluate((el) => document.activeElement === el), "Goodbye button must be focusable");
          }
          detail = "active TalkRoom role=log verified";
        } else {
          assert(
            await page.locator(`a[href="/app/m/${subjectId}/stories"]`).isVisible(),
            "Talk waiting state must link to /stories without a dead end",
          );
        }
        errors.assertZeroErrors("live-auth-talk-room");
        return detail;
      } finally {
        await context.close();
      }
    });
  } finally {
    await apiCtx.dispose();
  }

  return results;
}

export async function runAppE2E(argv = process.argv.slice(2)) {
  const startServer = argv.includes("--start-server");
  const liveMode = argv.includes("--live");
  const hasBaseFlag = argv.includes("--base");
  const onlySet = argv.includes("--only") ? new Set(argv[argv.indexOf("--only") + 1].split(",")) : null;
  const outPath = argv.includes("--out") ? argv[argv.indexOf("--out") + 1] : null;
  const jsonOutput = argv.includes("--json");

  let base = hasBaseFlag ? argv[argv.indexOf("--base") + 1] : "http://localhost:3000";
  let spawnedServer = null;

  const onSignal = async () => {
    await stopServer(spawnedServer?.child);
    process.exit(130);
  };
  process.once("SIGINT", onSignal);
  process.once("SIGTERM", onSignal);

  let browser = null;
  try {
    if (startServer) {
      spawnedServer = await startLocalWebServer();
      base = spawnedServer.baseUrl;
    }

    browser = await chromium.launch();
    const publicResults = await runPublicChecks(browser, base, onlySet);
    const liveResults = liveMode ? await runLiveAuthenticatedChecks(browser, base, onlySet) : [];
    const results = [...publicResults, ...liveResults];
    const passed = results.filter((r) => r.pass).length;
    const failed = results.length - passed;

    const summary = {
      base,
      startServer,
      liveMode,
      total: results.length,
      passed,
      failed,
      results,
    };

    if (outPath) {
      mkdirSync(dirname(outPath), { recursive: true });
      writeFileSync(outPath, JSON.stringify(summary, null, 2));
    }

    if (jsonOutput) {
      console.log(JSON.stringify(summary, null, 2));
    } else {
      for (const r of results) {
        const marker = r.pass ? "PASS" : "FAIL";
        const suffix = r.pass ? r.detail : r.error;
        console.log(`[${marker}] ${r.id} (${r.durationMs}ms) — ${suffix}`);
      }
      if (failed > 0) {
        console.error(`App E2E failed (${passed}/${results.length} passed, ${failed} failed).`);
      } else {
        console.log(`App E2E passed (${passed}/${results.length} checks, liveMode=${liveMode}).`);
      }
    }

    if (failed > 0) {
      process.exitCode = 1;
    }
    return summary;
  } finally {
    process.off("SIGINT", onSignal);
    process.off("SIGTERM", onSignal);
    if (browser) await browser.close().catch(() => {});
    if (spawnedServer) await stopServer(spawnedServer.child);
  }
}

const isMain = process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href;
if (isMain) {
  runAppE2E().catch((err) => {
    console.error(err);
    process.exit(1);
  });
}
