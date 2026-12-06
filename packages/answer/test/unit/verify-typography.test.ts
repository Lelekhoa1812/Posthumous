import { describe, expect, it } from "vitest";
import { checkProposition, locateQuote } from "../../src/verify";
import { CLAIM, pack, prop, unit } from "./pack";
import { plannerUserText } from "../../src/prompts";

/*
 * Shapes taken from hard-wrapped oral-history transcript windows (about 85 characters a line, double spaces after
 * full stops, curly apostrophes, em-dashes, speaker labels). A copy of one of these sentences can differ from the
 * source only in typography. Words, their order and their presence must still match exactly.
 */
const FAMILY_UNIT =
  "BORMAN: I—my family was very, very pro-British and very, very pro-let’s go help the\nBritish.  And of course, Lindbergh was an America First’er.";
const FAMILY_SENTENCE = "I—my family was very, very pro-British and very, very pro-let’s go help the British.";

const NOT_PRO_UNIT =
  "looked back much to see what went on at NASA.\nAnd I—last thing I ever wanted to be was a professional astronaut.  As you know, there are\nsome around.";
const NOT_PRO_SENTENCE = "last thing I ever wanted to be was a professional astronaut.";

const SCHIRRA_UNIT =
  "he contributed enormously to the\nprogram.  More than any of the other first seven, Wally Schirra and Deke Slayton did the job.\nBut he just is a different person [laughs] than I am";
const SCHIRRA_SENTENCE = "More than any of the other first seven, Wally Schirra and Deke Slayton did the job.";

describe("quote location tolerates typography the transcript uses", () => {
  it("matches a straight-apostrophe, hyphen-dash copy of a hard-wrapped curly-apostrophe sentence and returns the source span", () => {
    const copy = "I-my family was very, very pro-British and very, very pro-let's go help the British.";
    const found = locateQuote(FAMILY_UNIT, copy);
    expect(found).not.toBeNull();
    expect(FAMILY_UNIT.slice(found!.start, found!.start + found!.text.length)).toBe(found!.text);
    expect(found!.text).toBe(FAMILY_UNIT.slice(FAMILY_UNIT.indexOf("I—my"), FAMILY_UNIT.indexOf("British.") + "British.".length));
    expect(found!.text).toContain("pro-let’s");
    expect(found!.text).toContain("help the\nBritish.");
  });

  it.each([
    ["an em-dash with spaces around it", "And I — last thing I ever wanted to be was a professional astronaut."],
    ["an unspaced hyphen", "And I-last thing I ever wanted to be was a professional astronaut."],
    ["a double hyphen", "And I--last thing I ever wanted to be was a professional astronaut."],
    ["the sentence with the source's own dash", "And I—last thing I ever wanted to be was a professional astronaut."],
  ])("matches a copy written with %s", (_label, copy) => {
    const found = locateQuote(NOT_PRO_UNIT, copy);
    expect(found).not.toBeNull();
    expect(found!.text.startsWith("And I")).toBe(true);
    expect(found!.text.endsWith("astronaut.")).toBe(true);
    expect(NOT_PRO_UNIT.slice(found!.start, found!.start + found!.text.length)).toBe(found!.text);
  });

  it("matches a sentence that starts after the source's own line break and double space", () => {
    const found = locateQuote(NOT_PRO_UNIT, NOT_PRO_SENTENCE);
    expect(found).not.toBeNull();
    expect(found!.text).toBe(NOT_PRO_SENTENCE);
  });

  it("matches curly quotes written straight in both directions and the ellipsis character", () => {
    const text = "She said “it’s fine…” and left.";
    expect(locateQuote(text, `She said "it's fine..." and left.`)?.text).toBe(text);
    expect(locateQuote(`She said "it's fine..." and left.`, "She said “it’s fine…” and left.")).not.toBeNull();
  });

  it("does not match a different punctuation mark or a changed word", () => {
    expect(locateQuote(FAMILY_UNIT, "I, my family was very, very pro-British")).toBeNull();
    expect(locateQuote(FAMILY_UNIT, "I—my family was very, very pro-American and very, very pro-let's go help the British.")).toBeNull();
    expect(locateQuote(FAMILY_UNIT, "I-my family was very, very pro-British and very, very pro-let's go help British.")).toBeNull();
  });

  it("does not turn a paraphrase into a match", () => {
    expect(locateQuote(FAMILY_UNIT, "My family was strongly in favour of helping the British.")).toBeNull();
  });
});

