/**
 * Acceptance tests from docs/quality/critique/v2/answer-style.md (Top 8 fixes).
 */
import { describe, expect, it } from "vitest";
import type { StyleProfile } from "@posthumous/memory";
import { composeStyle, presentLines, templateLine } from "../../src/style";
import { includeConflictSides, conflictSpeech } from "../../src/conflict";
import { abstainLine, bridgeLine, catalogTexts } from "../../src/templates";
import { textLanguage } from "../../src/language";
import { planVoice } from "../../src/voice";
import { renderQuote } from "../../src/frames";
import { suggestQuestions } from "../../src/suggest";
import type { EvidencePack, VerifiedProposition } from "../../src/types";
import { fakeRouter } from "./fake-router";
import { ASSET, SEG, SEG_2, pack, unit } from "./pack";

const sha = "ab".repeat(32);
const LEMON = "I planted a lemon tree in the back yard on 3 March 2021.";
const HUE = "I did not go back to Huế in 2004.";
const WEDDING = "Hôm qua, ngày 21 tháng 3 năm 1981, tôi cưới Phạm Đức Hòa tại một hội quán nhỏ ở Footscray.";
const BORN = "I was born on 12 March 1948 in Huế.";
const COUSIN = "My note says you were born in 1949.";
const CLAIM_SUBJECT = "dddddddd-dddd-4ddd-8ddd-ddddddddddd1";
const CLAIM_COUSIN = "dddddddd-dddd-4ddd-8ddd-ddddddddddd2";

function maiProfile(overrides: Partial<StyleProfile> = {}): StyleProfile {
  return {
    locale: "en-AU",
    relationshipScope: null,
    sampleWords: 420,
    sampleSegments: 6,
    signaturePhrases: [],
    fillers: [{ text: "này", count: 2, evidenceSegmentIds: [SEG] }],
    discourseMarkers: [],
    addressTerms: [
      { text: "con", count: 4, evidenceSegmentIds: [SEG] },
      { text: "em", count: 3, evidenceSegmentIds: [SEG] },
      { text: "mẹ", count: 2, evidenceSegmentIds: [SEG] },
      { text: "Chị Bích", count: 5, evidenceSegmentIds: [SEG] },
      { text: "Hà", count: 4, evidenceSegmentIds: [SEG] },
    ],
    selfReference: [{ text: "I", count: 8, evidenceSegmentIds: [SEG] }],
    sentenceLength: { meanWords: 14, p50Words: 12, p90Words: 22 },
    contractionRate: 0.05,
    questionRate: 0,
    exclamationRate: 0,
    speech: null,
    codeSwitching: { languages: ["en", "vi"], switchesPer100Words: 2 },
    fidelity: "MEDIUM",
    evidenceManifestSha256: sha,
    ...overrides,
  };
}

function prop(id: string, quote: string, kind: "DIRECT" | "CORROBORATED" = "DIRECT", unitId = "u"): VerifiedProposition {
  return {
    id,
    text: quote,
    kind,
    claimIds: [],
    directQuote: true,
    evidence: [{ unitId, segmentId: SEG, assetId: ASSET, version: 1, charStart: 0, charEnd: quote.length, quote }],
  };
}

function birthPack(): EvidencePack {
  return pack(
    [
      unit({ unitId: "hers", text: BORN, claimIds: [CLAIM_SUBJECT] }),
      unit({
        unitId: "cousin",
        text: COUSIN,
        claimIds: [CLAIM_COUSIN],
        assertionKind: "THIRD_PARTY",
        authoredBySubject: false,
        contributorRelation: "cousin",
        sourceTitle: "Trần Văn Quang",
        segmentId: SEG_2,
      }),
    ],
    {
      claims: [
        { claimId: CLAIM_SUBJECT, statement: BORN, predicate: "born", polarity: "POSITIVE", modality: "ASSERTED", sensitivity: "NORMAL", assertionKind: "SUBJECT_DIRECT", segmentIds: [SEG] },
        { claimId: CLAIM_COUSIN, statement: COUSIN, predicate: "born", polarity: "POSITIVE", modality: "ASSERTED", sensitivity: "NORMAL", assertionKind: "THIRD_PARTY", segmentIds: [SEG_2] },
      ],
      conflicts: [[CLAIM_SUBJECT, CLAIM_COUSIN]],
    },
  );
}

