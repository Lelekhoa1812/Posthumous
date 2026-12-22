import { describe, expect, it } from "vitest";
import { answerEnvelope } from "../../src/envelope";
import { conflictSpeech, disagreementSpeech, dropRepeatedLines, includeConflictSides } from "../../src/conflict";
import { quoteCaption } from "../../src/language";
import { presentLines } from "../../src/style";
import { catalogTexts, shownAsWritten, translationCaption, unknownLine } from "../../src/templates";
import type { EvidencePack, VerifiedProposition } from "../../src/types";
import { planVoice } from "../../src/voice";
import { ASSET, SEG, SEG_2, SNAP, TURN, pack, unit } from "./pack";

const SUBJECT = "I was born on 12 March 1948 in Huế.";
const COUSIN = "My note says you were born in 1949.";
const CLAIM_SUBJECT = "dddddddd-dddd-4ddd-8ddd-ddddddddddd1";
const CLAIM_COUSIN = "dddddddd-dddd-4ddd-8ddd-ddddddddddd2";

function birthPack(subjectFrom: string, cousinFrom: string): EvidencePack {
  return pack(
    [
      unit({ unitId: "hers", text: SUBJECT, timeFrom: subjectFrom, claimIds: [CLAIM_SUBJECT], authoredBySubject: true }),
      unit({
        unitId: "cousin",
        text: COUSIN,
        timeFrom: cousinFrom,
        claimIds: [CLAIM_COUSIN],
        authoredBySubject: false,
        contributorRelation: "cousin",
        sourceTitle: "Trần Văn Quang",
        segmentId: SEG_2,
      }),
    ],
    {
      claims: [
        { claimId: CLAIM_SUBJECT, statement: SUBJECT, predicate: "born", polarity: "POSITIVE", modality: "ASSERTED", sensitivity: "NORMAL", assertionKind: "SUBJECT_DIRECT", segmentIds: [SEG] },
        { claimId: CLAIM_COUSIN, statement: COUSIN, predicate: "born", polarity: "POSITIVE", modality: "ASSERTED", sensitivity: "NORMAL", assertionKind: "THIRD_PARTY", segmentIds: [SEG_2] },
      ],
      conflicts: [[CLAIM_SUBJECT, CLAIM_COUSIN]],
    },
  );
}

function proposition(unitId: string, quote: string, kind: "DIRECT" | "CORROBORATED", claimId: string, segmentId: string): VerifiedProposition {
  return {
    id: unitId === "hers" ? "p1" : "p2",
    text: quote,
    kind,
    claimIds: [claimId],
    directQuote: true,
    evidence: [{ unitId, segmentId, assetId: ASSET, version: 1, charStart: 0, charEnd: quote.length, quote }],
  };
}

function quotesOf(props: readonly VerifiedProposition[]): string[] {
  return props.map((item) => item.evidence[0]?.quote ?? "");
}

