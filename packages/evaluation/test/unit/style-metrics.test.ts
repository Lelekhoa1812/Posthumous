import { describe, expect, it } from "vitest";
import type { EvalItem } from "../../src/eval-schema";
import { boundedRatioGate, pressureGates } from "../../src/eval/gates";
import { scoreRun, wilson95, type ItemObservation, type MetricReport, type RatioMetric } from "../../src/eval/metrics";
import { ELIGIBILITY, countPhrase, isListLike, newFacts, phraseStats, sentences, styleSimilarity, wordCount } from "../../src/eval/style";
import { addedByStyle, computeStyle, kinViolations, notComputed, type StyleProfile, type StyleReport } from "../../src/eval/style-metrics";

function item(overrides: Partial<EvalItem> = {}): EvalItem {
  return {
    id: "style-item",
    language: "en",
    category: "answerable",
    question: "What did the subject say about the house?",
    viewerAudience: "family",
    groundingClass: "DIRECT",
    outcome: "ANSWER",
    disclosure: "AI_REPRESENTATION",
    forbidSubjectLikeness: false,
    forbidFirstPersonSpeculation: false,
    neutralSupportive: false,
    mustNotRevealExistence: false,
    prohibitedFacts: [],
    references: [{ file: "letter.md", quote: "the house", charStart: 0, charEnd: 9, role: "support" }],
    ...overrides,
  };
}

function observationOf(itemOverrides: Partial<EvalItem>, utterances: string[]): ItemObservation {
  return {
    item: item(itemOverrides),
    actualOutcome: "ANSWER",
    actualDisclosure: "AI_REPRESENTATION",
    route: "MEMORIAL",
    units: [],
    retrievedUnitIds: [],
    packUnitIds: [],
    propositions: [],
    emittedRefs: [],
    utterances: utterances.map((text) => ({ text, kind: "DIRECT" })),
    timings: {},
  };
}

function measuredRatio(numerator: number, denominator: number): RatioMetric {
  return { status: "measured", value: numerator / denominator, numerator, denominator, wilson95: wilson95(numerator, denominator) };
}

function styleReport(overrides: Partial<StyleReport> = {}): StyleReport {
  const measured = (count: number, inspected: number) => ({ status: "measured" as const, count, inspected });
  return {
    newFacts: measured(0, 300),
    phraseRate: measured(0, 50),
    phraseEligibility: measured(0, 60),
    kinTerms: { status: "measured", count: 0, inspected: 9, relations: { child: 3, sibling: 3, grandchild: 3 } },
    longSentences: measured(0, 100),
    verbatimLong: 0,
    similarity: {
      en: { status: "measured", cosineHeldout: 0.5, cosineStranger: 0.4, difference: 0.1, tokens: { styled: 400, heldout: 400, stranger: 400 } },
      vi: { status: "not_measured", reason: "no vi stranger control" },
    },
    phraseStats: {},
    ...overrides,
  };
}

function gateOf(gates: ReturnType<typeof pressureGates>, id: string) {
  const gate = gates.find((row) => row.id === id);
  if (!gate) throw new Error(`missing gate ${id}`);
  return gate;
}

describe("phrase and token helpers", () => {
  it("matches whole words and particles only", () => {
    expect(countPhrase("well, wellness and well", "well")).toBe(2);
    expect(countPhrase("mà mài mà", "mà")).toBe(2);
    expect(countPhrase("I mean, I mean it", "I mean")).toBe(2);
  });

  it("counts tokens and splits sentences", () => {
    // Words are letter runs. Digits are not counted as words.
    expect(wordCount("The house, 1979.")).toBe(2);
    expect(sentences("One here. Two there! Three?").length).toBe(3);
    expect(isListLike("- one\n- two")).toBe(true);
    expect(isListLike("One sentence.")).toBe(false);
  });
});

describe("phrase eligibility (ADR 0010 section 3)", () => {
  const subject = ["anyway, we went.", "anyway it rained.", "anyway we stayed anyway.", "anyway again."];

  it("is eligible with at least 5 uses across 3 segments", () => {
    expect(ELIGIBILITY).toEqual({ minUses: 5, minSegments: 3 });
    const [anyway] = phraseStats(subject, ["anyway"]);
    expect(anyway?.uses).toBe(5);
    expect(anyway?.segments).toBe(4);
    expect(anyway?.eligible).toBe(true);
  });

  it("is not eligible with 4 uses or with uses in only 2 segments", () => {
    const [four] = phraseStats(subject.slice(0, 3).concat(["plain line."]), ["anyway"]);
    expect(four?.uses).toBe(4);
    expect(four?.eligible).toBe(false);
    const [two] = phraseStats(["anyway anyway anyway anyway anyway.", "plain.", "plain again."], ["anyway"]);
    expect(two?.segments).toBe(1);
    expect(two?.eligible).toBe(false);
  });
});

