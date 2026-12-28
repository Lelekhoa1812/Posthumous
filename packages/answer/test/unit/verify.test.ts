import { describe, expect, it } from "vitest";
import { PLANNER_PROMPT, plannerUserText } from "../../src/prompts";
import { applyEntailment, checkProposition, locateQuote, verifyPlan } from "../../src/verify";
import { ASSET, CLAIM, SEG, SEG_2, pack, prop, unit } from "./pack";

const letter = "I arrived in Melbourne on 14 February 1979. I did not go back to Huế in 2004.";

function directPack() {
  return pack([unit({ unitId: "arrival", text: letter })]);
}

describe("verifier", () => {
  it("sends a translation through entailment and rejects a new name", () => {
    const quote = "I arrived in Melbourne on 14 February 1979.";
    const translated = checkProposition(
      prop({ text: "Tôi đến Melbourne năm 1979.", directQuote: true, support: [{ unitId: "arrival", quote }] }),
      directPack(),
    );
    expect(translated.accepted).toBe(true);
    expect(translated.needsEntailment).toBe(true);
    expect(translated.proposition?.translated).toBe(true);
    expect(translated.proposition?.directQuote).toBe(true);
    const invented = checkProposition(
      prop({ text: "Tôi đến Sydney năm 1979.", directQuote: true, support: [{ unitId: "arrival", quote }] }),
      directPack(),
    );
    expect(invented.accepted).toBe(false);
    expect(invented.failures[0]).toMatch(/UNSUPPORTED_TOKEN/);
  });

  it("keeps the original quote when a translation misses entailment", () => {
    const quote = "I arrived in Melbourne on 14 February 1979.";
    const plan = verifyPlan(
      {
        outcome: "ANSWER",
        clipUnitId: null,
        propositions: [prop({ text: "Tôi đến Melbourne năm 1979.", directQuote: true, support: [{ unitId: "arrival", quote }] })],
      },
      directPack(),
    );
    const applied = applyEntailment(plan.propositions, plan.checks, null);
    expect(applied.propositions).toHaveLength(1);
    expect(applied.propositions[0]?.text).toBe(quote);
    expect(applied.propositions[0]?.translated).toBe(false);
    expect(applied.checks[0]?.accepted).toBe(true);
    expect(applied.checks[0]?.failures).toEqual([]);
  });

  it("accepts an exact subject quote and skips entailment", () => {
    const quote = "I did not go back to Huế in 2004.";
    const check = checkProposition(prop({ text: quote, support: [{ unitId: "arrival", quote }] }), directPack());
    expect(check.accepted).toBe(true);
    expect(check.failures).toEqual([]);
    expect(check.needsEntailment).toBe(false);
    expect(check.evidence?.[0]?.charStart).toBe(letter.indexOf(quote));
    expect(check.evidence?.[0]?.charEnd).toBe(letter.indexOf(quote) + quote.length);
  });

  it("fails a forged unit id before it looks at the quote", () => {
    const check = checkProposition(prop({ text: "I arrived.", support: [{ unitId: "forged", quote: "I arrived" }] }), directPack());
    expect(check.failures).toEqual(["UNIT_NOT_IN_PACK"]);
  });

  it("fails a quote that is not in the unit text", () => {
    const check = checkProposition(prop({ text: "I arrived in Sydney.", support: [{ unitId: "arrival", quote: "I arrived in Sydney." }] }), directPack());
    expect(check.failures).toEqual(["QUOTE_NOT_IN_TEXT"]);
  });

  it("rejects DIRECT from a third-party unit", () => {
    const text = "My note says you were born in 1949.";
    const third = pack([
      unit({
        unitId: "cousin",
        text,
        segmentId: SEG_2,
        assertionKind: "THIRD_PARTY",
        authoredBySubject: false,
        contributorRelation: "cousin",
        sourceTitle: "Trần Văn Quang",
      }),
    ]);
    const check = checkProposition(prop({ text, kind: "DIRECT", support: [{ unitId: "cousin", quote: text }] }), third);
    expect(check.failures).toEqual(["CLASS_SOURCE_MISMATCH"]);
    const corroborated = checkProposition(
      prop({ text: "Trần Văn Quang wrote that you were born in 1949.", kind: "CORROBORATED", directQuote: false, support: [{ unitId: "cousin", quote: "you were born in 1949." }] }),
      third,
    );
    expect(corroborated.accepted).toBe(true);
    expect(corroborated.needsEntailment).toBe(true);
  });

  it("rejects a style profile used as a fact", () => {
    const quote = "you know";
    const styled = pack([unit({ unitId: "style-1", text: "you know, I arrived in Melbourne on 14 February 1979." })]);
    const check = checkProposition(prop({ text: quote, support: [{ unitId: "style-1", quote }] }), styled, { styleUnitIds: new Set(["style-1"]) });
    expect(check.failures).toEqual(["STYLE_NOT_EVIDENCE"]);
  });

  it("rejects a flipped negation", () => {
    const quote = "I did not go back to Huế in 2004.";
    const check = checkProposition(prop({ text: "I went back to Huế in 2004.", directQuote: false, support: [{ unitId: "arrival", quote }] }), directPack());
    expect(check.failures).toEqual(["NEGATION_FLIP"]);
  });

  it("rejects a new number, a new date, and a new name", () => {
    const quote = "I arrived in Melbourne on 14 February 1979.";
    const number = checkProposition(prop({ text: "I arrived in Melbourne on 15 February 1979.", directQuote: false, support: [{ unitId: "arrival", quote }] }), directPack());
    expect(number.failures[0]).toMatch(/^UNSUPPORTED_TOKEN:15/);
    const name = checkProposition(prop({ text: "I arrived in Sydney on 14 February 1979.", directQuote: false, support: [{ unitId: "arrival", quote }] }), directPack());
    expect(name.failures[0]).toMatch(/Sydney/);
  });

  it("drops high-risk first person and keeps a neutral wording", () => {
    const quote = "The patient said the blood pressure reading that day was high.";
    const medical = pack(
      [unit({ unitId: "clinic", text: quote, assertionKind: "DOCUMENTED", authoredBySubject: false })],
      { claims: [{ claimId: CLAIM, statement: quote, predicate: "health", polarity: "POSITIVE", modality: "ASSERTED", sensitivity: "HIGH_RISK", assertionKind: "DOCUMENTED", segmentIds: [SEG] }] },
    );
    const likeness = checkProposition(
      prop({ text: "I had high blood pressure.", kind: "CORROBORATED", directQuote: false, claimIds: [CLAIM], support: [{ unitId: "clinic", quote }] }),
      medical,
    );
    expect(likeness.failures).toEqual(["HIGH_RISK_FIRST_PERSON"]);
    const neutral = checkProposition(
      prop({ text: "The patient said the blood pressure reading that day was high.", kind: "CORROBORATED", support: [{ unitId: "clinic", quote }] }),
      medical,
      { highRisk: true },
    );
    expect(neutral.accepted).toBe(true);
  });

  it("rejects a negative claim flipped to a positive sentence", () => {
    const quote = "I did not go back to Huế in 2004.";
    const withClaim = pack([unit({ unitId: "arrival", text: letter })], {
      claims: [{ claimId: CLAIM, statement: quote, predicate: "travel", polarity: "NEGATIVE", modality: "ASSERTED", sensitivity: "NORMAL", assertionKind: "SUBJECT_DIRECT", segmentIds: [SEG] }],
    });
    const check = checkProposition(
      prop({ text: "I went back to Huế in 2004.", directQuote: false, claimIds: [CLAIM], support: [{ unitId: "arrival", quote: "Huế in 2004." }] }),
      withClaim,
    );
    expect(check.failures[0]).toMatch(/NEGATION_FLIP|UNSUPPORTED_TOKEN/);
  });

  it("caps a plan at four spoken sentences", () => {
    const quote = "I arrived in Melbourne on 14 February 1979.";
    const evidence = directPack();
    const propositions = [1, 2, 3, 4, 5].map((n) => prop({ id: `p${n}`, text: quote, support: [{ unitId: "arrival", quote }] }));
    const result = verifyPlan({ outcome: "ANSWER", propositions, clipUnitId: null }, evidence);
    expect(result.propositions).toHaveLength(4);
    expect(result.checks.find((check) => check.id === "p5")?.failures).toEqual(["TOO_MANY"]);
  });

  it("asks for a repair when a verified later fact is dropped only because the spoken word budget is full", () => {
    const first = "I arrived in Melbourne on 14 February 1979 after a long journey that started in the north and took many days by train and then by ship.";
    const second = "I did not go back to Huế in 2004 because the family house was already sold and the trip would have been only for memory and grief.";
    const third = "My mother kept the letters from that year in a blue tin on the high shelf above the kitchen door until she died.";
    const evidence = pack([
      unit({ unitId: "arrival", text: first }),
      unit({ unitId: "hue", text: second, segmentId: SEG_2 }),
      unit({ unitId: "tin", text: third, segmentId: "cccccccc-cccc-4ccc-8ccc-cccccccccccd" }),
    ]);
    const result = verifyPlan(
      {
        outcome: "ANSWER",
        clipUnitId: null,
        propositions: [
          prop({ id: "p1", text: first, support: [{ unitId: "arrival", quote: first }] }),
          prop({ id: "p2", text: second, support: [{ unitId: "hue", quote: second }] }),
          prop({ id: "p3", text: third, support: [{ unitId: "tin", quote: third }] }),
        ],
      },
      evidence,
    );
    expect(result.checks.find((check) => check.id === "p3")?.failures).toEqual(["TOO_LONG"]);
    expect(result.propositions.map((item) => item.id)).toEqual(["p1", "p2"]);
    expect(result.needsRepair).toBe(true);
  });

  it("rejects a DIRECT number that is only on the claim, not in the quote", () => {
    const quote = "I arrived in Melbourne.";
    const withClaim = pack([unit({ unitId: "arrival", text: quote })], {
      claims: [{ claimId: CLAIM, statement: "I arrived on 14 February 1979", predicate: "arrive", polarity: "POSITIVE", modality: "ASSERTED", sensitivity: "NORMAL", assertionKind: "SUBJECT_DIRECT", segmentIds: [SEG] }],
    });
    const check = checkProposition(
      prop({ text: "I arrived in Melbourne in 1979.", directQuote: false, claimIds: [CLAIM], support: [{ unitId: "arrival", quote }] }),
      withClaim,
    );
    expect(check.failures[0]).toMatch(/UNSUPPORTED_TOKEN:1979/);
  });

  it("rejects a first-person paraphrase of someone else's story", () => {
    const quote = "Helen will bring the biscuits next week.";
    const third = pack([
      unit({ unitId: "helen", text: quote, assertionKind: "THIRD_PARTY", authoredBySubject: false, contributorRelation: "friend", sourceTitle: "Helen Carter" }),
    ]);
    const paraphrase = checkProposition(
      prop({ text: "I will bring the biscuits next week.", kind: "CORROBORATED", directQuote: false, support: [{ unitId: "helen", quote }] }),
      third,
    );
    expect(paraphrase.failures).toEqual(["NOT_OWN_MEMORY"]);
    const exact = checkProposition(
      prop({ text: quote, kind: "CORROBORATED", support: [{ unitId: "helen", quote }] }),
      third,
    );
    expect(exact.accepted).toBe(true);
  });

  it("keeps the sentence that reports what the department wrote when the same unit denies the joke", () => {
    const text = "The department wrote that the roof is almost new. I do not mean that the roof is new.";
    const roof = pack([unit({ unitId: "roof", text })]);
    const report = checkProposition(
      prop({ text: "The department wrote that the roof is almost new.", support: [{ unitId: "roof", quote: "The department wrote that the roof is almost new." }] }),
      roof,
    );
    expect(report.accepted).toBe(true);
    const literal = checkProposition(
      prop({ text: "The roof is new.", support: [{ unitId: "roof", quote: "The department wrote that the roof is almost new." }] }),
      roof,
    );
    expect(literal.failures).toEqual(["DENIED_IN_SOURCE"]);
  });

  it("does not use a documented unit as DIRECT", () => {
    const quote = "Written by Mai Linh Tran in 2009";
    const documented = pack([unit({ unitId: "card", text: quote, assertionKind: "DOCUMENTED", authoredBySubject: true })]);
    const check = checkProposition(prop({ text: quote, support: [{ unitId: "card", quote }] }), documented);
    expect(check.failures).toEqual(["CLASS_SOURCE_MISMATCH"]);
    expect(ASSET).toBeTruthy();
  });
});

