import { describe, expect, it } from "vitest";
import { driftReasons } from "../../src/style";
import { exceedsSpokenCap, planVoice } from "../../src/voice";
import type { VerifiedProposition } from "../../src/types";
import { SEG } from "./pack";

const QUOTE = "I arrived in Melbourne on 14 February 1979.";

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

describe("style safety", () => {
  it("rejects a styled line that adds an entity, a date, or a number (ST-1)", () => {
    const prop = proposition(QUOTE);
    const clean = driftReasons(`${QUOTE} On 14 February 1979 I arrived in Melbourne.`, prop, null);
    expect(clean.filter((reason) => /^(number|date|name):/.test(reason))).toEqual([]);
    const dirty = driftReasons(`${QUOTE} I then arrived in Sydney in 1980.`, prop, null);
    expect(dirty.some((reason) => reason.startsWith("name:"))).toBe(true);
    expect(dirty.some((reason) => reason.startsWith("number:") || reason.startsWith("date:"))).toBe(true);
  });

  it("does not speak a sentence of more than 35 words (ST-7)", () => {
    const sentence = Array.from({ length: 36 }, () => "word").join(" ");
    expect(exceedsSpokenCap(sentence)).toBe(true);
    const output = planVoice({
      locale: "en",
      question: "What happened that year?",
      lines: [{
        text: sentence,
        quotes: [sentence],
        authoredBySubject: true,
        relation: null,
        translated: false,
        speakCandidate: sentence,
        caption: null,
      }],
    });
    expect(output[0]?.voice).toBe("TEXT_ONLY");
    expect(output[0]?.speakText).toBeNull();
  });
});
