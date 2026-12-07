import { describe, expect, it } from "vitest";
import type { StyleProfile } from "@posthumous/memory";
import { addressAllowed, composeStyle, presentLines, templateLine } from "../../src/style";
import { kinLabel, renderQuote, termConflicts } from "../../src/frames";
import { bridgeLine, catalogTexts, translationCaption } from "../../src/templates";
import type { VerifiedProposition } from "../../src/types";
import { SEG } from "./pack";

const WEDDING = "Hôm qua, ngày 21 tháng 3 năm 1981, tôi cưới Phạm Đức Hòa tại một hội quán nhỏ ở Footscray.";
const sha = "ab".repeat(32);

function profile(address: string[]): StyleProfile {
  return {
    locale: "en-AU",
    relationshipScope: null,
    sampleWords: 80,
    sampleSegments: 4,
    signaturePhrases: [],
    fillers: [],
    discourseMarkers: [],
    addressTerms: address.map((text) => ({ text, count: 4, evidenceSegmentIds: [SEG] })),
    selfReference: [],
    sentenceLength: { meanWords: 10, p50Words: 9, p90Words: 16 },
    contractionRate: 0,
    questionRate: 0,
    exclamationRate: 0,
    speech: null,
    codeSwitching: null,
    fidelity: "MEDIUM",
    evidenceManifestSha256: sha,
  };
}