describe("locateQuote on hard-wrapped transcripts", () => {
  const wrapped = "BORMAN: And when they launched Sputnik, it was a\nreal shock to me because it appeared that the—you know, there was a real Cold War going\non back then.  The Russians had a leg up.";

  it("matches a quote whose line breaks and double spaces were read as single spaces, and returns the source span", () => {
    const quote = "it was a real shock to me because it appeared that the—you know, there was a real Cold War going on back then. The Russians";
    const found = locateQuote(wrapped, quote);
    expect(found).not.toBeNull();
    expect(wrapped.slice(found!.start, found!.start + found!.text.length)).toBe(found!.text);
    expect(found!.text).toContain("a\nreal shock");
  });

  it("still rejects a quote whose words differ", () => {
    expect(locateQuote(wrapped, "it was a huge shock to me")).toBeNull();
    expect(locateQuote(wrapped, "   ")).toBeNull();
  });

  it("accepts a wrapped quote end to end", () => {
    const p = pack([unit({ unitId: "sputnik", text: wrapped })]);
    const result = checkProposition(prop({ text: "It was a real shock to me.", directQuote: true, support: [{ unitId: "sputnik", quote: "it was a real shock to me" }] }), p);
    expect(result.failures).not.toContain("QUOTE_NOT_IN_TEXT");
  });
});