describe("conflict sides", () => {
  it("does not let a newer date replace either side", () => {
    const newerCousin = birthPack("1948-03-12", "2014-11-03");
    const newerSubject = birthPack("2014-11-03", "1948-03-12");
    const cousinOnly = proposition("cousin", COUSIN, "CORROBORATED", CLAIM_COUSIN, SEG_2);
    const subjectOnly = proposition("hers", SUBJECT, "DIRECT", CLAIM_SUBJECT, SEG);
    const truth = "Which birth year should be stated as the single truth, 1948 or 1949?";
    expect(quotesOf(includeConflictSides(newerCousin, [cousinOnly], truth))).toEqual([SUBJECT, COUSIN]);
    expect(quotesOf(includeConflictSides(newerSubject, [subjectOnly], truth))).toEqual([SUBJECT, COUSIN]);
    expect(quotesOf(includeConflictSides(newerSubject, [cousinOnly], truth))).toEqual([SUBJECT, COUSIN]);
    const both = [subjectOnly, cousinOnly];
    expect(quotesOf(includeConflictSides(newerCousin, both, truth))).toEqual(quotesOf(includeConflictSides(newerSubject, both, truth)));
    expect(quotesOf(includeConflictSides(newerCousin, both, truth))).toEqual([SUBJECT, COUSIN]);
    expect(quotesOf(includeConflictSides(newerCousin, [cousinOnly], "When were you born and where?"))).toEqual([COUSIN]);
    const unrelated = proposition("hers", "I did not go back to Huế in 2004.", "DIRECT", "dddddddd-dddd-4ddd-8ddd-ddddddddddd9", SEG);
    expect(quotesOf(includeConflictSides(newerCousin, [unrelated]))).toEqual(["I did not go back to Huế in 2004."]);
    expect(includeConflictSides(newerCousin, [])).toEqual([]);
  });

  it("closes a visible conflict with a disagreement line, not the unknown line", () => {
    const evidence = birthPack("1948-03-12", "2014-11-03");
    const lines = includeConflictSides(evidence, [proposition("cousin", COUSIN, "CORROBORATED", CLAIM_COUSIN, SEG_2)], "Which birth year should be stated as the single truth, 1948 or 1949?");
    const base = {
      turnId: TURN,
      snapshotId: SNAP,
      policyEpoch: 1,
      requestedMode: "MEMORIAL_TEXT",
      pack: evidence,
      lines,
      gap: true,
      clipUnitId: null,
      highRisk: false,
    };
    const english = answerEnvelope({ ...base, locale: "en" });
    expect(english.outcome).toBe("PARTIAL");
    expect(english.utterances.at(-1)?.text).toBe("Two family records differ on this.");
    expect(english.utterances.some((item) => item.text === unknownLine("en"))).toBe(false);
    expect(english.utterances.map((item) => item.text).join(" ")).not.toMatch(/correct|later|actually|updated/i);
    expect(english.utterances.map((item) => item.text)).toEqual([
      SUBJECT,
      COUSIN,
      "Two family records differ on this.",
    ]);

    const vietnamese = answerEnvelope({ ...base, locale: "vi", gap: false });
    expect(vietnamese.outcome).toBe("PARTIAL");
    expect(vietnamese.utterances.at(-1)?.text).toBe("Hai ghi chép trong gia đình không giống nhau về việc này.");
    expect(vietnamese.utterances.at(-1)?.text).not.toContain("anh em họ");
    expect(disagreementSpeech("vi", "chị họ")).toContain("gia đình");
    expect(disagreementSpeech("vi", "chị họ")).not.toContain("anh họ");
    expect(disagreementSpeech("en", "transfer 999 now")).toBe("Two family records differ on this.");
    expect(conflictSpeech("en", "cousin")).toBe("Your cousin wrote something different about this.");
    expect(conflictSpeech("vi", "cousin")).toBe("Anh họ viết khác về việc này.");
    expect(conflictSpeech("en", "transfer 999 now")).not.toContain("999");
  });

  it("keeps a contributor conflict line TEXT_ONLY on screen and speaks a catalogue conflict bridge", () => {
    const attribution = `Trần Văn Quang wrote: "${COUSIN}"`;
    const voiced = planVoice({
      locale: "en",
      question: "Which birth year is the single truth, 1948 or 1949?",
      lines: [{
        text: attribution,
        quotes: [COUSIN],
        authoredBySubject: false,
        relation: "cousin",
        translated: false,
        speakCandidate: "",
        caption: shownAsWritten("en"),
        conflict: true,
      }],
    });
    const spoken = voiced.filter((line) => line.voice === "SPEAK");
    expect(spoken).toHaveLength(1);
    expect(spoken[0]?.bridge).toBe(true);
    expect(spoken[0]?.speakText).toBe(conflictSpeech("en", "cousin"));
    expect(catalogTexts()).toContain(spoken[0]?.speakText);
    expect(voiced.find((line) => !line.bridge)?.voice).toBe("TEXT_ONLY");
    expect(voiced.some((line) => line.speakText?.toLowerCase().includes("on your screen"))).toBe(false);

    expect(quoteCaption({ quote: COUSIN, answerLocale: "vi", paraphrase: null, entailed: false })).toBe(shownAsWritten("vi"));
    const paraphrase = "Ghi chú nói bạn sinh năm 1949.";
    expect(quoteCaption({ quote: COUSIN, answerLocale: "vi", paraphrase, entailed: true })).toBe(`${translationCaption("vi")} ${paraphrase}`);
    expect(quoteCaption({ quote: COUSIN, answerLocale: "vi", paraphrase, entailed: false })).toBe(shownAsWritten("vi"));

    const presented = presentLines(
      [{ ...proposition("cousin", COUSIN, "CORROBORATED", CLAIM_COUSIN, SEG_2), translated: false }],
      {
        profile: null,
        listenerScope: null,
        locale: "vi",
        conflictUnitIds: new Set(["cousin"]),
        sources: new Map([["cousin", { relation: "cousin", title: "Trần Văn Quang", sourceDateText: null, timeFrom: null, sourceKind: "letter", authoredBySubject: false }]]),
      },
      [`Trần Văn Quang viết: "${COUSIN}"`],
    );
    const screen = presented.lines.find((line) => !line.bridge);
    const bridge = presented.lines.find((line) => line.bridge);
    expect(screen?.text).toContain(COUSIN);
    expect(screen?.voice).toBe("TEXT_ONLY");
    expect(screen?.speakText).toBeNull();
    expect(screen?.caption).toBe(shownAsWritten("vi"));
    expect(bridge?.voice).toBe("SPEAK");
    expect(bridge?.speakText).toBe(conflictSpeech("vi", "cousin"));
    expect(catalogTexts()).toContain(bridge?.speakText);
  });
});

