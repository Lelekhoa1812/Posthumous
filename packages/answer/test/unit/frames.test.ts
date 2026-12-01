import { describe, expect, it } from "vitest";
import type { StyleProfile } from "@posthumous/memory";
import { addressAllowed, composeStyle, presentLines, templateLine } from "../../src/style";
import { kinLabel, renderQuote, termConflicts } from "../../src/frames";
import { translationCaption } from "../../src/templates";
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
  it("frames the wedding letter with the source date", () => {
    const english = renderQuote({ quote: WEDDING, locale: "en", vocative: null, source: dated });
    expect(english.text).toBe(`In my letter of 22 March 1981, I wrote: "${WEDDING}"`);
    const vietnamese = renderQuote({ quote: WEDDING, locale: "vi", vocative: "Bích", source: dated });
    expect(vietnamese.text.startsWith("Bích, trong thư ngày 22 tháng 3 năm 1981, tôi viết:")).toBe(true);
    expect(vietnamese.text).toContain(`"${WEDDING}"`);
    expect(vietnamese.text).not.toMatch(/Bích, Hôm/);
    const undated = renderQuote({ quote: WEDDING, locale: "en", vocative: null, source: { ...dated, timeFrom: null, sourceDateText: null } });
    expect(undated.text.startsWith("In one letter, I wrote:")).toBe(true);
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
    const source = { relation: "cousin", title: "Trần Văn Quang", sourceDateText: null, timeFrom: null, sourceKind: "letter" as const, authoredBySubject: false };
    const english = renderQuote({ quote, locale: "en", vocative: "Bích", source });
    expect(english.text).toBe(`Your cousin Trần Văn Quang wrote: "${quote}"`);
    const vietnamese = renderQuote({ quote, locale: "vi", vocative: null, source });
    expect(vietnamese.text).toBe(`Anh họ Trần Văn Quang viết: "${quote}"`);
    expect(vietnamese.text).not.toContain("anh em họ");
    const sister = renderQuote({ quote, locale: "vi", vocative: null, source: { ...source, relation: "chị họ" } });
    expect(sister.text.startsWith("Chị họ Trần Văn Quang viết:")).toBe(true);
    const unknown = renderQuote({ quote, locale: "vi", vocative: null, source: { ...source, relation: "neighbour" } });
    expect(unknown.text).toBe(`Trần Văn Quang viết: "${quote}"`);
    expect(kinLabel("vi", "cousin")).toBe("anh họ");
    const presented = presentLines(
      [{ ...proposition("A translation of the note.", quote, "CORROBORATED"), translated: true }],
      { profile: null, listenerScope: null, locale: "vi", sources: new Map([["u", source]]) },
      [`Anh họ Trần Văn Quang viết: "${quote}"`],
    );
    expect(presented.lines[0]?.voice).toBe("TEXT_ONLY");
    expect(presented.lines[0]?.caption).toContain(translationCaption("vi"));
    expect(presented.lines.some((item) => item.bridge && item.voice === "SPEAK")).toBe(true);
    expect(presented.lines.map((item) => item.speakText ?? "").join(" ")).not.toContain(quote);
  });
});
