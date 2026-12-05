#!/usr/bin/env node
// Automated WCAG 2.1 AA accessibility audit (UX-5) using Playwright.
// Runs locally without internet access: injects local `axe-core` when installed and always executes
// structured WCAG 2.1 AA DOM, keyboard-focus and colour-contrast token checks at 1440 px and 390 px.
//
// Usage:
//   node scripts/ui/axe-audit.mjs [--base http://localhost:3000] [--public-only] [--only landing,vi,exports] [--out report.json]
// Run the app with `node scripts/ui/dev-test.mjs` first so authenticated routes use the Neon test branch.

import { mkdirSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname } from "node:path";
import { chromium, request } from "playwright";

const require = createRequire(import.meta.url);

const args = process.argv.slice(2);
const base = args.includes("--base") ? args[args.indexOf("--base") + 1] : "http://localhost:3000";
const only = args.includes("--only") ? new Set(args[args.indexOf("--only") + 1].split(",")) : null;
const publicOnly = args.includes("--public-only");
const outPath = args.includes("--out") ? args[args.indexOf("--out") + 1] : null;

const PASSWORD = process.env.UI_AUDIT_PASSWORD ?? "AuditShot1!Aa";

const VIEWPORTS = [
  { name: "desktop", w: 1440, h: 900, mobile: false },
  { name: "mobile", w: 390, h: 844, mobile: true },
];

function resolveLocalAxePath() {
  try {
    return require.resolve("axe-core/axe.min.js");
  } catch {
    return null;
  }
}

