import { describe, expect, it } from "vitest";
import type { StyleProfile } from "@posthumous/memory";
import { presentLines, signatureAllowed, templateLine } from "../../src/style";
import type { VerifiedProposition } from "../../src/types";
import { SEG } from "./pack";

const sha = "ab".repeat(32);
const SEG_B = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbc";
const SEG_C = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbd";

function profile(overrides: Partial<StyleProfile> = {}): StyleProfile {
  return {
    locale: "en-AU",
    relationshipScope: null,
    sampleWords: 100,
    sampleSegments: 4,
    signaturePhrases: [{ text: "you know", count: 5, evidenceSegmentIds: [SEG, SEG_B, SEG_C] }],
    fillers: [],
    discourseMarkers: [],
    addressTerms: [],
    selfReference: [],
    sentenceLength: { meanWords: 10, p50Words: 9, p90Words: 16 },
    contractionRate: 0,
    questionRate: 0,
    exclamationRate: 0,
    speech: null,
    codeSwitching: null,
    fidelity: "MEDIUM",
    evidenceManifestSha256: sha,
    ...overrides,
  };
}

function proposition(text: string): VerifiedProposition {
  return {
    id: "p1",
    text,
    kind: "DIRECT",
    claimIds: [],
    directQuote: true,
    evidence: [{ unitId: "u", segmentId: SEG, assetId: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa", version: 1, charStart: 0, charEnd: text.length, quote: text }],
  };
}

describe("signature phrases", () => {
  it("uses a phrase only above the floor, under the rate, and once in three answers", () => {
    const ready = profile();
    expect(signatureAllowed(ready, { answerWords: 200, history: [false, false] })).toBe("you know");
    expect(signatureAllowed(ready, { answerWords: 8, history: [false, false] })).toBeNull();
    expect(signatureAllowed(ready, { answerWords: 200, history: [false, true] })).toBeNull();
    expect(signatureAllowed(ready, { answerWords: 200, history: [true] })).toBeNull();
    expect(signatureAllowed(ready, { answerWords: 200, hiddenPhrases: ["You Know"] })).toBeNull();
    expect(signatureAllowed(profile({ signaturePhrases: [{ text: "you know", count: 4, evidenceSegmentIds: [SEG, SEG_B, SEG_C] }] }), { answerWords: 200 })).toBeNull();
    expect(signatureAllowed(profile({ signaturePhrases: [{ text: "you know", count: 5, evidenceSegmentIds: [SEG] }] }), { answerWords: 200 })).toBeNull();
    expect(signatureAllowed(profile({ signaturePhrases: [{ text: "you know Mai", count: 5, evidenceSegmentIds: [SEG, SEG_B, SEG_C] }] }), { answerWords: 400 })).toBeNull();
  });

  it("places the phrase after a spoken quote, not inside it and not on a contributor line", () => {
    const quote = "Hôm qua, ngày 21 tháng 3 năm 1981, tôi cưới.";
    const ctx = {
      profile: profile({ sampleWords: 20 }),
      listenerScope: null,
      locale: "en" as const,
      sources: new Map([["u", { relation: null, title: null, sourceDateText: null, timeFrom: "1981-03-22", sourceKind: "letter" as const, authoredBySubject: true }]]),
    };
    const line = templateLine(proposition(quote), ctx, { address: false, filler: false, signature: true });
    expect(line.indexOf("you know.")).toBeGreaterThan(line.lastIndexOf('"'));
    const presented = presentLines([proposition(quote)], { ...ctx, signatureHistory: [false, false] }, [line]);
    expect(presented.usedSignature).toBe(true);
    const spoken = presented.lines.find((item) => item.voice === "SPEAK")?.speakText ?? "";
    expect(spoken.indexOf("you know.")).toBeGreaterThan(spoken.lastIndexOf('"'));
    const contributor = presentLines(
      [{ ...proposition("My note says you were born in 1949."), kind: "CORROBORATED" }],
      {
        ...ctx,
        sources: new Map([["u", { relation: "cousin", title: "Trần Văn Quang", sourceDateText: null, timeFrom: null, sourceKind: "letter" as const, authoredBySubject: false }]]),
      },
      [`Your cousin Trần Văn Quang wrote: "My note says you were born in 1949."`],
    );
    expect(contributor.usedSignature).toBe(false);
    expect(contributor.lines.filter((item) => !item.bridge).every((item) => item.voice === "TEXT_ONLY")).toBe(true);
    expect(contributor.lines.some((item) => item.voice === "SPEAK" && item.bridge === true)).toBe(true);
  });
});
