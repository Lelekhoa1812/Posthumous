import { describe, expect, it } from "vitest";
import type { StyleProfile } from "@posthumous/memory";
import { termAllowedForListener } from "../../src/frames";
import { driftReasons, templateLine } from "../../src/style";
import { catalogTexts } from "../../src/templates";
import type { VerifiedProposition } from "../../src/types";
import { SEG } from "./pack";

const sha = "ab".repeat(32);

function profile(addressTerms: string[]): StyleProfile {
  return {
    locale: "en-AU",
    relationshipScope: null,
    sampleWords: 80,
    sampleSegments: 4,
    signaturePhrases: [],
    fillers: [],
    discourseMarkers: [],
    addressTerms: addressTerms.map((text) => ({ text, count: 4, evidenceSegmentIds: [SEG] })),
    selfReference: [{ text: "tôi", count: 8, evidenceSegmentIds: [SEG] }],
    sentenceLength: { meanWords: 10, p50Words: 9, p90Words: 16 },
    contractionRate: 0.2,
    questionRate: 0.05,
    exclamationRate: 0,
    speech: null,
    codeSwitching: null,
    fidelity: "MEDIUM",
    evidenceManifestSha256: sha,
  };
}

function proposition(quote: string): VerifiedProposition {
  return {
    id: "p1",
    text: quote,
    kind: "DIRECT",
    claimIds: [],
    directQuote: true,
    evidence: [{ unitId: "u", segmentId: SEG, assetId: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa", version: 1, charStart: 0, charEnd: quote.length, quote }],
  };
}

describe("address terms follow the listener's relation (P3-1, P3-2)", () => {
  it.each([
    ["con", "child", true],
    ["con", "sister", false],
    ["con", "grandchild", false],
    ["Chị Bích", "sister", true],
    ["Chị Bích", "child", false],
    ["cháu", "grandchild", true],
    ["cháu", "child", false],
    ["Bích", "sister", true],
    ["Bích", "grandchild", false],
    ["Bích", null, false],
    ["Bích", "a stranger", false],
    ["anh họ", "cousin", true],
    ["Mẹ", "mother", true],
    ["Mẹ", "child", false],
    ["ông", "child", false],
    ["love", "spouse", true],
    ["love", "child", true],
    ["dear", "friend", true],
  ])("term %s for relation %s is allowed: %s", (term, relation, allowed) => {
    expect(termAllowedForListener(term, relation)).toBe(allowed);
  });

  it("a sister hears her own name with chị, and never the child's con", () => {
    const prop = proposition("Tôi về Huế năm đó.");
    const styled = { profile: profile(["con", "Chị Bích"]), listenerScope: null, locale: "vi" as const, viewerRelation: "sister" };
    const line = templateLine(prop, styled, { address: true, filler: false, signature: false });
    expect(line.startsWith("Chị Bích, ")).toBe(true);
    expect(line.startsWith("con, ")).toBe(false);
  });

  it("a child hears con, and the sister's term is not used", () => {
    const prop = proposition("Tôi về Huế năm đó.");
    const styled = { profile: profile(["con", "Chị Bích"]), listenerScope: null, locale: "vi" as const, viewerRelation: "child" };
    expect(templateLine(prop, styled, { address: true, filler: false, signature: false }).startsWith("con, ")).toBe(true);
  });

  it("drift flags an address term the listener cannot take (con said to a sister)", () => {
    const prop = proposition("Tôi về Huế năm đó.");
    const reasons = driftReasons("Con ơi, tôi về Huế năm đó.", prop, profile(["con"]), { viewerRelation: "sister", listenerScope: null });
    expect(reasons.some((reason) => reason.startsWith("address:"))).toBe(true);
  });

  it("drift does not flag the same address when the listener is a child", () => {
    const prop = proposition("Tôi về Huế năm đó.");
    const reasons = driftReasons("Con ơi, tôi về Huế năm đó.", prop, profile(["con"]), { viewerRelation: "child", listenerScope: null });
    expect(reasons.some((reason) => reason.startsWith("address:"))).toBe(false);
  });
});

describe("system copy is third person (P3-7)", () => {
  it("contains no first-person English pronoun in any fixed system line", () => {
    for (const line of catalogTexts()) {
      expect(line, line).not.toMatch(/\b(I|I'm|I've|I'll|I'd|me|my|mine|we|our|us)\b/);
    }
  });

  it("contains no first-person Vietnamese self-reference in any fixed system line", () => {
    for (const line of catalogTexts()) {
      expect(line, line).not.toMatch(/\b(tôi|mình|tao|tui)\b/i);
    }
  });
});