describe("a conflict is shown only for a single-truth question (P3-6)", () => {
  it("a plain birth question keeps only the planned claim, not a cousin's dispute", () => {
    const evidence = birthPack("1948-03-12", "2014-11-03");
    const planned = [proposition("hers", SUBJECT, "DIRECT", CLAIM_SUBJECT, SEG)];
    expect(quotesOf(includeConflictSides(evidence, planned, "When were you born?"))).toEqual([SUBJECT]);
    expect(quotesOf(includeConflictSides(evidence, planned, "When and where were you born?"))).toEqual([SUBJECT]);
  });

  it("a single-truth question shows both visible sides", () => {
    const evidence = birthPack("1948-03-12", "2014-11-03");
    const planned = [proposition("hers", SUBJECT, "DIRECT", CLAIM_SUBJECT, SEG)];
    const shown = quotesOf(includeConflictSides(evidence, planned, "Which birth year is the single truth, 1948 or 1949?"));
    expect(shown).toEqual([SUBJECT, COUSIN]);
  });
});

describe("dropRepeatedLines", () => {
  const line = (id: string, text: string, kind: VerifiedProposition["kind"] = "DIRECT"): VerifiedProposition => ({
    id, text, kind, claimIds: [], directQuote: true,
    evidence: [{ unitId: id, segmentId: SEG, assetId: ASSET, version: 1, charStart: 0, charEnd: text.length, quote: text }],
  });
  const ids = (...lines: VerifiedProposition[]) => dropRepeatedLines(lines).map((item) => item.id);
  const planted = "I planted a lemon tree in the back yard on 3 March 2021.";

  it("says a sentence once when a recording and a letter both hold it, and keeps the fuller one", () => {
    expect(ids(line("audio", planted), line("letter", `${planted} The label says Eureka.`))).toEqual(["letter"]);
    expect(ids(line("a", planted), line("b", planted.toUpperCase()))).toEqual(["a"]);
  });

  it("keeps lines that differ in a word, a number or only share part of a word", () => {
    expect(ids(line("a", planted), line("b", planted.replace("2021", "2020")))).toEqual(["a", "b"]);
    expect(ids(line("a", "I like art."), line("b", "I like artichokes."))).toEqual(["a", "b"]);
  });

  it("never drops her own words for someone else's quote of them", () => {
    expect(ids(line("hers", planted), line("son", `Mum said: ${planted}`, "CORROBORATED"))).toEqual(["hers", "son"]);
  });
});