function proposition(text: string, quote = text, kind: "DIRECT" | "CORROBORATED" = "DIRECT"): VerifiedProposition {
  return {
    id: "p1",
    text,
    kind,
    claimIds: [],
    directQuote: true,
    evidence: [{ unitId: "u", segmentId: SEG, assetId: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa", version: 1, charStart: 0, charEnd: quote.length, quote }],
  };
}

const dated = {
  relation: null,
  title: null,
  sourceDateText: null,
  timeFrom: "1981-03-22",
  sourceKind: "letter" as const,
  authoredBySubject: true,
};

describe("deixis, vocative, and attribution", () => {
  it("keeps a dated quote as her words, not a clerk frame", () => {
    const english = renderQuote({ quote: WEDDING, locale: "en", vocative: null, source: dated });
    expect(english.text).toBe(WEDDING);
    expect(english.speakCandidate).toBe(WEDDING);
    const vietnamese = renderQuote({ quote: WEDDING, locale: "vi", vocative: "Chị Bích", source: dated });
    expect(vietnamese.text).toBe(`Chị Bích, ${WEDDING}`);
    expect(vietnamese.text).not.toMatch(/tôi viết|I wrote/i);
    const bare = renderQuote({ quote: "Yesterday I arrived.", locale: "en", vocative: null, source: { ...dated, timeFrom: null, sourceDateText: null } });
    expect(bare.text.startsWith("From one letter:")).toBe(true);
    // Non-deictic idioms ("now and then", "here is", "here's") must NOT trigger clerk deixis framing.
    const idiom1 = renderQuote({ quote: "Every now and then we walked by the lake.", locale: "en", vocative: null, source: { ...dated, timeFrom: null, sourceDateText: null } });
    expect(idiom1.text).toBe("Every now and then we walked by the lake.");
    const idiom2 = renderQuote({ quote: "Here is the picture from the boat.", locale: "en", vocative: null, source: { ...dated, timeFrom: null, sourceDateText: null } });
    expect(idiom2.text).toBe("Here is the picture from the boat.");
  });

  it("applies a 2-turn vocative cooldown and rotation when history is non-empty", () => {
    const p = profile(["Bích", "con"]);
    // Single-turn (no history): always returns first valid vocative.
    expect(addressAllowed(p, null, "daughter")).toBe("Bích");
    expect(addressAllowed(p, null, "daughter", [])).toBe("Bích");
    // Turn 1 after vocative used in Turn 0 -> cooldown suppresses vocative.
    expect(addressAllowed(p, null, "daughter", [{ question: "Q1", answer: ["Bích, I remember that."] }])).toBeNull();
    // Turn 2 (vocative was 2 turns ago in Turn 0) -> still within 2-turn cooldown.
    expect(
      addressAllowed(p, null, "daughter", [
        { question: "Q1", answer: ["Bích, I remember that."] },
        { question: "Q2", answer: ["We lived in Huế."] },
      ]),
    ).toBeNull();
    // Turn 3 (last 2 turns had no vocative) -> eligible again, rotates across valid terms.
    expect(
      addressAllowed(p, null, "daughter", [
        { question: "Q1", answer: ["Bích, I remember that."] },
        { question: "Q2", answer: ["We lived in Huế."] },
        { question: "Q3", answer: ["The garden had lemon trees."] },
      ]),
    ).toBe("con");
  });

  it("uses one approved vocative and the normal case of the next word", () => {
    expect(termConflicts("Chị Bích", "daughter")).toBe(true);
    expect(termConflicts("Bích", "daughter")).toBe(false);
    expect(addressAllowed(profile(["Chị Bích"]), null, "daughter")).toBeNull();
    expect(addressAllowed(profile(["Chị Bích", "Bích"]), null, "daughter")).toBe("Bích");
    expect(addressAllowed(profile(["Chị Bích"]), null, "sister")).toBe("Chị Bích");
    const quote = "The train left at noon.";
    const line = templateLine(proposition(quote), { profile: profile(["Bích"]), listenerScope: null, locale: "en", viewerRelation: "daughter" }, { address: true, filler: false, signature: false });
    expect(line).toBe("Bích, The train left at noon.");
    const first = proposition("I arrived in Melbourne on 14 February 1979.");
    const second = proposition("I did not go back to Huế in 2004.");
    second.id = "p2";
    return composeStyle(null, [first, second], { profile: profile(["Bích"]), listenerScope: null, locale: "en", viewerRelation: "daughter" }).then((styled) => {
      expect(styled.lines[0]?.text.startsWith("Bích, I arrived")).toBe(true);
      expect(styled.lines[1]?.text.startsWith("Bích")).toBe(false);
    });
  });

  it("writes the attribution in the answer language and keeps the original quote", () => {
    const quote = "My note says you were born in 1949.";
    const source = { relation: "cousin", title: "Thư năm sinh", sourceDateText: null, timeFrom: null, sourceKind: "letter" as const, authoredBySubject: false };
    const english = renderQuote({ quote, locale: "en", vocative: "Bích", source });
    expect(english.text).toBe(`In "Thư năm sinh", a cousin wrote: "${quote}"`);
    const vietnamese = renderQuote({ quote, locale: "vi", vocative: null, source });
    expect(vietnamese.text).toBe(`Trong "Thư năm sinh", người cousin viết: "${quote}"`);
    expect(vietnamese.text).not.toContain("anh em họ");
    const sister = renderQuote({ quote, locale: "vi", vocative: null, source: { ...source, relation: "chị họ" } });
    expect(sister.text).toBe(`Trong "Thư năm sinh", người chị họ viết: "${quote}"`);
    const titled = renderQuote({ quote, locale: "en", vocative: null, source: { ...source, relation: null } });
    expect(titled.text).toBe(`From "Thư năm sinh": "${quote}"`);
    expect(titled.text).not.toMatch(/Thư năm sinh wrote/);
    const aunt = renderQuote({ quote, locale: "en", vocative: null, source: { ...source, relation: "aunt", title: null } });
    expect(aunt.text).toBe(`An aunt wrote: "${quote}"`);
    const unknown = renderQuote({ quote, locale: "vi", vocative: null, source: { ...source, relation: null, title: null } });
    expect(unknown.text).toBe(`Một ghi chú trong gia đình ghi: "${quote}"`);
    expect(kinLabel("vi", "cousin")).toBe("anh họ");
    const presented = presentLines(
      [{ ...proposition("A translation of the note.", quote, "CORROBORATED"), translated: true }],
      { profile: null, listenerScope: null, locale: "vi", sources: new Map([["u", source]]) },
      [`Trong "Thư năm sinh", người cousin viết: "${quote}"`],
    );
    expect(presented.lines[0]?.voice).toBe("TEXT_ONLY");
    expect(presented.lines[0]?.speakText).toBeNull();
    expect(presented.lines[0]?.caption).toContain(translationCaption("vi"));
    const bridge = presented.lines.find((item) => item.bridge);
    expect(bridge?.voice).toBe("SPEAK");
    expect(bridge?.speakText).toBe(bridgeLine("vi", "cousin"));
    expect(catalogTexts()).toContain(bridge?.speakText);
  });
});

describe("spoken attribution never reads out a document title", () => {
  const teller = { relation: "cousin", title: "Grandma's lemon tree", sourceDateText: null, timeFrom: null, sourceKind: "letter" as const, authoredBySubject: false };
  it("keeps the title on screen and names only the teller in speech", () => {
    const en = renderQuote({ quote: "She planted it in 1971.", locale: "en", vocative: null, source: teller });
    expect(en.text).toContain("Grandma's lemon tree");
    expect(en.speakCandidate).not.toContain("Grandma's lemon tree");
    expect(en.speakCandidate).toContain("A cousin wrote");
    const vi = renderQuote({ quote: "Bà trồng năm 1971.", locale: "vi", vocative: null, source: teller });
    expect(vi.speakCandidate).not.toContain("lemon tree");
    expect(vi.speakCandidate).toContain("Người cousin viết");
  });
});
