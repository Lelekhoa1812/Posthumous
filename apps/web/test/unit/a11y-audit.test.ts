import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { ERASURE_STAGES, erasureMessages } from "@/lib/i18n/erasure";
import { landingCopy } from "@/lib/i18n/landing";
import { legalCopy } from "@/lib/i18n/legal";
import { navMessages } from "@/lib/i18n/messages";
import { peopleMessages } from "@/lib/i18n/people";
import { stepUpMessages } from "@/lib/i18n/step-up";
import { storiesCopy } from "@/lib/i18n/stories";
import { talkCopy } from "@/lib/i18n/talk";
import { usageMessages } from "@/lib/i18n/usage";

const WEB_ROOT = resolve(import.meta.dirname, "../..");

function readWebFile(relPath: string): string {
  return readFileSync(resolve(WEB_ROOT, relPath), "utf8");
}

function parseHexColor(hex: string): [number, number, number] {
  const clean = hex.trim().replace(/^#/, "");
  const full = clean.length === 3 ? clean.split("").map((c) => c + c).join("") : clean;
  return [
    parseInt(full.slice(0, 2), 16),
    parseInt(full.slice(2, 4), 16),
    parseInt(full.slice(4, 6), 16),
  ];
}

function relativeLuminance([r, g, b]: [number, number, number]): number {
  const linear = [r, g, b].map((channel) => {
    const s = channel / 255;
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * linear[0] + 0.7152 * linear[1] + 0.0722 * linear[2];
}

function contrastRatio(fgHex: string, bgHex: string): number {
  const l1 = relativeLuminance(parseHexColor(fgHex));
  const l2 = relativeLuminance(parseHexColor(bgHex));
  return (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
}

function extractCssVars(cssBlock: string): Record<string, string> {
  const vars: Record<string, string> = {};
  for (const match of cssBlock.matchAll(/(--ph-[a-z0-9-]+)\s*:\s*([^;]+);/gi)) {
    vars[match[1]] = match[2].trim();
  }
  return vars;
}

/** Recursively collects every user-facing string from an i18n dictionary (invoking template functions safely). */
function collectStrings(value: unknown, out: string[] = []): string[] {
  if (typeof value === "string") {
    out.push(value);
  } else if (typeof value === "function") {
    try {
      const sample = (value as (...args: unknown[]) => unknown)("Sample", 2, 1);
      if (typeof sample === "string") out.push(sample);
    } catch {
      // Ignore functions requiring specific union arguments; handled explicitly if needed.
    }
  } else if (Array.isArray(value)) {
    for (const item of value) collectStrings(item, out);
  } else if (value && typeof value === "object") {
    for (const v of Object.values(value)) collectStrings(v, out);
  }
  return out;
}

/** Finds JSX tags like `<input ...>` or `<select ...>` (handling multi-line attributes). */
function findJsxOpeningTags(source: string, tagName: string): Array<{ tag: string; index: number }> {
  const results: Array<{ tag: string; index: number }> = [];
  const regex = new RegExp(`<${tagName}\\b`, "g");
  for (const match of source.matchAll(regex)) {
    const start = match.index ?? 0;
    let i = start + match[0].length;
    let depth = 0;
    let inString: '"' | "'" | "`" | null = null;
    while (i < source.length) {
      const ch = source[i];
      if (inString) {
        if (ch === "\\" && i + 1 < source.length) {
          i += 2;
          continue;
        }
        if (ch === inString) inString = null;
      } else if (ch === '"' || ch === "'" || ch === "`") {
        inString = ch;
      } else if (ch === "{") {
        depth += 1;
      } else if (ch === "}") {
        depth = Math.max(0, depth - 1);
      } else if (ch === ">" && depth === 0) {
        results.push({ tag: source.slice(start, i + 1), index: start });
        break;
      }
      i += 1;
    }
  }
  return results;
}

function isWrappedInLabel(source: string, index: number): boolean {
  const before = source.slice(Math.max(0, index - 800), index);
  const lastOpen = before.lastIndexOf("<label");
  const lastClose = before.lastIndexOf("</label>");
  return lastOpen !== -1 && lastOpen > lastClose;
}

function hasExplicitLabelFor(source: string, tag: string): boolean {
  if (/aria-label\s*=|aria-labelledby\s*=/.test(tag)) return true;
  const idMatch = tag.match(/\bid\s*=\s*(?:"([^"]+)"|'([^']+)'|\{([^}]+)\})/);
  if (!idMatch) return false;
  const idVal = idMatch[1] ?? idMatch[2] ?? idMatch[3];
  if (!idVal) return false;
  return source.includes(`htmlFor="${idVal}"`) || source.includes(`htmlFor='${idVal}'`) || source.includes(`htmlFor={${idVal}}`);
}

const TARGET_COMPONENTS = [
  { name: "TalkRoom", path: "src/components/talk/talk-room.tsx" },
  { name: "ExportStudio", path: "src/components/exports/export-studio.tsx" },
  { name: "ErasurePanel", path: "src/components/exports/erasure-panel.tsx" },
  { name: "UsageSummary", path: "src/components/exports/usage-summary.tsx" },
  { name: "StepUpDialog", path: "src/components/step-up/step-up-dialog.tsx" },
  { name: "PeopleStudio", path: "src/components/people/people-studio.tsx" },
  { name: "VoiceStudio", path: "src/components/voice/voice-studio.tsx" },
] as const;

describe("UX-5 automated accessibility audit", () => {
  describe("interactive controls have accessible labels", () => {
    for (const component of TARGET_COMPONENTS) {
      it(`${component.name} labels every input, textarea and select`, () => {
        const src = readWebFile(component.path);
        for (const tagName of ["input", "textarea", "select"]) {
          const tags = findJsxOpeningTags(src, tagName);
          for (const { tag, index } of tags) {
            if (/type\s*=\s*["']hidden["']/.test(tag)) continue;
            const labelled = isWrappedInLabel(src, index) || hasExplicitLabelFor(src, tag);
            expect(labelled, `Unlabeled <${tagName}> in ${component.name}: ${tag}`).toBe(true);
          }
        }
      });

      it(`${component.name} has no empty or icon-only unlabeled <button> controls`, () => {
        const src = readWebFile(component.path);
        const buttonOpenings = findJsxOpeningTags(src, "button");
        for (const { tag, index } of buttonOpenings) {
          if (/aria-label\s*=|aria-labelledby\s*=/.test(tag)) continue;
          const closeIdx = src.indexOf("</button>", index + tag.length);
          expect(closeIdx, `Unclosed <button> in ${component.name}`).toBeGreaterThan(-1);
          const inner = src.slice(index + tag.length, closeIdx);
          // Strip decorative aria-hidden icons and verify non-empty accessible text/expression remains.
          const withoutIcons = inner.replace(/<[A-Z][A-Za-z0-9]*\b[^>]*aria-hidden[^>]*\/>/g, "").trim();
          expect(withoutIcons.length, `Unlabeled <button> in ${component.name}: ${tag}`).toBeGreaterThan(0);
        }
      });
    }
  });

  describe("live status regions and alerts", () => {
    it("wires role='status' and aria-live='polite' across TalkRoom, ExportStudio, ErasurePanel, StepUpDialog and VoiceStudio", () => {
      for (const rel of [
        "src/components/talk/talk-room.tsx",
        "src/components/exports/export-studio.tsx",
        "src/components/exports/erasure-panel.tsx",
        "src/components/step-up/step-up-dialog.tsx",
        "src/components/voice/voice-studio.tsx",
      ]) {
        const src = readWebFile(rel);
        expect(src, `${rel} must include role="status"`).toContain('role="status"');
        expect(src, `${rel} must include aria-live="polite"`).toContain('aria-live="polite"');
      }
    });

    it("announces errors via role='alert' in ExportStudio, ErasurePanel, PeopleStudio and VoiceStudio", () => {
      for (const rel of [
        "src/components/exports/export-studio.tsx",
        "src/components/exports/erasure-panel.tsx",
        "src/components/people/people-studio.tsx",
        "src/components/voice/voice-studio.tsx",
      ]) {
        const src = readWebFile(rel);
        expect(src, `${rel} must announce errors with role="alert"`).toContain('role="alert"');
      }
    });
  });

  describe("modal dialog semantics", () => {
    it("uses shared native <Dialog> primitive across StepUpDialog, PeopleStudio, VoiceStudio and StoryReview", () => {
      for (const rel of [
        "src/components/step-up/step-up-dialog.tsx",
        "src/components/people/people-studio.tsx",
        "src/components/voice/voice-studio.tsx",
        "src/components/stories/story-review.tsx",
      ]) {
        const src = readWebFile(rel);
        expect(src, `${rel} should use shared Dialog primitive`).toContain('from "@/components/ui/dialog"');
        expect(src, `${rel} should render <Dialog`).toContain("<Dialog");
      }
      const dialogPrimitive = readWebFile("src/components/ui/dialog.tsx");
      expect(dialogPrimitive).toContain("onCancel");
      expect(dialogPrimitive).toContain("showModal()");
    });

    it("wires aria-labelledby on native <dialog> elements in shared Dialog primitive and TalkRoom", () => {
      for (const rel of ["src/components/ui/dialog.tsx", "src/components/talk/talk-room.tsx"]) {
        const src = readWebFile(rel);
        const dialogs = findJsxOpeningTags(src, "dialog");
        expect(dialogs.length, `${rel} should render a <dialog>`).toBeGreaterThan(0);
        for (const { tag } of dialogs) {
          expect(tag, `${rel} <dialog> must set aria-labelledby or aria-label`).toMatch(/aria-labelledby=|aria-label=/);
        }
      }
    });
  });

  describe("reduced-motion CSS guards", () => {
    const stylesheets = [
      "src/styles/tokens.css",
      "src/components/app/page.module.css",
      "src/components/people/people.module.css",
      "src/components/exports/erasure.module.css",
      "src/components/exports/usage.module.css",
      "src/components/talk/talk.module.css",
      "src/components/voice/voice.module.css",
      "src/components/legal/legal.module.css",
    ];

    for (const cssPath of stylesheets) {
      it(`${cssPath} honours prefers-reduced-motion: reduce`, () => {
        const css = readWebFile(cssPath);
        expect(css).toContain("@media (prefers-reduced-motion: reduce)");
      });
    }
  });

  describe("WCAG 2.1 AA colour-contrast design tokens", () => {
    it("meets >= 4.5:1 contrast in both light and dark Candlelight-at-dusk token palettes", () => {
      const tokensCss = readWebFile("src/styles/tokens.css");
      const darkSplitIdx = tokensCss.indexOf("@media (prefers-color-scheme: dark)");
      expect(darkSplitIdx).toBeGreaterThan(0);

      const lightVars = extractCssVars(tokensCss.slice(0, darkSplitIdx));
      const darkVars = { ...lightVars, ...extractCssVars(tokensCss.slice(darkSplitIdx)) };

      const pairs: Array<[string, string, number]> = [
        ["--ph-ink", "--ph-paper", 4.5],
        ["--ph-ink", "--ph-surface", 4.5],
        ["--ph-muted", "--ph-paper", 4.5],
        ["--ph-muted", "--ph-surface", 4.5],
        ["--ph-accent-ink", "--ph-accent", 4.5],
        ["--ph-ok-ink", "--ph-ok", 4.5],
        ["--ph-danger-ink", "--ph-danger", 4.5],
        ["--ph-danger", "--ph-danger-soft", 4.5],
        ["--ph-gold", "--ph-night", 4.5],
        ["--ph-night-ink", "--ph-night", 4.5],
      ];

      for (const [modeName, palette] of [
        ["light", lightVars],
        ["dark", darkVars],
      ] as const) {
        for (const [fg, bg, minRatio] of pairs) {
          const ratio = contrastRatio(palette[fg], palette[bg]);
          expect(ratio, `${modeName} ${fg} (${palette[fg]}) on ${bg} (${palette[bg]})`).toBeGreaterThanOrEqual(minRatio);
        }
      }
    });
  });

  describe("document lang attribute and skip-link wiring", () => {
    it("sets <html lang={...}> in RootDocument and every root layout", () => {
      expect(readWebFile("src/components/landing/root-document.tsx")).toContain("<html lang={lang}");
      expect(readWebFile("src/app/(en)/layout.tsx")).toContain("lang={htmlLang(locale)}");
      expect(readWebFile("src/app/vi/layout.tsx")).toContain('lang="vi"');
      expect(readWebFile("src/app/app/layout.tsx")).toContain("lang={htmlLang(locale)}");
    });

    it("wires skip-to-main link targeting #app-main in AppShell", () => {
      const shell = readWebFile("src/components/app/app-shell.tsx");
      expect(shell).toContain('href="#app-main"');
      expect(shell).toContain('<main id="app-main"');
      expect(readWebFile("src/app/globals.css")).toContain(".ph-skip:focus");
    });
  });

  describe("Wave 6B feature contracts (ErasurePanel & PeopleStudio step-up)", () => {
    it("ErasurePanel renders the 4 ordered erasure stages, polls every 4s, handles 403 and step-up retry", () => {
      const src = readWebFile("src/components/exports/erasure-panel.tsx");
      expect(ERASURE_STAGES).toEqual([
        "voice_replicas",
        "storage_objects",
        "postgres_records",
        "deletion_ledger",
      ]);
      expect(src).toContain("POLL_INTERVAL_MS = 4_000");
      expect(src).toContain('res.code === "step_up_required"');
      expect(src).toContain("<StepUpDialog");
      expect(src).toContain("res.status === 403");
      expect(src).toContain("confirmInput.trim() === expectedPhrase");

      const exportsPage = readWebFile("src/app/app/m/[subjectId]/exports/page.tsx");
      expect(exportsPage).toContain("<ErasurePanel");
    });

    it("PeopleStudio handles step_up_required via StepUpDialog for createInvitation, stopTalk and removeMember", () => {
      const src = readWebFile("src/components/people/people-studio.tsx");
      const createIdx = src.indexOf("async function createInvitation");
      const stopIdx = src.indexOf("async function stopTalk");
      const removeIdx = src.indexOf("async function removeMember");
      expect(createIdx).toBeGreaterThan(-1);
      expect(stopIdx).toBeGreaterThan(createIdx);
      expect(removeIdx).toBeGreaterThan(stopIdx);

      expect(src.slice(createIdx, stopIdx)).toContain('res.code === "step_up_required"');
      expect(src.slice(stopIdx, removeIdx)).toContain('res.code === "step_up_required"');
      expect(src.slice(removeIdx)).toContain('res.code === "step_up_required"');
      expect(src).toContain("<StepUpDialog");
    });
  });

  describe("zero banned words and complete EN/VI copy in i18n bundles", () => {
    const BANNED_PATTERNS: Array<{ label: string; regex: RegExp }> = [
      { label: "voice clone / cloning", regex: /\b(voice\s+clone|clon(e|ed|ing))\b/i },
      { label: "replica", regex: /\breplica(s)?\b/i },
      { label: "avatar", regex: /\bavatar(s)?\b/i },
      { label: "digital twin", regex: /\bdigital\s+twin\b/i },
      { label: "chatbot", regex: /\bchatbot(s)?\b/i },
      { label: "synthetic", regex: /\bsynthetic\b/i },
      { label: "postgres", regex: /\bpostgres(ql)?\b/i },
      { label: "policy_epoch", regex: /\bpolicy_epoch\b/i },
      { label: "abac", regex: /\babac\b/i },
      { label: "rls", regex: /\brls\b/i },
      { label: "s3 bucket", regex: /\bs3\s+bucket\b/i },
      { label: "vector/embedding", regex: /\b(vector\s+db|embedding(s)?)\b/i },
      { label: "llm/rag", regex: /\b(llm|rag)\b/i },
    ];

    it("contains zero banned or technical jargon terms in EN and VI bundles", () => {
      const bundles = [
        { name: "messages:en-AU", data: navMessages("en-AU") },
        { name: "messages:vi-VN", data: navMessages("vi-VN") },
        { name: "people:en-AU", data: peopleMessages("en-AU") },
        { name: "people:vi-VN", data: peopleMessages("vi-VN") },
        { name: "stepUp:en-AU", data: stepUpMessages("en-AU") },
        { name: "stepUp:vi-VN", data: stepUpMessages("vi-VN") },
        { name: "stories:en-AU", data: storiesCopy("en-AU") },
        { name: "stories:vi-VN", data: storiesCopy("vi-VN") },
        { name: "landing:en-AU", data: landingCopy("en-AU") },
        { name: "landing:vi-VN", data: landingCopy("vi-VN") },
        { name: "talk:en", data: talkCopy("en") },
        { name: "talk:vi", data: talkCopy("vi") },
        { name: "erasure:en-AU", data: erasureMessages("en-AU") },
        { name: "erasure:vi-VN", data: erasureMessages("vi-VN") },
        { name: "usage:en-AU", data: usageMessages("en-AU") },
        { name: "usage:vi-VN", data: usageMessages("vi-VN") },
        { name: "legal:privacy:en-AU", data: legalCopy("privacy", "en-AU") },
        { name: "legal:privacy:vi-VN", data: legalCopy("privacy", "vi-VN") },
        { name: "legal:terms:en-AU", data: legalCopy("terms", "en-AU") },
        { name: "legal:terms:vi-VN", data: legalCopy("terms", "vi-VN") },
      ];

      for (const bundle of bundles) {
        const strings = collectStrings(bundle.data);
        expect(strings.length, `${bundle.name} should have copy`).toBeGreaterThan(0);
        for (const text of strings) {
          for (const rule of BANNED_PATTERNS) {
            expect(
              rule.regex.test(text),
              `Banned term (${rule.label}) found in ${bundle.name}: "${text}"`,
            ).toBe(false);
          }
        }
      }
    });

    it("provides complete EN and VI erasure stage labels and state copy", () => {
      for (const locale of ["en-AU", "vi-VN"] as const) {
        const copy = erasureMessages(locale);
        for (const stage of ERASURE_STAGES) {
          expect(copy.stages[stage].title.trim().length).toBeGreaterThan(0);
          expect(copy.stages[stage].description.trim().length).toBeGreaterThan(0);
        }
        for (const state of ["PENDING", "RUNNING", "COMPLETED", "FAILED"] as const) {
          expect(copy.requestStates[state].trim().length).toBeGreaterThan(0);
          expect(copy.stageStates[state].trim().length).toBeGreaterThan(0);
        }
        expect(copy.confirmInputLabel("Bà Nội Lan")).toContain("Bà Nội Lan");
        expect(copy.failedNotice(copy.stages.storage_objects.title)).toContain(copy.stages.storage_objects.title);
      }
    });
  });

  describe("UX-5 live Chromium audit harness (4 breakpoints × 4 public routes)", () => {
    const auditScript = readFileSync(resolve(WEB_ROOT, "../../scripts/ui/axe-audit.mjs"), "utf8");
    const ciWorkflow = readFileSync(resolve(WEB_ROOT, "../../.github/workflows/ci.yml"), "utf8");

    it("covers all 4 BUILD.md §9 breakpoints (1440/1024/768/390) across /, /vi, /auth/sign-in, /auth/sign-up", () => {
      for (const vp of [
        "w: 1440, h: 900",
        "w: 1024, h: 768",
        "w: 768, h: 1024",
        "w: 390, h: 844",
      ]) {
        expect(auditScript, `axe-audit.mjs must include viewport ${vp}`).toContain(vp);
      }
      for (const route of [
        'path: "/", expectedLang: "en-AU"',
        'path: "/vi", expectedLang: "vi"',
        'path: "/auth/sign-in", expectedLang: "en-AU"',
        'path: "/auth/sign-up", expectedLang: "en-AU"',
      ]) {
        expect(auditScript, `axe-audit.mjs must include route ${route}`).toContain(route);
      }
    });

    it("enforces zero overflow, non-zero main landmark, typography floor >= 12px, zero console/page errors, and --start-server teardown", () => {
      for (const marker of [
        "horizontal-overflow",
        "scrollWidth > innerWidth + 1",
        "main-nonzero-box",
        "skip-link-visible-on-focus",
        "focus-not-obscured",
        "interactive-visible-dimensions",
        "interactive-font-floor",
        "MIN_INTERACTIVE_FONT_PX = 12",
        "MIN_MOBILE_TOUCH_TARGET_PX = 44",
        "mobile-touch-target",
        'colorScheme: "dark"',
        "dark-mode-computed-contrast",
        "page-error",
        "console-error",
        "--start-server",
        "stopServer",
      ]) {
        expect(auditScript, `axe-audit.mjs must enforce ${marker}`).toContain(marker);
      }
    });

    it("wires UX-5 live Chromium audit into CI browser-e2e with zero-secret placeholder env", () => {
      expect(ciWorkflow).toContain("node scripts/ui/axe-audit.mjs --start-server");
      expect(ciWorkflow).toContain("pnpm --filter web build");
      expect(ciWorkflow).toContain("scripts/ui/axe-audit.mjs");
    });
  });
});