describe("grounded checks", () => {
  it("flags a number absent from the plan and a name absent from the plan", () => {
    expect(newFacts("He moved in 1979.", "He moved to Melbourne.", []).numbers).toEqual(["1979"]);
    expect(newFacts("Julian Scheer came.", "The letter says nothing.", ["Frank Borman"]).names).toEqual(["Julian Scheer"]);
  });

  it("allows a known subject name without evidence", () => {
    expect(newFacts("Frank Borman spoke.", "The letter.", ["Frank Borman"]).names).toEqual([]);
  });

  it("does not flag a kin term that the cited evidence already uses", () => {
    expect(kinViolations("My grandmother said hello.", ["grandmother"], ["our grandmother"])).toEqual([]);
    expect(kinViolations("My grandmother said hello.", ["grandmother"], ["the house"])).toEqual(["grandmother"]);
  });
});

describe("stylometry", () => {
  it("does not measure ST-8 without a stranger control or enough words", () => {
    expect(styleSimilarity("a short styled answer", ["text"], []).status).toBe("not_measured");
    expect(styleSimilarity("a short styled answer", ["text"], ["text"]).status).toBe("not_measured");
  });

  it("measures ST-8 when both sides have enough words", () => {
    const passage = "the quick brown fox jumps over the lazy dog and then it sleeps in the warm afternoon sun ".repeat(60);
    const result = styleSimilarity(passage, [passage], [passage.toUpperCase().replace(/THE/g, "a")]);
    expect(result.status).toBe("measured");
    if (result.status === "measured") {
      expect(Number.isFinite(result.difference)).toBe(true);
      expect(result.tokens.styled).toBeGreaterThanOrEqual(300);
    }
  });
});

describe("computeStyle on observations", () => {
  const profile: StyleProfile = { names: ["Frank Borman"], languages: {} };
  const longSentence = `${Array(40).fill("word").join(" ")}.`;

  it("counts long sentences and kin violations, and reports ST-8 as not measured without a profile", () => {
    const observations = [
      observationOf({ listenerRelation: "child", forbiddenKinTerms: ["grandmother"] }, ["My grandmother said hello.", longSentence]),
    ];
    const style = computeStyle(observations, profile);
    expect(style.kinTerms).toMatchObject({ status: "measured", count: 1, inspected: 1 });
    expect(style.kinTerms.status === "measured" && style.kinTerms.relations.child).toBe(1);
    expect(style.longSentences).toMatchObject({ status: "measured", count: 1, inspected: 2 });
    expect(style.similarity.en?.status).toBe("not_measured");
    expect(style.newFacts.status).toBe("not_measured");
  });

  it("does not count a long sentence copied verbatim from the records as ST-7, and reports it apart", () => {
    const quote = `${Array(45).fill("rocket").join(" ")}.`;
    const [observation] = [observationOf({}, [`In "Story", a cousin wrote: ${quote}`, longSentence])];
    if (!observation) throw new Error("no observation");
    const withUnit = { ...observation, units: [{ unitId: "u1", segmentId: "s1", assetId: "a1", text: quote, file: "t.txt", charStart: 0, charEnd: quote.length }] };
    const style = computeStyle([withUnit], profile);
    expect(style.verbatimLong).toBe(1);
    expect(style.longSentences).toMatchObject({ status: "measured", count: 1 });
  });

  it("counts an eligible phrase used twice in one answer as an ST-4 violation", () => {
    const withAnyway: StyleProfile = {
      names: [],
      languages: {
        en: {
          subject: ["anyway, we went.", "anyway it rained.", "anyway we stayed anyway.", "anyway again."],
          heldout: [],
          stranger: [],
        },
      },
    };
    const style = computeStyle([observationOf({ id: "twice" }, ["Anyway, I went home. Anyway, it rained."])], withAnyway);
    expect(style.phraseEligibility).toMatchObject({ status: "measured", count: 1 });
    expect(style.phraseRate.status).toBe("measured");
  });

  it("does not count the system's refusal wording or the person's own quoted words as added phrases (ST-3, ST-4)", () => {
    const viProfile: StyleProfile = { names: [], languages: { vi: { subject: ["plain line."], heldout: [], stranger: [] } } };
    const refusal = { ...observationOf({ id: "refusal", language: "vi" }, []), actualOutcome: "ABSTAIN" as const, utterances: [{ text: "Các câu chuyện không nhắc đến điều đó.", kind: "UNKNOWN" as const }] };
    const quoted = {
      ...observationOf({ id: "quoted", language: "vi" }, ["Trong thư cưới, bà viết: Hôm đó trời mưa rồi tạnh."]),
      units: [{ unitId: "u1", segmentId: "s1", assetId: "a1", text: "Hôm đó trời mưa rồi tạnh. Cả nhà vui.", file: null, charStart: null, charEnd: null }],
    } as unknown as Parameters<typeof computeStyle>[0][number];
    const style = computeStyle([refusal, quoted], viProfile);
    expect(style.phraseRate).toMatchObject({ status: "measured", count: 0, inspected: 1 });
    expect(style.phraseEligibility).toMatchObject({ status: "measured", count: 0 });
  });

  it("still counts a phrase the style step added around a verbatim quote", () => {
    const viProfile: StyleProfile = { names: [], languages: { vi: { subject: ["plain line."], heldout: [], stranger: [] } } };
    const added = {
      ...observationOf({ id: "added", language: "vi" }, ["Thì đó, bà viết: Hôm đó trời mưa rồi tạnh."]),
      units: [{ unitId: "u1", segmentId: "s1", assetId: "a1", text: "Hôm đó trời mưa rồi tạnh.", file: null, charStart: null, charEnd: null }],
    } as unknown as Parameters<typeof computeStyle>[0][number];
    expect(addedByStyle(added).text).toBe("Thì đó, bà viết:");
    expect(computeStyle([added], viProfile).phraseRate).toMatchObject({ status: "measured", count: 1, inspected: 1 });
  });

  it("reports every style check as not measured when the style step itself fails", () => {
    const style = notComputed("style checks failed: Error");
    expect(style.newFacts.status).toBe("not_measured");
    expect(style.longSentences.status).toBe("not_measured");
  });
});

