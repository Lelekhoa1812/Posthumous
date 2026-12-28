#!/usr/bin/env node
// Automated WCAG 2.1 AA accessibility & responsive layout audit (UX-5) using Playwright Chromium.
// Runs locally and in CI with zero secrets: injects local `axe-core` when installed and always executes
// structured WCAG 2.1 AA DOM, keyboard-focus, colour-contrast token, zero-overflow, landmark and
// interactive typography/target checks across all 4 BUILD.md §9 breakpoints (1440/1024/768/390).
//
// Usage:
//   node scripts/ui/axe-audit.mjs --start-server [--only landing,vi] [--out report.json] [--json]
//   node scripts/ui/axe-audit.mjs [--base http://localhost:3000] [--public-only] [--only landing,vi,exports] [--out report.json]
// Use `--start-server` to boot `pnpm --filter web start -p <freePort> -H 127.0.0.1` against a built `apps/web/.next`
// and tear it down cleanly on exit.

import { spawn } from "node:child_process";
import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import net from "node:net";
import { dirname, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { chromium, request } from "playwright";
import { focusEntirelyObscured } from "./focus-not-obscured.mjs";

const require = createRequire(import.meta.url);
const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);
export const REPO_ROOT = resolve(__dirname, "../..");
export const WEB_ROOT = resolve(REPO_ROOT, "apps/web");
export const NEXT_BUILD_ID = resolve(WEB_ROOT, ".next/BUILD_ID");

export const VIEWPORTS = [
  { name: "desktop", w: 1440, h: 900, mobile: false },
  { name: "laptop", w: 1024, h: 768, mobile: false },
  { name: "tablet", w: 768, h: 1024, mobile: false },
  { name: "mobile", w: 390, h: 844, mobile: true },
];

export const PUBLIC_ROUTES = [
  { key: "landing", path: "/", expectedLang: "en-AU", auth: false },
  { key: "vi", path: "/vi", expectedLang: "vi", auth: false },
  { key: "privacy", path: "/privacy", expectedLang: "en-AU", auth: false },
  { key: "terms", path: "/terms", expectedLang: "en-AU", auth: false },
  { key: "vi-privacy", path: "/vi/privacy", expectedLang: "vi", auth: false },
  { key: "vi-terms", path: "/vi/terms", expectedLang: "vi", auth: false },
  { key: "sign-in", path: "/auth/sign-in", expectedLang: "en-AU", auth: false },
  { key: "sign-up", path: "/auth/sign-up", expectedLang: "en-AU", auth: false },
];

export const MIN_INTERACTIVE_FONT_PX = 12;
export const MIN_MOBILE_TOUCH_TARGET_PX = 44;
export const DARK_MODE_ROUTE_KEYS = new Set([
  "landing",
  "privacy",
  "terms",
  "vi-privacy",
  "vi-terms",
  "sign-in",
  "sign-up",
]);

const PASSWORD = process.env.UI_AUDIT_PASSWORD ?? "AuditShot1!Aa";