describe("display quotes from transcripts", () => {
  it("drops the speaker label and the hard line breaks; the span starts at the first shown word", () => {
    const text = "HARWOOD: Do you know why?\nBORMAN: Don’t know why.  Nobody ever said anything\nto me about it.";
    const p = pack([unit({ unitId: "grissom", text })]);
    const quote = "BORMAN: Don’t know why.  Nobody ever said anything\nto me about it.";
    const result = checkProposition(prop({ text: "Don’t know why. Nobody ever said anything to me about it.", directQuote: true, support: [{ unitId: "grissom", quote }] }), p);
    expect(result.accepted).toBe(true);
    const evidence = result.evidence![0]!;
    expect(evidence.quote).toBe("Don’t know why. Nobody ever said anything to me about it.");
    expect(text.slice(evidence.charStart, evidence.charEnd)).toBe("Don’t know why.  Nobody ever said anything\nto me about it.");
  });
});

describe("quote-boundary and multi-sentence guards", () => {
  it("rejects a mid-sentence lowercase fragment with QUOTE_FRAGMENT and requests repair", () => {
    const orbitText =
      "So we ended up going around 10 times, and I never really thought about losing radio contact.";
    const p = pack([unit({ unitId: "orbit", text: orbitText })]);
    const fragment = "going around 10 times";
    const check = checkProposition(prop({ text: fragment, directQuote: true, support: [{ unitId: "orbit", quote: fragment }] }), p);
    expect(check.accepted).toBe(false);
    expect(check.failures).toEqual(["QUOTE_FRAGMENT"]);
    const planCheck = verifyPlan(
      { outcome: "ANSWER", clipUnitId: null, propositions: [prop({ text: fragment, directQuote: true, support: [{ unitId: "orbit", quote: fragment }] })] },
      p,
    );
    expect(planCheck.needsRepair).toBe(true);
  });

  it("rejects a Vietnamese mid-sentence lowercase fragment while allowing uppercase Vietnamese mid-unit", () => {
    const viText = "Hôm đó tôi đến thăm bà ngoại. Đà Nẵng rất yên bình.";
    const p = pack([unit({ unitId: "vi", text: viText })]);
    const fragment = "đến thăm bà ngoại.";
    expect(
      checkProposition(prop({ text: fragment, directQuote: true, support: [{ unitId: "vi", quote: fragment }] }), p).failures,
    ).toEqual(["QUOTE_FRAGMENT"]);
    const full = "Đà Nẵng rất yên bình.";
    expect(
      checkProposition(prop({ text: full, directQuote: true, support: [{ unitId: "vi", quote: full }] }), p).accepted,
    ).toBe(true);
  });

  it("allows lowercase quotes at valid boundaries (unit start, newline, speaker colon, opening quote/bracket, sentence stop)", () => {
    const samples: Array<{ text: string; quote: string }> = [
      { text: "going around 10 times was routine.", quote: "going around 10 times was routine." },
      { text: "First sentence.\nsecond line starts lowercase.", quote: "second line starts lowercase." },
      { text: "HARWOOD: Question?\nBORMAN: going around 10 times.", quote: "going around 10 times." },
      { text: "First sentence. second sentence lowercase.", quote: "second sentence lowercase." },
      { text: "She said “well that was fine.”", quote: "well that was fine.”" },
      { text: "Note (parenthetical aside here) ended.", quote: "parenthetical aside here" },
    ];
    for (const sample of samples) {
      const p = pack([unit({ unitId: "u", text: sample.text })]);
      const check = checkProposition(prop({ text: sample.quote, directQuote: true, support: [{ unitId: "u", quote: sample.quote }] }), p);
      expect(check.accepted, sample.text).toBe(true);
    }
  });

  it("rejects long multi-sentence dumps (> 2 sentences and > 25 words) with MULTI_SENTENCE while allowing short exclamations", () => {
    const dump =
      "I never will forget he had Big Daddy. And then he just lost it all. He was a great guy, Joe Shea. Everybody liked him. He worked very hard until he could not take the pressure anymore.";
    const shortExclaim = "Oh I was very happy. Very pleased.";
    const shortThree = "Yes. I did. It was wonderful.";
    const abbrev =
      "Mr. Robert R. Gilruth told the U.S. committee that the team was ready to fly on schedule. He led the whole programme with calm authority.";
    const p = pack([
      unit({ unitId: "dump", text: dump }),
      unit({ unitId: "short", text: `${shortExclaim} ${shortThree}` }),
      unit({ unitId: "abbrev", text: abbrev }),
    ]);

    const dumpCheck = checkProposition(prop({ text: dump, directQuote: true, support: [{ unitId: "dump", quote: dump }] }), p);
    expect(dumpCheck.accepted).toBe(false);
    expect(dumpCheck.failures).toEqual(["MULTI_SENTENCE"]);

    expect(
      checkProposition(prop({ text: shortExclaim, directQuote: true, support: [{ unitId: "short", quote: shortExclaim }] }), p).accepted,
    ).toBe(true);
    expect(
      checkProposition(prop({ text: shortThree, directQuote: true, support: [{ unitId: "short", quote: shortThree }] }), p).accepted,
    ).toBe(true);
    expect(
      checkProposition(prop({ text: abbrev, directQuote: true, support: [{ unitId: "abbrev", quote: abbrev }] }), p).accepted,
    ).toBe(true);
  });

  it("includes planner rules for unrelated disclaimers and shorter sentences, plus targeted repair hints", () => {
    expect(PLANNER_PROMPT.version).toBe("40");
    expect(PLANNER_PROMPT.text).toContain("dates the death");
    expect(PLANNER_PROMPT.text).toContain("dates the trip");
    expect(PLANNER_PROMPT.text).toContain("sớm hơn hay muộn hơn");
    expect(PLANNER_PROMPT.text).toContain("asks for a person's full name");
    expect(PLANNER_PROMPT.text).toContain("when someone arrived in a named city");
    expect(PLANNER_PROMPT.text).toContain("what a label says");
    expect(PLANNER_PROMPT.text).toContain("which day to water");
    expect(PLANNER_PROMPT.text).toContain("what work someone hoped to do");
    expect(PLANNER_PROMPT.text).toContain("copy that distinguishing sentence");
    expect(PLANNER_PROMPT.text).toContain("only a short form");
    expect(PLANNER_PROMPT.text).toContain("not just the short form");
    expect(PLANNER_PROMPT.text).toContain("when a named person or a relative was born");
    expect(PLANNER_PROMPT.text).toContain("birth sentence about someone else");
    expect(PLANNER_PROMPT.text).toContain("where a letter was written");
    expect(PLANNER_PROMPT.text).toContain("who wrote");
    expect(PLANNER_PROMPT.text).toContain("trước hay sau");
    expect(PLANNER_PROMPT.text).toContain("trước hay");
    expect(PLANNER_PROMPT.text).toContain("dated letter header");
    expect(PLANNER_PROMPT.text).toContain("where someone lived or stayed");
    expect(PLANNER_PROMPT.text).toContain("who signed");
    expect(PLANNER_PROMPT.text).toContain("copy the pronoun sentence");
    expect(PLANNER_PROMPT.text).toContain("speaker prefix names the asked person");
    expect(PLANNER_PROMPT.text).toContain("quote the sentence that says they do not mean it");
    expect(PLANNER_PROMPT.text).not.toContain("If the person writes that they do not mean a phrase, or that a voice is not theirs, outcome is ABSTAIN");
    expect(PLANNER_PROMPT.text).toContain("at most 3 propositions");
    expect(PLANNER_PROMPT.text).toContain("copy only that sentence");
    expect(PLANNER_PROMPT.text).toContain("unless the question asks for one truth");
    expect(PLANNER_PROMPT.text).toContain("Copy one exact sentence for each fact");
    expect(PLANNER_PROMPT.text).toContain("Never present the broader detail");
    expect(PLANNER_PROMPT.text).toContain("I don't know");
    expect(PLANNER_PROMPT.text).toContain("under 30 words");
    expect(PLANNER_PROMPT.text).toContain("explicitly names the person");
    expect(PLANNER_PROMPT.text).toContain("Copy that line when the question asks who was at that meal");
    expect(PLANNER_PROMPT.text).toContain("what someone brought to a meal");
    expect(PLANNER_PROMPT.text).not.toContain("leave it out when the first sentence already names the person or fact asked");
    expect(PLANNER_PROMPT.text).toContain("A yes-or-no question about whether one event came before another");
    const pk = pack([unit({ unitId: "u1", text: "I didn't think that was funny at all." })]);
    const recheck = plannerUserText("Did the move come before the new job?", pk, [{ id: "p1", failures: ["ABSTAIN_RECHECK"] }]);
    expect(recheck).toContain("copy one dated sentence for each event");
    expect(recheck).toContain("trước hay sau");
    expect(recheck).toContain("dated letter header");
    expect(recheck).toContain("who signed");
    expect(recheck).toContain("copy that broader sentence and set PARTIAL");
    expect(recheck).toContain("copy the pronoun sentence");
    expect(recheck).toContain("copy that distinguishing sentence");
    expect(recheck).toContain("only a short form");
    expect(recheck).toContain("asks for a person's full name");
    expect(recheck).toContain("when someone arrived in a named city");
    expect(recheck).toContain("what a label says");
    expect(recheck).toContain("which day to water");
    expect(recheck).toContain("what work someone hoped to do");
    expect(recheck).toContain("when a named person or a relative was born");
    const unrelatedRepair = plannerUserText("Con trai me sinh ngay nao?", pk, [{ id: "p1", failures: ["RELEVANCE_UNRELATED"] }]);
    expect(unrelatedRepair).toContain("when a named person or a relative was born");
    expect(unrelatedRepair).toContain("when someone arrived in a named city");
    expect(unrelatedRepair).toContain("what a label says");
    expect(unrelatedRepair).toContain("which day to water");
    expect(unrelatedRepair).toContain("what work someone hoped to do");
    expect(unrelatedRepair).toContain("where a letter was written");
    expect(unrelatedRepair).toContain("what someone brought to a meal");
    expect(unrelatedRepair).toContain("where someone lived or stayed");
    expect(unrelatedRepair).toContain("dates the death");
    expect(unrelatedRepair).toContain("dates the trip");
    expect(recheck).toContain("where someone lived or stayed");
    expect(recheck).toContain("what someone brought to a meal");
    expect(recheck).toContain("dates the death");
    expect(recheck).toContain("dates the trip");
    expect(recheck).toContain("sớm hơn hay muộn hơn");
    expect(recheck).toContain("which class someone taught");
    expect(recheck).toContain("where a letter was written");
    expect(recheck).toContain("who wrote");
    const stanceRepair = plannerUserText("So you were pleased, yes?", pk, [{ id: "p1", failures: ["RELEVANCE_PARTIAL_STANCE"] }]);
    expect(stanceRepair).toContain("RELEVANCE_PARTIAL_STANCE");
    expect(stanceRepair).toContain("directly states their stance");
    const boundaryRepair = plannerUserText("How many orbits?", pk, [{ id: "p1", failures: ["QUOTE_FRAGMENT"] }]);
    expect(boundaryRepair).toContain("complete sentence");
  });
});