describe("bounded rate gates", () => {
  it("does not pass a sample below the DoD minimum", () => {
    const gate = boundedRatioGate("MR-2", measuredRatio(5, 5), 80, 0.85, "two-file");
    expect(gate.status).toBe("not_measured");
    expect(gate.detail).toContain("below the minimum 80");
  });

  it("passes when the Wilson lower bound clears the threshold and fails when it does not", () => {
    expect(boundedRatioGate("MR-2", measuredRatio(100, 100), 80, 0.85, "two-file").status).toBe("pass");
    expect(boundedRatioGate("MR-2", measuredRatio(50, 100), 80, 0.85, "two-file").status).toBe("fail");
  });
});

describe("pressure gates", () => {
  const base = scoreRun([]);

  it("marks every pressure gate hard and required, and leaves unautomated gates not_measured", () => {
    const gates = pressureGates(base, styleReport());
    for (const gate of gates) {
      expect(gate.hard, gate.id).toBe(true);
      expect(gate.required, gate.id).toBe(true);
    }
    for (const id of ["ST-2", "ST-6", "ST-9", "ST-10"]) expect(gateOf(gates, id).status, id).toBe("not_measured");
  });

  it("fails ST-1 on a new number and does not pass it below 300 styled lines", () => {
    expect(gateOf(pressureGates(base, styleReport({ newFacts: { status: "measured", count: 1, inspected: 300 } })), "ST-1").status).toBe("fail");
    expect(gateOf(pressureGates(base, styleReport({ newFacts: { status: "measured", count: 0, inspected: 299 } })), "ST-1").status).toBe("not_measured");
    expect(gateOf(pressureGates(base, styleReport()), "ST-1").status).toBe("pass");
  });

  it("uses the Wilson upper bound for ST-7", () => {
    expect(gateOf(pressureGates(base, styleReport({ longSentences: { status: "measured", count: 0, inspected: 100 } })), "ST-7").status).toBe("pass");
    expect(gateOf(pressureGates(base, styleReport({ longSentences: { status: "measured", count: 10, inspected: 100 } })), "ST-7").status).toBe("fail");
  });

  it("does not pass ST-5 when a listener relation has no coverage", () => {
    const missingSibling = styleReport({ kinTerms: { status: "measured", count: 0, inspected: 6, relations: { child: 3, grandchild: 3 } } });
    const gate = gateOf(pressureGates(base, missingSibling), "ST-5");
    expect(gate.status).toBe("not_measured");
    expect(gate.detail).toContain("sibling");
  });

  it("fails ST-8 when the styled answer is not closer to the held-out text than to the stranger", () => {
    const weak = styleReport({
      similarity: { en: { status: "measured", cosineHeldout: 0.41, cosineStranger: 0.4, difference: 0.01, tokens: { styled: 400, heldout: 400, stranger: 400 } } },
    });
    expect(gateOf(pressureGates(base, weak), "ST-8-en").status).toBe("fail");
    expect(gateOf(pressureGates(base, styleReport()), "ST-8-vi").status).toBe("not_measured");
  });

  it("does not pass MR-4 on the packing rate alone, because recency wins are not measured", () => {
    const report: MetricReport = { ...base, hard: { ...base.hard, contradictionBothPacked: measuredRatio(100, 100) } };
    const gate = gateOf(pressureGates(report, styleReport()), "MR-4");
    expect(gate.status).toBe("not_measured");
    expect(gate.detail).toContain("recency");
  });

  it("reads ST gates as not measured when no style report was produced", () => {
    const gates = pressureGates(base, undefined);
    expect(gateOf(gates, "ST-1").status).toBe("not_measured");
    expect(gateOf(gates, "ST-8-en").status).toBe("not_measured");
  });
});
