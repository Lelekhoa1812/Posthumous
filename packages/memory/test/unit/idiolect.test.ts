import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { StyleProfileSchema } from "../../src/types";
import {
  buildStyleProfile,
  renderStyleGuide,
  FIDELITY_MIN_WORDS_NONE,
  FIDELITY_MIN_SEGMENTS,
} from "../../src/idiolect";
import type { StyleSegment } from "../../src/idiolect";

const FIXTURE_ROOT = join(dirname(fileURLToPath(import.meta.url)), "../../../evaluation/fixtures/fictional-subject");

function seg(id: string, text: string, language: StyleSegment["language"], extra?: Partial<StyleSegment>): StyleSegment {
  return { id, text, language, ...extra };
}

function fixtureSegmentId(path: string): string {
  const h = createHash("sha256").update(path).digest("hex");
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-4${h.slice(13, 16)}-8${h.slice(17, 20)}-${h.slice(20, 32)}`;
}

describe("buildStyleProfile", () => {
  it("is deterministic and schema-valid for mixed samples", () => {
    const segments: StyleSegment[] = [
      seg("aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaa0001", "Well, you know, I mean we should go anyway, mate.", "en"),
      seg("aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaa0002", "So, mind you, it's not like, um, a big thing you know.", "en"),
      seg("aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaa0003", "Anyway, love, I'll write again soon.", "en"),
    ];
    const a = buildStyleProfile(segments, { locale: "en-AU", relationshipScope: null });
    const b = buildStyleProfile(segments, { locale: "en-AU", relationshipScope: null });
    expect(a).toEqual(b);
    expect(() => StyleProfileSchema.parse(a)).not.toThrow();
    expect(a.fillers.some((f) => f.text === "you know" || f.text === "well")).toBe(true);
  });

  it("detects Vietnamese vocative address and maternal self-reference", () => {
    const text = "Con ơi, mẹ nhớ con lắm.";
    const segments = [seg("bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbb0001", text, "vi")];
    const profile = buildStyleProfile(segments, { locale: "vi-VN", relationshipScope: null });
    expect(profile.addressTerms.map((t) => t.text)).toContain("con");
    expect(profile.selfReference.map((t) => t.text)).toContain("mẹ");
  });

  it("filters proper names, numbers, and dates from signature phrases", () => {
    const segments: StyleSegment[] = [
      seg("cccccccc-cccc-4ccc-8ccc-cccccccc0001", "I left Melbourne in January 2004 after Huế.", "en"),
      seg("cccccccc-cccc-4ccc-8ccc-cccccccc0002", "Melbourne in January felt strange again.", "en"),
      seg("cccccccc-cccc-4ccc-8ccc-cccccccc0003", "January in Melbourne is not Huế weather.", "en"),
    ];
    const profile = buildStyleProfile(segments, { locale: "en-AU", relationshipScope: null });
    for (const p of profile.signaturePhrases) {
      expect(p.text).not.toMatch(/\d/);
      expect(p.text.toLocaleLowerCase("en")).not.toContain("january");
      expect(p.text).not.toMatch(/\bmelbourne\b/i);
    }
  });

  it("requires minimum evidence for signature phrases", () => {
    const segments = [seg("dddddddd-dddd-4ddd-8ddd-dddddddd0001", "green eggs once only", "en")];
    const profile = buildStyleProfile(segments, { locale: "en-AU", relationshipScope: null, minCount: 3 });
    expect(profile.signaturePhrases).toHaveLength(0);
  });

  it("computes WPM and pause ratio from word timings", () => {
    const words = [
      { text: "hello", startMs: 0, endMs: 200 },
      { text: "there", startMs: 600, endMs: 900 },
    ];
    const profile = buildStyleProfile(
      [seg("eeeeeeee-eeee-4eee-8eee-eeeeeeee0001", "hello there", "en", { words })],
      { locale: "en-AU", relationshipScope: null },
    );
    expect(profile.speech?.wordsPerMinute).toBeGreaterThan(0);
    expect(profile.speech?.pauseRatio).toBeGreaterThan(0);
    expect(profile.speech?.sampleSeconds).toBe(1.3);
  });

  it("downgrades fidelity below segment floor", () => {
    const words = Array.from({ length: 400 }, (_, i) => `w${i}`).join(" ");
    const profile = buildStyleProfile(
      [seg("ffffffff-ffff-4fff-8fff-ffffffff0001", words, "en")],
      { locale: "en-AU", relationshipScope: null },
    );
    expect(profile.sampleWords).toBeGreaterThanOrEqual(FIDELITY_MIN_WORDS_NONE);
    expect(profile.fidelity).toBe("NONE");
    expect(profile.sampleSegments).toBeLessThan(FIDELITY_MIN_SEGMENTS);
  });

  it("builds a style guide without leaking evidence text beyond features", () => {
    const profile = buildStyleProfile(
      [
        seg("11111111-1111-4111-8111-111111111101", "mate, you know I mean well anyway", "en"),
        seg("11111111-1111-4111-8111-111111111102", "mate, you know I mean well anyway", "en"),
      ],
      { locale: "en-AU", relationshipScope: null },
    );
    const guide = renderStyleGuide(profile, { relationshipScope: null, maxPhrases: 2 });
    expect(guide.signaturePhrases.length).toBeLessThanOrEqual(2);
    expect(JSON.stringify(guide)).not.toContain("evidenceSegmentIds");
  });

  it("offers a signature phrase only with 5 uses across 3 segments, and never a hidden one", () => {
    const line = "well you know it was a long road back then, mind you";
    const ids = [1, 2, 3, 4, 5].map((n) => `11111111-1111-4111-8111-11111111120${n}`);
    const profile = buildStyleProfile(ids.map((id) => seg(id, line, "en")), { locale: "en-AU", relationshipScope: null });
    const eligible = profile.signaturePhrases.filter((f) => f.count >= 5 && new Set(f.evidenceSegmentIds).size >= 3);
    expect(eligible.length).toBeGreaterThan(0);
    const guide = renderStyleGuide(profile, { relationshipScope: null, maxPhrases: 30 });
    expect(guide.signaturePhrases.map((p) => p.text).sort()).toEqual(eligible.map((f) => f.text).slice(0, 30).sort());
    for (const p of guide.signaturePhrases) expect(p.ratePer100Words).toBeGreaterThan(0);

    const thin = buildStyleProfile(ids.slice(0, 2).map((id) => seg(id, `${line}. ${line}. ${line}`, "en")), { locale: "en-AU", relationshipScope: null });
    expect(renderStyleGuide(thin, { relationshipScope: null }).signaturePhrases).toHaveLength(0);

    const first = guide.signaturePhrases[0]?.text;
    if (first) {
      const vetoed = renderStyleGuide(profile, { relationshipScope: null, maxPhrases: 30, hiddenPhrases: [first.toUpperCase()] });
      expect(vetoed.signaturePhrases.map((p) => p.text)).not.toContain(first);
    }
  });
});

describe("fictional Mai Linh corpus", () => {
  it("profiles subject-direct letters only", () => {
    const manifest = JSON.parse(readFileSync(join(FIXTURE_ROOT, "manifest.json"), "utf8")) as {
      files: { path: string; attribution: string; languages: string[] }[];
    };
    const subjectDirect = manifest.files.filter((f) => f.attribution === "SUBJECT_DIRECT" && f.path.endsWith(".md"));
    const segments: StyleSegment[] = subjectDirect.map((f, idx) => {
      const text = readFileSync(join(FIXTURE_ROOT, f.path), "utf8");
      const lang = f.languages.includes("vi") && !f.languages.includes("en") ? "vi" : f.languages.length > 1 ? "mixed" : "en";
      const id = fixtureSegmentId(f.path);
      return { id, text, language: lang as StyleSegment["language"], version: 1 };
    });
    expect(segments.length).toBeGreaterThan(5);
    const profile = buildStyleProfile(segments, { locale: "vi-VN", relationshipScope: null });
    expect(() => StyleProfileSchema.parse(profile)).not.toThrow();
    // Printed for orchestrator report (no secrets).
    console.info(
      JSON.stringify(
        {
          fidelity: profile.fidelity,
          sampleWords: profile.sampleWords,
          addressTerms: profile.addressTerms,
          selfReference: profile.selfReference,
          signaturePhrases: profile.signaturePhrases.slice(0, 8),
          codeSwitching: profile.codeSwitching,
        },
        null,
        2,
      ),
    );
    expect(profile.fidelity).toBe("LOW");
    expect(profile.addressTerms.some((t) => t.text === "chị" || t.text === "em")).toBe(true);
    expect(profile.codeSwitching?.languages).toContain("mixed");
  });
});