async function createSession(email, name) {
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
 * In-page WCAG 2.1 AA checks that require zero network access.
 * Returns structured violations matching axe severity levels ("critical" | "serious" | "moderate").
 */
async function runStructuredWcagChecks(page, routeSpec) {
  return page.evaluate((spec) => {
    const violations = [];
    const add = (id, impact, description, nodes = []) => {
      violations.push({ id, impact, description, nodes: nodes.slice(0, 8) });
    };

    const isVisible = (el) => {
      if (!(el instanceof Element)) return false;
      if (el.closest('[aria-hidden="true"], [hidden], [inert]')) return false;
      const style = window.getComputedStyle(el);
      if (style.display === "none" || style.visibility === "hidden" || Number(style.opacity) === 0) return false;
      const rect = el.getBoundingClientRect();
      return rect.width > 0 || rect.height > 0;
    };

    const describeEl = (el) => {
      const tag = el.tagName.toLowerCase();
      const id = el.id ? `#${el.id}` : "";
      const cls = typeof el.className === "string" && el.className.trim() ? `.${el.className.trim().split(/\s+/).slice(0, 2).join(".")}` : "";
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
    } else if (spec.expectedLangPrefix && !lang.toLowerCase().startsWith(spec.expectedLangPrefix)) {
      add(
        "html-lang-valid",
        "serious",
        `Expected <html lang> to start with "${spec.expectedLangPrefix}", got "${lang}".`,
        [`<html lang="${lang}">`],
      );
    }

    // 2. Single visible h1 (WCAG 1.3.1 / 2.4.6)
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

    // 3. Main landmark region (WCAG 1.3.1)
    const mains = [...document.querySelectorAll('main, [role="main"]')].filter(isVisible);
    if (mains.length === 0) {
      add("landmark-one-main", "serious", "Page must have a visible <main> landmark.");
    } else if (mains.length > 1) {
      add("landmark-no-duplicate-main", "serious", `Page has ${mains.length} visible <main> landmarks.`, mains.map(describeEl));
    }

    // 4. Skip link (WCAG 2.4.1)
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

    // 5. Button and link accessible names (WCAG 4.1.2)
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

    // 6. Form control labels (WCAG 1.3.1 / 3.3.2)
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

    // 7. Modal dialog semantics (WCAG 4.1.2)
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

    // 8. Live status regions validity (WCAG 4.1.3)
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

    // 9. Images alt text (WCAG 1.1.1)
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

    // 10. Positive tabindex anti-pattern (WCAG 2.4.3)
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

    // 11. Colour-contrast token verification (WCAG 1.4.3 AA >= 4.5:1)
    const parseHexOrRgb = (raw) => {
      const value = (raw || "").trim();
      const hexMatch = value.match(/^#([0-9a-f]{3}|[0-9a-f]{6})$/i);
      if (hexMatch) {
        let hex = hexMatch[1];
        if (hex.length === 3) hex = hex.split("").map((c) => c + c).join("");
        return [parseInt(hex.slice(0, 2), 16), parseInt(hex.slice(2, 4), 16), parseInt(hex.slice(4, 6), 16)];
      }
      const rgbMatch = value.match(/^rgba?\((\d+)[,\s]+(\d+)[,\s]+(\d+)/i);
      if (rgbMatch) return [Number(rgbMatch[1]), Number(rgbMatch[2]), Number(rgbMatch[3])];
      return null;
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

    return {
      lang,
      h1Count: h1s.length,
      mainCount: mains.length,
      liveRegionCount: document.querySelectorAll('[role="status"], [role="alert"], [aria-live]').length,
      violations,
    };
  }, routeSpec);
}

/** Verifies keyboard Tab reaches a focusable element cleanly. */
async function checkKeyboardFocus(page) {
  await page.keyboard.press("Tab");
  const focused = await page.evaluate(() => {
    const el = document.activeElement;
    if (!el || el === document.body || el === document.documentElement) return null;
    const style = window.getComputedStyle(el);
    return {
      tag: el.tagName.toLowerCase(),
      outline: style.outlineStyle,
      boxShadow: style.boxShadow,
    };
  });
  if (!focused) {
    return [
      {
        id: "keyboard-focusable",
        impact: "serious",
        description: "Pressing Tab did not move focus to any interactive element.",
        nodes: ["body"],
      },
    ];
  }
  return [];
}

async function runAxeIfAvailable(page, axePath) {
  if (!axePath) return { available: false, violations: [] };
  await page.addScriptTag({ path: axePath });
  const results = await page.evaluate(async () => {
    // eslint-disable-next-line no-undef
    const res = await axe.run(document, {
      runOnly: { type: "tag", values: ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"] },
    });
    return res.violations
      .filter((v) => v.impact === "critical" || v.impact === "serious")
      .map((v) => ({
        id: `axe:${v.id}`,
        impact: v.impact,
        description: v.help,
        nodes: v.nodes.slice(0, 6).map((n) => n.target.join(" ")),
      }));
  });
  return { available: true, violations: results };
}

async function main() {
  const axePath = resolveLocalAxePath();
  let authState = null;
  let subjectId = null;

  if (!publicOnly) {
    try {
      const ctx = await createSession("ui-audit-full@example.test", "Minh Tran");
      subjectId = await ensureMemorial(ctx);
      authState = await ctx.storageState();
      await ctx.dispose();
    } catch (err) {
      console.warn(`warning: authenticated routes skipped (${err instanceof Error ? err.message : String(err)})`);
    }
  }

  const routes = [
    { key: "landing", path: "/", expectedLangPrefix: "en", auth: false },
    { key: "vi", path: "/vi", expectedLangPrefix: "vi", auth: false },
    { key: "sign-in", path: "/auth/sign-in", expectedLangPrefix: "en", auth: false },
    { key: "sign-up", path: "/auth/sign-up", expectedLangPrefix: "en", auth: false },
    ...(authState && subjectId
      ? [
          { key: "home", path: "/app", expectedLangPrefix: null, auth: true },
          { key: "new", path: "/app/new", expectedLangPrefix: null, auth: true },
          { key: "overview", path: `/app/m/${subjectId}`, expectedLangPrefix: null, auth: true },
          { key: "voice", path: `/app/m/${subjectId}/voice`, expectedLangPrefix: null, auth: true },
          { key: "talk", path: `/app/m/${subjectId}/talk`, expectedLangPrefix: null, auth: true },
          { key: "people", path: `/app/m/${subjectId}/people`, expectedLangPrefix: null, auth: true },
          { key: "exports", path: `/app/m/${subjectId}/exports`, expectedLangPrefix: null, auth: true },
        ]
      : []),
  ].filter((r) => !only || only.has(r.key));

  const browser = await chromium.launch();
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
      page.on("pageerror", (err) => pageErrors.push(err.message.slice(0, 200)));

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
          status: "NAV_ERROR",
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

      await page.waitForTimeout(route.key === "landing" || route.key === "vi" ? 1200 : 500);

      const structured = await runStructuredWcagChecks(page, route);
      const focusViolations = await checkKeyboardFocus(page);
      const axe = await runAxeIfAvailable(page, axePath);

      const allViolations = [...structured.violations, ...focusViolations, ...axe.violations];
      const blocking = allViolations.filter((v) => v.impact === "critical" || v.impact === "serious");
      failingChecks += blocking.length;

      entries.push({
        route: route.key,
        path: route.path,
        viewport: vp.name,
        width: vp.w,
        status,
        lang: structured.lang,
        h1Count: structured.h1Count,
        mainCount: structured.mainCount,
        liveRegionCount: structured.liveRegionCount,
        axeEngine: axe.available ? "axe-core" : "built-in-wcag",
        pageErrors,
        violations: allViolations,
      });

      await context.close();
    }
  }

  await browser.close();

  const summary = {
    base,
    axeCoreInstalled: Boolean(axePath),
    checkedRoutes: routes.length,
    checkedViewports: VIEWPORTS.map((v) => `${v.name}@${v.w}`),
    blockingViolations: failingChecks,
    results: entries,
  };

  if (outPath) {
    mkdirSync(dirname(outPath), { recursive: true });
    writeFileSync(outPath, JSON.stringify(summary, null, 2));
  }

  for (const entry of entries) {
    const blocking = entry.violations.filter((v) => v.impact === "critical" || v.impact === "serious");
    const marker = blocking.length === 0 ? "PASS" : "FAIL";
    console.log(
      `[${marker}] ${entry.route} (${entry.viewport}@${entry.width}) status=${entry.status} lang=${entry.lang ?? "-"} violations=${blocking.length}`,
    );
    for (const v of blocking) {
      console.log(`  - [${v.impact}] ${v.id}: ${v.description}${v.nodes?.length ? ` (${v.nodes.join(", ")})` : ""}`);
    }
  }

  if (failingChecks > 0) {
    console.error(`UX-5 accessibility audit failed with ${failingChecks} critical/serious violation(s).`);
    process.exit(1);
  }
  console.log(`UX-5 accessibility audit passed (${entries.length} route-viewport checks, 0 critical/serious issues).`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