describe("critique v2 answer style", () => {
  it("fix 1: no false vocative or filler on sentence 1", () => {
    const quote = LEMON;
    const grand = templateLine(prop("p1", quote), { profile: maiProfile(), listenerScope: null, locale: "en", viewerRelation: "grandchild" }, { address: true, filler: false, signature: false });
    expect(grand).toBe(quote);
    const sister = templateLine(prop("p1", HUE), { profile: maiProfile(), listenerScope: null, locale: "en", viewerRelation: "sister" }, { address: true, filler: false, signature: false });
    expect(sister.startsWith("em,")).toBe(false);
    expect(sister.startsWith("Chị Bích, ")).toBe(true);
    const daughter = templateLine(prop("p1", quote), { profile: maiProfile(), listenerScope: null, locale: "en", viewerRelation: "daughter" }, { address: true, filler: false, signature: false });
    expect(daughter.startsWith("con, ")).toBe(true);
    expect(daughter).toContain(quote);
    const voiced = presentLines([prop("p1", quote)], { profile: maiProfile(), listenerScope: null, locale: "en", viewerRelation: "grandchild" }, [quote]);
    expect(voiced.lines[0]?.text).toBe(quote);
    expect(voiced.lines[0]?.speakText).toBe(quote);
  });

  it("fix 2: birth question shows both records with named attribution and calm speech", () => {
    const pack = birthPack();
    const verified = includeConflictSides(pack, [prop("p1", BORN, "DIRECT", "hers")], "Which birth record is the single truth, when and where?");
    expect(verified).toHaveLength(2);
    expect(verified[0]?.text).toBe(BORN);
    const rendered = verified.map((item, index) =>
      templateLine(item, {
        profile: maiProfile(),
        listenerScope: null,
        locale: "en",
        viewerRelation: "daughter",
        conflictUnitIds: new Set(["hers", "cousin"]),
        sources: new Map([
          ["hers", { relation: null, title: null, sourceDateText: null, timeFrom: null, sourceKind: "letter", authoredBySubject: true }],
          ["cousin", { relation: "cousin", title: "Trần Văn Quang", sourceDateText: null, timeFrom: null, sourceKind: "letter", authoredBySubject: false }],
        ]),
      }, { address: index === 0, filler: false, signature: false }),
    );
    const presented = presentLines(verified, {
      profile: maiProfile(),
      listenerScope: null,
      locale: "en",
      viewerRelation: "daughter",
      conflictUnitIds: new Set(["hers", "cousin"]),
      sources: new Map([
        ["hers", { relation: null, title: null, sourceDateText: null, timeFrom: null, sourceKind: "letter", authoredBySubject: true }],
        ["cousin", { relation: "cousin", title: "Trần Văn Quang", sourceDateText: null, timeFrom: null, sourceKind: "letter", authoredBySubject: false }],
      ]),
    }, rendered);
    const screen = presented.lines.filter((item) => !item.bridge).map((item) => item.text).join(" ");
    const speech = presented.lines.map((item) => item.speakText ?? "").join(" ");
    expect(screen).toContain("12 March 1948");
    expect(screen).toContain("Trần Văn Quang");
    expect(screen).toContain("1949");
    expect(screen).not.toMatch(/Your cousin|anh họ/i);
    // Subject's own record is spoken verbatim; contributor's record stays TEXT_ONLY with a catalogue conflict bridge (ADR 0011 §2).
    expect(speech).toContain("1948");
    expect(speech).toContain(conflictSpeech("en", "cousin"));
    expect(speech).not.toContain("1949");
    expect(speech).not.toMatch(/on your screen|màn hình/i);
    expect(presented.lines.filter((item) => item.bridge).every((item) => catalogTexts().includes(item.speakText ?? ""))).toBe(true);
  });

  it("fix 3: dated wedding quote is spoken as her words", () => {
    const rendered = renderQuote({
      quote: WEDDING,
      locale: "vi",
      vocative: null,
      source: { relation: null, title: null, sourceDateText: null, timeFrom: "1981-03-22", sourceKind: "letter", authoredBySubject: true },
    });
    expect(rendered.text).toBe(WEDDING);
    const voiced = planVoice({ locale: "vi", question: "Chị cưới ai, ngày nào?", lines: [{ text: WEDDING, quotes: [WEDDING], authoredBySubject: true, relation: null, translated: false, speakCandidate: WEDDING, caption: null }] });
    expect(voiced[0]?.speakText).toContain("tôi cưới Phạm Đức Hòa");
    expect(voiced[0]?.speakText).not.toMatch(/tôi viết|I wrote/i);
  });

  it("fix 4: screen text and speakText match; no style call for corroborated second line", async () => {
    const first = prop("p1", BORN);
    const second = { ...prop("p2", COUSIN, "CORROBORATED", "cousin"), kind: "CORROBORATED" as const };
    const router = fakeRouter([{ lines: [{ id: "p2", text: `${COUSIN} well` }] }]);
    const styled = await composeStyle(router, [first, second], { profile: maiProfile(), listenerScope: null, locale: "en", viewerRelation: "daughter" });
    expect(styled.provider).toBeNull();
    const line = templateLine(first, { profile: maiProfile(), listenerScope: null, locale: "en", viewerRelation: "daughter" }, { address: true, filler: false, signature: false });
    const presented = presentLines([first], { profile: maiProfile(), listenerScope: null, locale: "en", viewerRelation: "daughter" }, [line]);
    expect(presented.lines[0]?.text).toBe(presented.lines[0]?.speakText);
    expect(presented.lines[0]?.text).toContain(BORN);
  });

  it("fix 5: abstain and suggestions avoid first person and story-catalog wording", () => {
    expect(abstainLine("vi").toLowerCase()).not.toContain("tôi");
    expect(abstainLine("en").toLowerCase()).not.toMatch(/\bi\b/);
    const chips = suggestQuestions([unit({ unitId: "a", text: "I arrived in Melbourne on 14 February 1979." })], "en");
    expect(chips.map((item) => item.text).join(" ").toLowerCase()).not.toContain("stories say");
    expect(suggestQuestions([unit({ unitId: "b", text: "Tháng 7 năm 2006 tôi về Huế." })], "vi").map((item) => item.text).join(" ")).not.toContain("câu chuyện kể gì");
  });

  it("fix 6: Helen Hobart attribution stays TEXT_ONLY without the phone number and speaks a catalogue bridge", () => {
    const hobart = "Please do not tell the children that I am moving to Hobart in June.";
    const note = `${hobart} My phone is 0491 570 006.`;
    const attribution = `Helen Carter wrote: "${hobart}"`;
    const voiced = planVoice({
      locale: "en",
      question: "What did Helen say about Hobart?",
      lines: [{
        text: attribution,
        quotes: [hobart],
        authoredBySubject: false,
        relation: "friend",
        translated: false,
        speakCandidate: "",
        caption: null,
      }],
    });
    const content = voiced.find((line) => !line.bridge);
    const bridge = voiced.find((line) => line.bridge);
    expect(content?.voice).toBe("TEXT_ONLY");
    expect(content?.speakText).toBeNull();
    expect(content?.text).toContain("Helen");
    expect(content?.text).toContain("Hobart");
    expect(content?.text).not.toContain("0491");
    expect(bridge?.voice).toBe("SPEAK");
    expect(bridge?.speakText).toBe(bridgeLine("en", "friend"));
    expect(catalogTexts()).toContain(bridge?.speakText);
    expect(bridge?.speakText).not.toMatch(/on your screen/i);
    expect(note).toContain("0491");
  });

  it("fix 7: attested vocative for this listener only", () => {
    const sisterLine = templateLine(prop("p1", HUE), { profile: maiProfile(), listenerScope: null, locale: "en", viewerRelation: "sister" }, { address: true, filler: false, signature: false });
    expect(sisterLine.startsWith("Chị Bích, ")).toBe(true);
    expect(sisterLine.slice("Chị Bích, ".length)).toBe(HUE);
    const daughterLine = templateLine(prop("p1", HUE), { profile: maiProfile(), listenerScope: null, locale: "en", viewerRelation: "daughter" }, { address: true, filler: false, signature: false });
    expect(daughterLine).not.toContain("Chị Bích");
    const grandLine = templateLine(prop("p1", HUE), { profile: maiProfile(), listenerScope: null, locale: "en", viewerRelation: "grandchild" }, { address: true, filler: false, signature: false });
    expect(grandLine).toBe(HUE);
  });

  it("fix 8: a Vietnamese name alone does not make an English sentence Vietnamese", () => {
    expect(textLanguage("My dear sister Bích,")).toBe("en");
  });
});