function resolveLocalAxePath() {
  try {
    return require.resolve("axe-core/axe.min.js");
  } catch {
    return null;
  }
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
      // Server not listening yet.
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
      // Process already exited.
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

async function createSession(base, email, name) {
  const ctx = await request.newContext({ baseURL: base, extraHTTPHeaders: { origin: base } });
  let res = await ctx.post("/api/auth/sign-in/email", { data: { email, password: PASSWORD } });
  if (!res.ok()) {
    res = await ctx.post("/api/auth/sign-up/email", { data: { email, password: PASSWORD, name } });
  }
  if (!res.ok()) {
    await ctx.dispose();
    throw new Error(`auth failed for ${email}: ${res.status()}`);
  }
  return ctx;
}

async function ensureMemorial(ctx) {
  const list = await (await ctx.get("/api/v1/memorials")).json();
  const found = list.items?.find((m) => m.displayName === "Nguyễn Thị Lan");
  if (found) return found.subjectId;
  const created = await ctx.post("/api/v1/memorials", {
    data: { displayName: "Nguyễn Thị Lan", locale: "vi", kind: "deceased", deathConfirmed: true, adultConfirmed: true },
  });
  if (!created.ok()) throw new Error(`create memorial failed: ${created.status()} ${await created.text()}`);
  const { subjectId } = await created.json();
  const opened = await ctx.post(`/api/v1/memorials/${subjectId}/open`, {
    data: { termsVersion: "posthumous-terms-2026-12", includeVoice: true },
  });
  if (!opened.ok()) throw new Error(`open memorial failed: ${opened.status()} ${await opened.text()}`);
  return subjectId;
}

/**
 * In-page WCAG 2.1 AA + responsive layout checks that require zero network access.
 * Returns structured violations matching axe severity levels ("critical" | "serious" | "moderate").
 */
async function runStructuredWcagChecks(page, routeSpec, options = {}) {
  const { checkTouchTargets = false, checkComputedContrast = false } = options;
  return page.evaluate(
    ({ spec, minInteractiveFontPx, minTouchTargetPx, shouldCheckTouchTargets, shouldCheckComputedContrast }) => {
      const violations = [];
      const add = (id, impact, description, nodes = []) => {
        violations.push({ id, impact, description, nodes: nodes.slice(0, 8) });
      };

      const hasHiddenAncestor = (el) => {
        let cur = el;
        while (cur && cur !== document.documentElement) {
          if (cur.hasAttribute("hidden") || cur.hasAttribute("inert") || cur.getAttribute("aria-hidden") === "true") {
            return true;
          }
          const st = window.getComputedStyle(cur);
          if (st.display === "none" || st.visibility === "hidden" || Number(st.opacity) === 0) {
            return true;
          }
          cur = cur.parentElement;
        }
        return false;
      };

      const isVisible = (el) => {
        if (!(el instanceof Element)) return false;
        if (hasHiddenAncestor(el)) return false;
        const rect = el.getBoundingClientRect();
        return rect.width > 0 || rect.height > 0;
      };

      const describeEl = (el) => {
        const tag = el.tagName.toLowerCase();
        const id = el.id ? `#${el.id}` : "";
        const cls =
          typeof el.className === "string" && el.className.trim()
            ? `.${el.className.trim().split(/\s+/).slice(0, 2).join(".")}`
            : "";
        return `<${tag}${id}${cls}>`;
      };

      const labelledByText = (el) => {
        const ids = (el.getAttribute("aria-labelledby") || "").trim().split(/\s+/).filter(Boolean);
        return ids
          .map((id) => document.getElementById(id)?.textContent?.trim() || "")
          .filter(Boolean)
          .join(" ");
      };

      const accessibleName = (el) => {
        const ariaLabel = (el.getAttribute("aria-label") || "").trim();
        if (ariaLabel) return ariaLabel;
        const byId = labelledByText(el);
        if (byId) return byId;
        const text = (el.textContent || "").replace(/\s+/g, " ").trim();
        if (text) return text;
        const imgAlt = el.querySelector("img[alt]")?.getAttribute("alt")?.trim();
        if (imgAlt) return imgAlt;
        const svgLabel = el.querySelector("svg[aria-label]")?.getAttribute("aria-label")?.trim();
        if (svgLabel) return svgLabel;
        const svgTitle = el.querySelector("svg title")?.textContent?.trim();
        if (svgTitle) return svgTitle;
        const title = (el.getAttribute("title") || "").trim();
        if (title) return title;
        return "";
      };

      // 1. Document lang attribute (WCAG 3.1.1)
      const lang = (document.documentElement.getAttribute("lang") || "").trim();
      if (!lang) {
        add("html-has-lang", "serious", "Document <html> element must declare a non-empty lang attribute.", ["<html>"]);
      } else if (spec.expectedLang && lang !== spec.expectedLang) {
        add(
          "html-lang-valid",
          "serious",
          `Expected <html lang> to equal "${spec.expectedLang}", got "${lang}".`,
          [`<html lang="${lang}">`],
        );
      }

      // 2. Zero horizontal overflow across responsive breakpoints
      const innerWidth = window.innerWidth;
      const scrollWidth = document.documentElement.scrollWidth;
      const overflowPx = Math.max(0, scrollWidth - innerWidth);
      if (scrollWidth > innerWidth + 1) {
        add(
          "horizontal-overflow",
          "serious",
          `Horizontal overflow detected: scrollWidth (${scrollWidth}px) > innerWidth (${innerWidth}px) + 1px (+${overflowPx}px).`,
          [`html (scrollWidth=${scrollWidth}, innerWidth=${innerWidth})`],
        );
      }

      // 3. Single visible h1 (WCAG 1.3.1 / 2.4.6)
      const h1s = [...document.querySelectorAll("h1")].filter(isVisible);
      if (h1s.length === 0) {
        add("page-has-heading-one", "serious", "Page must contain one visible <h1> heading.");
      } else if (h1s.length > 1) {
        add(
          "single-heading-one",
          "serious",
          `Page has ${h1s.length} visible <h1> headings; expected exactly 1.`,
          h1s.map(describeEl),
        );
      } else if (!accessibleName(h1s[0])) {
        add("empty-heading", "serious", "The page <h1> has no accessible text.", [describeEl(h1s[0])]);
      }

      // 4. Main landmark region with non-zero bounding box (WCAG 1.3.1)
      const mains = [...document.querySelectorAll('main, [role="main"]')].filter(isVisible);
      let mainBox = null;
      if (mains.length === 0) {
        add("landmark-one-main", "serious", "Page must have a visible <main> landmark.");
      } else if (mains.length > 1) {
        add("landmark-no-duplicate-main", "serious", `Page has ${mains.length} visible <main> landmarks.`, mains.map(describeEl));
      } else {
        const rect = mains[0].getBoundingClientRect();
        mainBox = { width: Math.round(rect.width), height: Math.round(rect.height) };
        if (rect.width <= 0 || rect.height <= 0) {
          add(
            "main-nonzero-box",
            "serious",
            `Main landmark must have non-zero bounding box (got ${Math.round(rect.width)}x${Math.round(rect.height)}).`,
            [describeEl(mains[0])],
          );
        }
      }

      // 5. Skip link presence, label and valid target (WCAG 2.4.1)
      const skipLinks = [...document.querySelectorAll('a[href^="#"]')].filter((a) => {
        const href = a.getAttribute("href") || "";
        if (href.length < 2) return false;
        const cls = String(a.className || "").toLowerCase();
        const txt = (a.textContent || "").toLowerCase();
        return cls.includes("skip") || txt.includes("skip") || txt.includes("chuyển đến") || txt.includes("nhảy tới");
      });
      if (skipLinks.length === 0) {
        add("bypass", "serious", "Page should provide a skip-to-main-content link.");
      } else {
        const broken = skipLinks.filter((a) => !document.getElementById((a.getAttribute("href") || "").slice(1)));
        if (broken.length > 0) {
          add(
            "skip-link-target",
            "serious",
            "Skip link target id does not exist on the page.",
            broken.map((a) => `${describeEl(a)} -> ${a.getAttribute("href")}`),
          );
        }
      }

      // 6. Interactive buttons/links in main flow: non-zero visible dimensions & typography floor (>= 12px)
      const mainRoot = mains[0] ?? document.body;
      const mainInteractives = [...mainRoot.querySelectorAll('button, a[href], [role="button"]')].filter((el) => {
        if (el.classList.contains("ph-skip")) return false;
        return !hasHiddenAncestor(el);
      });
      const zeroSizeInteractives = [];
      const undersizedFontInteractives = [];
      let minInteractiveFontPxObserved = null;

      for (const el of mainInteractives) {
        const rect = el.getBoundingClientRect();
        if (rect.width <= 0 || rect.height <= 0) {
          zeroSizeInteractives.push(`${describeEl(el)} (${Math.round(rect.width)}x${Math.round(rect.height)})`);
        }
        const fontSize = parseFloat(window.getComputedStyle(el).fontSize);
        if (Number.isFinite(fontSize)) {
          if (minInteractiveFontPxObserved === null || fontSize < minInteractiveFontPxObserved) {
            minInteractiveFontPxObserved = Number(fontSize.toFixed(1));
          }
          if (fontSize < minInteractiveFontPx) {
            undersizedFontInteractives.push(`${describeEl(el)} (${fontSize.toFixed(1)}px)`);
          }
        }
      }

      if (zeroSizeInteractives.length > 0) {
        add(
          "interactive-visible-dimensions",
          "serious",
          `${zeroSizeInteractives.length} interactive button/link(s) in main flow have zero visible dimensions.`,
          zeroSizeInteractives,
        );
      }
      if (undersizedFontInteractives.length > 0) {
        add(
          "interactive-font-floor",
          "serious",
          `${undersizedFontInteractives.length} interactive button/link(s) in main flow have computed font-size < ${minInteractiveFontPx}px.`,
          undersizedFontInteractives,
        );
      }

      // 6b. 390px mobile touch-target floor (>= 44px) on primary interactive controls
      const undersizedTouchTargets = [];
      if (shouldCheckTouchTargets) {
        const primarySelectors = [
          "header button",
          "header a[href]",
          "main button",
          "main [role='button']",
          "main input[type='submit']",
          "main a[href]",
        ].join(", ");
        const primaryControls = [...document.querySelectorAll(primarySelectors)].filter((el) => {
          if (el.classList.contains("ph-skip")) return false;
          return isVisible(el);
        });
        for (const el of primaryControls) {
          const rect = el.getBoundingClientRect();
          const minH = minTouchTargetPx - 0.5;
          const minW = minTouchTargetPx - 0.5;
          if (rect.height < minH || rect.width < minW) {
            undersizedTouchTargets.push(
              `${describeEl(el)} (${Math.round(rect.width)}x${Math.round(rect.height)}px)`,
            );
          }
        }
        if (undersizedTouchTargets.length > 0) {
          add(
            "mobile-touch-target",
            "serious",
            `${undersizedTouchTargets.length} primary interactive control(s) at mobile viewport are smaller than ${minTouchTargetPx}x${minTouchTargetPx}px.`,
            undersizedTouchTargets,
          );
        }
      }

      // 7. Button and link accessible names (WCAG 4.1.2)
      const unnamedButtons = [...document.querySelectorAll('button, [role="button"]')]
        .filter(isVisible)
        .filter((el) => !accessibleName(el));
      if (unnamedButtons.length > 0) {
        add(
          "button-name",
          "critical",
          `${unnamedButtons.length} visible button(s) lack an accessible name.`,
          unnamedButtons.map(describeEl),
        );
      }

      const unnamedLinks = [...document.querySelectorAll("a[href]")]
        .filter(isVisible)
        .filter((el) => !accessibleName(el));
      if (unnamedLinks.length > 0) {
        add(
          "link-name",
          "serious",
          `${unnamedLinks.length} visible link(s) lack an accessible name.`,
          unnamedLinks.map(describeEl),
        );
      }

      // 8. Form control labels (WCAG 1.3.1 / 3.3.2)
      const unlabeledInputs = [...document.querySelectorAll("input, textarea, select")]
        .filter(isVisible)
        .filter((el) => {
          if (el.tagName === "INPUT") {
            const type = (el.getAttribute("type") || "text").toLowerCase();
            if (["hidden", "submit", "button", "reset"].includes(type)) return false;
          }
          if ((el.getAttribute("aria-label") || "").trim()) return false;
          if (labelledByText(el)) return false;
          if (el.closest("label")) return false;
          if (el.id) {
            const label = document.querySelector(`label[for="${CSS.escape(el.id)}"]`);
            if (label && (label.textContent || "").trim()) return false;
          }
          return true;
        });
      if (unlabeledInputs.length > 0) {
        add(
          "label",
          "critical",
          `${unlabeledInputs.length} visible form control(s) lack an associated label.`,
          unlabeledInputs.map(describeEl),
        );
      }

      // 9. Modal dialog semantics (WCAG 4.1.2)
      const invalidDialogs = [...document.querySelectorAll('[role="dialog"], dialog[open]')]
        .filter(isVisible)
        .filter((el) => {
          const isNativeDialog = el.tagName === "DIALOG";
          const hasModal = isNativeDialog || el.getAttribute("aria-modal") === "true";
          const hasName = Boolean((el.getAttribute("aria-label") || "").trim() || labelledByText(el));
          return !hasModal || !hasName;
        });
      if (invalidDialogs.length > 0) {
        add(
          "aria-dialog-name",
          "serious",
          "Visible modal dialogs must set aria-modal='true' (or native <dialog>) and an accessible name.",
          invalidDialogs.map(describeEl),
        );
      }

      // 10. Live status regions validity (WCAG 4.1.3)
      const invalidLive = [...document.querySelectorAll("[aria-live]")].filter((el) => {
        const value = el.getAttribute("aria-live");
        return value !== "polite" && value !== "assertive" && value !== "off";
      });
      if (invalidLive.length > 0) {
        add(
          "aria-valid-attr-value",
          "critical",
          "Invalid aria-live attribute value found.",
          invalidLive.map(describeEl),
        );
      }

      // 11. Images alt text (WCAG 1.1.1)
      const imagesWithoutAlt = [...document.querySelectorAll("img")]
        .filter(isVisible)
        .filter((img) => !img.hasAttribute("alt"));
      if (imagesWithoutAlt.length > 0) {
        add(
          "image-alt",
          "critical",
          `${imagesWithoutAlt.length} visible <img> element(s) missing alt attribute.`,
          imagesWithoutAlt.map(describeEl),
        );
      }

      // 12. Positive tabindex anti-pattern (WCAG 2.4.3)
      const positiveTabIndex = [...document.querySelectorAll("[tabindex]")]
        .filter(isVisible)
        .filter((el) => Number(el.getAttribute("tabindex")) > 0);
      if (positiveTabIndex.length > 0) {
        add(
          "tabindex",
          "serious",
          "Interactive elements should not use positive tabindex values.",
          positiveTabIndex.map(describeEl),
        );
      }

      // 13. Colour-contrast token verification (WCAG 1.4.3 AA >= 4.5:1)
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

      const rootStyles = window.getComputedStyle(document.documentElement);
      const tokenPairs = [
        ["--ph-ink", "--ph-paper", 4.5],
        ["--ph-ink", "--ph-surface", 4.5],
        ["--ph-muted", "--ph-paper", 4.5],
        ["--ph-muted", "--ph-surface", 4.5],
        ["--ph-accent-ink", "--ph-accent", 4.5],
        ["--ph-danger-ink", "--ph-danger", 4.5],
        ["--ph-danger", "--ph-danger-soft", 4.5],
        ["--ph-gold", "--ph-night", 4.5],
        ["--ph-night-ink", "--ph-night", 4.5],
      ];
      for (const [fgToken, bgToken, minRatio] of tokenPairs) {
        const fgRaw = rootStyles.getPropertyValue(fgToken).trim();
        const bgRaw = rootStyles.getPropertyValue(bgToken).trim();
        if (!fgRaw || !bgRaw) continue;
        const fg = parseHexOrRgb(fgRaw);
        const bg = parseHexOrRgb(bgRaw);
        if (!fg || !bg) continue;
        const ratio = contrastRatio(fg, bg);
        if (ratio < minRatio) {
          add(
            "color-contrast-tokens",
            "serious",
            `Token pair ${fgToken} (${fgRaw}) on ${bgToken} (${bgRaw}) has contrast ${ratio.toFixed(2)}:1 (< ${minRatio}:1).`,
            [`${fgToken} / ${bgToken}`],
          );
        }
      }

      // 14. Computed foreground/background contrast on solid-surface elements (used in dark-mode pass)
      if (shouldCheckComputedContrast) {
        const hasPhotoOrCanvasBackdrop = (el) => {
          let cur = el;
          while (cur && cur !== document.documentElement) {
            const st = window.getComputedStyle(cur);
            if (st.backgroundImage && st.backgroundImage.includes("url(")) return true;
            if (cur.classList?.contains("lp-hero") || cur.classList?.contains("lp-close")) return true;
            const bg = parseHexOrRgb(st.backgroundColor);
            if (bg && bg[3] >= 0.99 && (!st.backgroundImage || st.backgroundImage === "none")) {
              return false;
            }
            cur = cur.parentElement;
          }
          return false;
        };

        const resolveEffectiveBg = (el) => {
          const layers = [];
          let cur = el;
          while (cur) {
            const st = window.getComputedStyle(cur);
            // Skip elements styled with CSS gradients where computed backgroundColor is transparent/fallback.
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

        const contrastFailures = [];
        const textNodes = [...document.querySelectorAll("main h1, main h2, main h3, main p, main label, main a[href], main button, main input, main li")].filter(
          (el) => {
            if (el.classList.contains("ph-skip")) return false;
            if (!isVisible(el)) return false;
            if (hasPhotoOrCanvasBackdrop(el)) return false;
            const directText = [...el.childNodes]
              .filter((n) => n.nodeType === Node.TEXT_NODE)
              .map((n) => (n.textContent || "").trim())
              .join("");
            if (!directText && el.tagName !== "INPUT") return false;
            return true;
          },
        );

        for (const el of textNodes) {
          const st = window.getComputedStyle(el);
          const fgParsed = parseHexOrRgb(st.color);
          const bgParsed = resolveEffectiveBg(el);
          if (!fgParsed || !bgParsed) continue;
          const fgEff = fgParsed[3] < 0.99 ? compositeOver(fgParsed, bgParsed) : fgParsed;
          const ratio = contrastRatio(fgEff, bgParsed);
          const fontSize = parseFloat(st.fontSize) || 16;
          const fontWeight = parseInt(st.fontWeight, 10) || 400;
          const isLarge = fontSize >= 24 || (fontSize >= 18.66 && fontWeight >= 700);
          const minRatio = isLarge ? 3.0 : 4.5;
          if (ratio < minRatio) {
            contrastFailures.push(
              `${describeEl(el)} ratio=${ratio.toFixed(2)}:1 (< ${minRatio}:1, fg=${st.color})`,
            );
          }
        }
        if (contrastFailures.length > 0) {
          add(
            "dark-mode-computed-contrast",
            "serious",
            `${contrastFailures.length} visible element(s) failed computed WCAG AA contrast in dark mode.`,
            contrastFailures,
          );
        }
      }

      return {
        lang,
        innerWidth,
        scrollWidth,
        overflowPx,
        h1Count: h1s.length,
        mainCount: mains.length,
        mainBox,
        skipLinkCount: skipLinks.length,
        interactiveCount: mainInteractives.length,
        minInteractiveFontPx: minInteractiveFontPxObserved,
        undersizedTouchTargetCount: undersizedTouchTargets.length,
        liveRegionCount: document.querySelectorAll('[role="status"], [role="alert"], [aria-live]').length,
        violations,
      };
    },
    {
      spec: routeSpec,
      minInteractiveFontPx: MIN_INTERACTIVE_FONT_PX,
      minTouchTargetPx: MIN_MOBILE_TOUCH_TARGET_PX,
      shouldCheckTouchTargets: checkTouchTargets,
      shouldCheckComputedContrast: checkComputedContrast,
    },
  );
}

/** Verifies keyboard Tab reaches a visible focusable element (and reveals skip link when focused). */
async function checkKeyboardFocus(page) {
  await page.keyboard.press("Tab");
  const focused = await page.evaluate(() => {
    const el = document.activeElement;
    if (!el || el === document.body || el === document.documentElement) return null;
    const style = window.getComputedStyle(el);
    const rect = el.getBoundingClientRect();
    const isSkip =
      el.tagName === "A" &&
      (String(el.className || "").toLowerCase().includes("skip") ||
        (el.getAttribute("href") || "").startsWith("#"));
    return {
      tag: el.tagName.toLowerCase(),
      isSkip,
      width: Math.round(rect.width),
      height: Math.round(rect.height),
      top: Math.round(rect.top),
      bottom: Math.round(rect.bottom),
      outline: style.outlineStyle,
      boxShadow: style.boxShadow,
    };
  });
  const violations = [];
  if (!focused) {
    violations.push({
      id: "keyboard-focusable",
      impact: "serious",
      description: "Pressing Tab did not move focus to any interactive element.",
      nodes: ["body"],
    });
    return violations;
  }
  if (focused.width <= 0 || focused.height <= 0 || focused.bottom <= 0) {
    violations.push({
      id: "skip-link-visible-on-focus",
      impact: "serious",
      description: `First Tab focus target <${focused.tag}> is not visibly positioned inside the viewport (${focused.width}x${focused.height}, top=${focused.top}, bottom=${focused.bottom}).`,
      nodes: [`<${focused.tag}>`],
    });
  }
  return violations;
}

/** WCAG 2.4.11: tab through visible controls and fail when a focused control is entirely covered. */
async function checkFocusNotObscured(page) {
  const violations = [];
  const seen = new Set();
  for (let step = 0; step < 40; step += 1) {
    await page.keyboard.press("Tab");
    const sample = await page.evaluate(() => {
      const el = document.activeElement;
      if (!el || el === document.body || el === document.documentElement) return null;
      const rect = el.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) return null;
      const key = `${el.tagName}:${Math.round(rect.top)}:${Math.round(rect.left)}:${(el.textContent || "").slice(0, 40)}`;
      const inset = 2;
      const points = [
        [rect.left + rect.width / 2, rect.top + rect.height / 2],
        [rect.left + inset, rect.top + inset],
        [rect.right - inset, rect.top + inset],
        [rect.left + inset, rect.bottom - inset],
        [rect.right - inset, rect.bottom - inset],
      ];
      const hits = points.map(([x, y]) => {
        const top = document.elementFromPoint(x, y);
        return { self: Boolean(top && (top === el || el.contains(top))) };
      });
      return { key, tag: el.tagName.toLowerCase(), hits };
    });
    if (!sample) continue;
    if (seen.has(sample.key)) break;
    seen.add(sample.key);
    if (focusEntirelyObscured(sample.hits)) {
      violations.push({
        id: "focus-not-obscured",
        impact: "serious",
        description: `Focused <${sample.tag}> is entirely hidden by other page content.`,
        nodes: [`<${sample.tag}>`],
      });
    }
  }
  return violations;
}

async function runAxeIfAvailable(page, axePath) {
  if (!axePath) return { available: false, violations: [] };
  await page.addScriptTag({ path: axePath });
  const results = await page.evaluate(async () => {
    // eslint-disable-next-line no-undef
    const res = await axe.run(document, {
      runOnly: { type: "tag", values: ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"] },
    });
    return res.violations
      .filter((v) => v.impact === "critical" || v.impact === "serious")
      .map((v) => ({
        id: `axe:${v.id}`,
        impact: v.impact,
        description: `${v.help} :: ${(v.nodes[0]?.any ?? []).concat(v.nodes[0]?.all ?? []).map((c) => c.message).join(" | ").slice(0, 220)}`,
        nodes: v.nodes.slice(0, 6).map((n) => n.target.join(" ")),
      }));
  });
  return { available: true, violations: results };
}

export async function runAudit(argv = process.argv.slice(2)) {
  const hasBaseFlag = argv.includes("--base");
  const startServer = argv.includes("--start-server");
  const only = argv.includes("--only") ? new Set(argv[argv.indexOf("--only") + 1].split(",")) : null;
  const publicOnly = argv.includes("--public-only") || startServer;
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

    const axePath = resolveLocalAxePath();
    // The built-in heuristics are only a fallback. CI must never pass on them alone (axe-core was undeclared until Wave 18).
    if (!axePath && (process.env.CI || process.env.REQUIRE_AXE === "1")) {
      throw new Error("axe-core is required in CI but could not be resolved. Run pnpm install.");
    }
    let authState = null;
    let subjectId = null;

    if (!publicOnly) {
      try {
        const ctx = await createSession(base, "ui-audit-full@example.test", "Minh Tran");
        subjectId = await ensureMemorial(ctx);
        authState = await ctx.storageState();
        await ctx.dispose();
      } catch (err) {
        console.warn(`warning: authenticated routes skipped (${err instanceof Error ? err.message : String(err)})`);
      }
    }

    const routes = [
      ...PUBLIC_ROUTES,
      ...(authState && subjectId
        ? [
            { key: "home", path: "/app", expectedLang: null, auth: true },
            { key: "new", path: "/app/new", expectedLang: null, auth: true },
            { key: "overview", path: `/app/m/${subjectId}`, expectedLang: null, auth: true },
            { key: "voice", path: `/app/m/${subjectId}/voice`, expectedLang: null, auth: true },
            { key: "talk", path: `/app/m/${subjectId}/talk`, expectedLang: null, auth: true },
            { key: "people", path: `/app/m/${subjectId}/people`, expectedLang: null, auth: true },
            { key: "exports", path: `/app/m/${subjectId}/exports`, expectedLang: null, auth: true },
          ]
        : []),
    ].filter((r) => !only || only.has(r.key));

    browser = await chromium.launch();
    const entries = [];
    let failingChecks = 0;

    for (const vp of VIEWPORTS) {
      for (const route of routes) {
        const context = await browser.newContext({
          viewport: { width: vp.w, height: vp.h },
          deviceScaleFactor: vp.mobile ? 2 : 1,
          isMobile: vp.mobile,
          hasTouch: vp.mobile,
          storageState: route.auth ? authState : undefined,
        });
        const page = await context.newPage();
        const pageErrors = [];
        const consoleErrors = [];
        page.on("pageerror", (err) => pageErrors.push(err.message.slice(0, 200)));
        page.on("console", (msg) => {
          if (msg.type() === "error") {
            consoleErrors.push(msg.text().slice(0, 200));
          }
        });

        let status = null;
        try {
          const res = await page.goto(base + route.path, { waitUntil: "networkidle", timeout: 60_000 });
          status = res?.status() ?? null;
        } catch (err) {
          entries.push({
            route: route.key,
            path: route.path,
            viewport: vp.name,
            width: vp.w,
            height: vp.h,
            status: "NAV_ERROR",
            pageErrors,
            consoleErrors,
            violations: [
              {
                id: "navigation",
                impact: "critical",
                description: err instanceof Error ? err.message : String(err),
                nodes: [route.path],
              },
            ],
          });
          failingChecks += 1;
          await context.close();
          continue;
        }

        await page.waitForTimeout(route.key === "landing" || route.key === "vi" ? 800 : 300);

        const structured = await runStructuredWcagChecks(page, route, {
          checkTouchTargets: vp.mobile,
        });
        // axe runs on the pristine page first: tabbing reveals the skip link over the header and would be scored as an obscured target.
        const axe = await runAxeIfAvailable(page, axePath);
        const focusViolations = [...(await checkKeyboardFocus(page)), ...(await checkFocusNotObscured(page))];

        const runtimeViolations = [];
        if (status !== null && status >= 400) {
          runtimeViolations.push({
            id: "http-status",
            impact: "critical",
            description: `Route ${route.path} returned HTTP ${status}.`,
            nodes: [route.path],
          });
        }
        if (pageErrors.length > 0) {
          runtimeViolations.push({
            id: "page-error",
            impact: "critical",
            description: `${pageErrors.length} uncaught page error(s).`,
            nodes: pageErrors.slice(0, 6),
          });
        }
        if (consoleErrors.length > 0) {
          runtimeViolations.push({
            id: "console-error",
            impact: "serious",
            description: `${consoleErrors.length} browser console error(s).`,
            nodes: consoleErrors.slice(0, 6),
          });
        }

        const allViolations = [
          ...structured.violations,
          ...focusViolations,
          ...axe.violations,
          ...runtimeViolations,
        ];
        const blocking = allViolations.filter((v) => v.impact === "critical" || v.impact === "serious");
        failingChecks += blocking.length;

        entries.push({
          route: route.key,
          path: route.path,
          viewport: vp.name,
          width: vp.w,
          height: vp.h,
          status,
          lang: structured.lang,
          scrollWidth: structured.scrollWidth,
          innerWidth: structured.innerWidth,
          overflowPx: structured.overflowPx,
          h1Count: structured.h1Count,
          mainCount: structured.mainCount,
          mainBox: structured.mainBox,
          skipLinkCount: structured.skipLinkCount,
          interactiveCount: structured.interactiveCount,
          minInteractiveFontPx: structured.minInteractiveFontPx,
          liveRegionCount: structured.liveRegionCount,
          axeEngine: axe.available ? "axe-core" : "built-in-wcag",
          pageErrors,
          consoleErrors,
          violations: allViolations,
        });

        await context.close();
      }
    }

    // Dark-mode pass (colorScheme: "dark") checking computed contrast on public routes including trust & auth pages.
    const darkRoutes = routes.filter((r) => DARK_MODE_ROUTE_KEYS.has(r.key));
    for (const route of darkRoutes) {
      const vp = VIEWPORTS[0];
      const context = await browser.newContext({
        viewport: { width: vp.w, height: vp.h },
        deviceScaleFactor: 1,
        isMobile: false,
        hasTouch: false,
        colorScheme: "dark",
        storageState: route.auth ? authState : undefined,
      });
      const page = await context.newPage();
      const pageErrors = [];
      const consoleErrors = [];
      page.on("pageerror", (err) => pageErrors.push(err.message.slice(0, 200)));
      page.on("console", (msg) => {
        if (msg.type() === "error") {
          consoleErrors.push(msg.text().slice(0, 200));
        }
      });

      let status = null;
      try {
        const res = await page.goto(base + route.path, { waitUntil: "networkidle", timeout: 60_000 });
        status = res?.status() ?? null;
      } catch (err) {
        entries.push({
          route: route.key,
          path: route.path,
          viewport: `${vp.name}-dark`,
          colorScheme: "dark",
          width: vp.w,
          height: vp.h,
          status: "NAV_ERROR",
          pageErrors,
          consoleErrors,
          violations: [
            {
              id: "navigation",
              impact: "critical",
              description: err instanceof Error ? err.message : String(err),
              nodes: [route.path],
            },
          ],
        });
        failingChecks += 1;
        await context.close();
        continue;
      }

      await page.waitForTimeout(route.key === "landing" ? 800 : 300);

      const structured = await runStructuredWcagChecks(page, route, {
        checkComputedContrast: true,
      });
      const axe = await runAxeIfAvailable(page, axePath);
      const focusViolations = await checkFocusNotObscured(page);

      const runtimeViolations = [];
      if (status !== null && status >= 400) {
        runtimeViolations.push({
          id: "http-status",
          impact: "critical",
          description: `Route ${route.path} returned HTTP ${status} in dark mode.`,
          nodes: [route.path],
        });
      }
      if (pageErrors.length > 0) {
        runtimeViolations.push({
          id: "page-error",
          impact: "critical",
          description: `${pageErrors.length} uncaught page error(s) in dark mode.`,
          nodes: pageErrors.slice(0, 6),
        });
      }
      if (consoleErrors.length > 0) {
        runtimeViolations.push({
          id: "console-error",
          impact: "serious",
          description: `${consoleErrors.length} browser console error(s) in dark mode.`,
          nodes: consoleErrors.slice(0, 6),
        });
      }

      const allViolations = [...structured.violations, ...axe.violations, ...focusViolations, ...runtimeViolations];
      const blocking = allViolations.filter((v) => v.impact === "critical" || v.impact === "serious");
      failingChecks += blocking.length;

      entries.push({
        route: route.key,
        path: route.path,
        viewport: `${vp.name}-dark`,
        colorScheme: "dark",
        width: vp.w,
        height: vp.h,
        status,
        lang: structured.lang,
        scrollWidth: structured.scrollWidth,
        innerWidth: structured.innerWidth,
        overflowPx: structured.overflowPx,
        h1Count: structured.h1Count,
        mainCount: structured.mainCount,
        mainBox: structured.mainBox,
        skipLinkCount: structured.skipLinkCount,
        interactiveCount: structured.interactiveCount,
        minInteractiveFontPx: structured.minInteractiveFontPx,
        liveRegionCount: structured.liveRegionCount,
        axeEngine: axe.available ? "axe-core" : "built-in-wcag",
        pageErrors,
        consoleErrors,
        violations: allViolations,
      });

      await context.close();
    }

    const summary = {
      base,
      startServer,
      axeCoreInstalled: Boolean(axePath),
      checkedRoutes: routes.length,
      checkedViewports: VIEWPORTS.map((v) => `${v.name}@${v.w}x${v.h}`),
      totalChecks: entries.length,
      blockingViolations: failingChecks,
      results: entries,
    };

    if (outPath) {
      mkdirSync(dirname(outPath), { recursive: true });
      writeFileSync(outPath, JSON.stringify(summary, null, 2));
    }

    if (jsonOutput) {
      console.log(JSON.stringify(summary, null, 2));
    } else {
      for (const entry of entries) {
        const blocking = entry.violations.filter((v) => v.impact === "critical" || v.impact === "serious");
        const marker = blocking.length === 0 ? "PASS" : "FAIL";
        const overflowInfo =
          typeof entry.overflowPx === "number" ? `overflow=${entry.overflowPx}px` : "overflow=-";
        const fontInfo =
          typeof entry.minInteractiveFontPx === "number" ? `minFont=${entry.minInteractiveFontPx}px` : "minFont=-";
        const mainInfo = entry.mainBox ? `main=${entry.mainBox.width}x${entry.mainBox.height}` : "main=-";
        console.log(
          `[${marker}] ${entry.route} (${entry.viewport}@${entry.width}x${entry.height}) status=${entry.status} lang=${entry.lang ?? "-"} ${overflowInfo} ${mainInfo} ${fontInfo} pageErr=${entry.pageErrors?.length ?? 0} consoleErr=${entry.consoleErrors?.length ?? 0} violations=${blocking.length}`,
        );
        for (const v of blocking) {
          console.log(`  - [${v.impact}] ${v.id}: ${v.description}${v.nodes?.length ? ` (${v.nodes.join(", ")})` : ""}`);
        }
      }
    }

    if (failingChecks > 0) {
      console.error(
        `UX-5 accessibility & responsive audit failed (${entries.length} checks, ${failingChecks} critical/serious violation(s)).`,
      );
      process.exitCode = 1;
      return summary;
    }
    if (!jsonOutput) {
      console.log(
        `UX-5 accessibility & responsive audit passed (${entries.length}/${entries.length} route-viewport checks, 0 critical/serious issues, 0 overflow).`,
      );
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
  runAudit().catch((err) => {
    console.error(err);
    process.exit(1);
  });
}