describe("checkProposition accepts a typographic copy as an exact quote of the source", () => {
  it("family-british shape: straight apostrophe and hyphen copy is accepted, cited verbatim, and needs no entailment", () => {
    const copy = "I-my family was very, very pro-British and very, very pro-let's go help the British.";
    const check = checkProposition(
      prop({ text: copy, directQuote: true, support: [{ unitId: "family", quote: copy }] }),
      pack([unit({ unitId: "family", text: FAMILY_UNIT, assertionKind: "SUBJECT_DIRECT", authoredBySubject: true })]),
    );
    expect(check.failures).toEqual([]);
    expect(check.accepted).toBe(true);
    expect(check.needsEntailment).toBe(false);
    expect(check.proposition?.text).toBe(FAMILY_SENTENCE);
    expect(check.evidence?.[0]?.quote).toBe(FAMILY_SENTENCE);
  });

  it("not-professional shape: em-dash written as a hyphen is accepted as the subject's own sentence", () => {
    const copy = "And I-last thing I ever wanted to be was a professional astronaut.";
    const check = checkProposition(
      prop({ text: copy, directQuote: true, support: [{ unitId: "nopro", quote: copy }] }),
      pack([unit({ unitId: "nopro", text: NOT_PRO_UNIT, assertionKind: "SUBJECT_DIRECT", authoredBySubject: true })]),
    );
    expect(check.failures).toEqual([]);
    expect(check.accepted).toBe(true);
    expect(check.needsEntailment).toBe(false);
    expect(check.proposition?.text).toBe("And I—last thing I ever wanted to be was a professional astronaut.");
  });

  it("a changed word is still rejected even when the typography matches", () => {
    const copy = "I-my family was very, very pro-American and very, very pro-let's go help the British.";
    const check = checkProposition(
      prop({ text: copy, support: [{ unitId: "family", quote: copy }] }),
      pack([unit({ unitId: "family", text: FAMILY_UNIT })]),
    );
    expect(check.failures).toEqual(["QUOTE_NOT_IN_TEXT"]);
  });

  it("accepts a capitalised sentence resumed after a spoken false-start dash and binds to the verbatim lowercase source span", () => {
    const copy = "My family was very, very pro-British and very, very pro-let’s go help the British.";
    const check = checkProposition(
      prop({ text: copy, directQuote: true, support: [{ unitId: "family", quote: copy }] }),
      pack([unit({ unitId: "family", text: FAMILY_UNIT, assertionKind: "SUBJECT_DIRECT", authoredBySubject: true })]),
    );
    expect(check.failures).toEqual([]);
    expect(check.accepted).toBe(true);
    expect(check.needsEntailment).toBe(false);
    expect(check.evidence?.[0]?.quote).toBe("my family was very, very pro-British and very, very pro-let’s go help the British.");
    expect(check.evidence?.[0]?.charStart).toBe(FAMILY_UNIT.indexOf("my family"));
  });

  it("still rejects capitalised mid-sentence fragments and mid-clause em-dash fragments", () => {
    const midSentence = "So we ended up going around 10 times, and it was fine.";
    const frag1 = checkProposition(
      prop({ text: "Going around 10 times, and it was fine.", directQuote: true, support: [{ unitId: "u1", quote: "Going around 10 times, and it was fine." }] }),
      pack([unit({ unitId: "u1", text: midSentence })]),
    );
    expect(frag1.accepted).toBe(false);
    expect(frag1.failures).toEqual(["QUOTE_NOT_IN_TEXT"]);

    const midClauseDash = "BORMAN: We went out to the factory in California—and they fixed it right away.";
    const frag2 = checkProposition(
      prop({ text: "And they fixed it right away.", directQuote: true, support: [{ unitId: "u2", quote: "And they fixed it right away." }] }),
      pack([unit({ unitId: "u2", text: midClauseDash })]),
    );
    expect(frag2.accepted).toBe(false);
    expect(frag2.failures).toEqual(["QUOTE_NOT_IN_TEXT"]);
  });
});

describe("source class for a subject-authored sentence", () => {
  const schirraPack = (assertionKind: "SUBJECT_DIRECT" | "DOCUMENTED") =>
    pack([unit({ unitId: "schirra", text: SCHIRRA_UNIT, assertionKind, authoredBySubject: true, claimIds: [CLAIM] })], {
      claims: [
        {
          claimId: CLAIM,
          statement: SCHIRRA_SENTENCE,
          predicate: "contribution",
          polarity: "POSITIVE",
          modality: "ASSERTED",
          sensitivity: "NORMAL",
          assertionKind: "DOCUMENTED",
          segmentIds: [],
        },
      ],
    });

  it("keeps rejecting DIRECT when the unit's source is documented, so grounding is not loosened", () => {
    const check = checkProposition(
      prop({ text: SCHIRRA_SENTENCE, kind: "DIRECT", support: [{ unitId: "schirra", quote: SCHIRRA_SENTENCE }] }),
      schirraPack("DOCUMENTED"),
    );
    expect(check.failures).toEqual(["CLASS_SOURCE_MISMATCH"]);
  });

  it("accepts the same exact sentence as CORROBORATED when the unit is not the subject's own speech by kind", () => {
    const check = checkProposition(
      prop({ text: SCHIRRA_SENTENCE, kind: "CORROBORATED", directQuote: true, claimIds: [CLAIM], support: [{ unitId: "schirra", quote: SCHIRRA_SENTENCE }] }),
      schirraPack("DOCUMENTED"),
    );
    expect(check.failures).toEqual([]);
    expect(check.accepted).toBe(true);
  });

  it("accepts the same sentence as DIRECT when the unit is the subject's own speech", () => {
    const check = checkProposition(
      prop({ text: SCHIRRA_SENTENCE, kind: "DIRECT", support: [{ unitId: "schirra", quote: SCHIRRA_SENTENCE }] }),
      schirraPack("SUBJECT_DIRECT"),
    );
    expect(check.failures).toEqual([]);
    expect(check.accepted).toBe(true);
  });
});

describe("planner repair message names the class rule when it is the failure", () => {
  const pk = pack([unit({ unitId: "schirra", text: SCHIRRA_UNIT, assertionKind: "DOCUMENTED" })]);

  it("explains CLASS_SOURCE_MISMATCH", () => {
    const text = plannerUserText("What did they give the program?", pk, [{ id: "p1", failures: ["CLASS_SOURCE_MISMATCH"] }]);
    expect(text).toContain("CLASS_SOURCE_MISMATCH, kind DIRECT is allowed only for a unit with authoredBySubject true and assertionKind SUBJECT_DIRECT");
  });

  it("does not add the class hint for other failures", () => {
    const text = plannerUserText("What did they give the program?", pk, [{ id: "p1", failures: ["QUOTE_NOT_IN_TEXT"] }]);
    expect(text).not.toContain("CLASS_SOURCE_MISMATCH");
    expect(text).toContain("p1: QUOTE_NOT_IN_TEXT");
  });
});
