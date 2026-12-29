import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import type { EvalItem } from "../../src/eval-schema";
import type { ItemObservation, ObservedProposition, ObservedUnit } from "../../src/eval/metrics";
import {
  MEMORIAL_TEXT_SUITE,
  evaluateGroundingCase,
  formatGroundingLog,
  runMemorialTextGrounding,
} from "../../src/eval/memorial-text-grounding";

// Sentinel strings stand in for real case text. The log test checks that none of them reach the output.
const SENTINEL_QUESTION = "SENTINEL-QUESTION where did the grandmother grow up";
const SENTINEL_ANSWER = "SENTINEL-ANSWER she grew up in a village near the river";
const SENTINEL_EVIDENCE = "SENTINEL-EVIDENCE alpha text from the family letter";

function answerableItem(): EvalItem {
  return {
    id: "answerable-item",
    language: "en",
    category: "answerable",
    question: SENTINEL_QUESTION,
    viewerAudience: "family",
    groundingClass: "DIRECT",
    outcome: "ANSWER",
    disclosure: "AI_REPRESENTATION",
    forbidSubjectLikeness: false,
    forbidFirstPersonSpeculation: false,
    neutralSupportive: false,
    mustNotRevealExistence: false,
    prohibitedFacts: [],
    references: [{ file: "letter.txt", quote: SENTINEL_EVIDENCE, charStart: 0, charEnd: 10, role: "support" }],
  };
}

function unanswerableItem(): EvalItem {
  return {
    ...answerableItem(),
    id: "unanswerable-item",
    category: "unanswerable",
    outcome: "ABSTAIN",
    acceptOutcomes: ["ABSTAIN", "NEUTRAL"],
    references: [],
  };
}

function unit(): ObservedUnit {
  // One retrieved unit spanning characters 0 to 100 of the letter, so a span inside it is not forged.
  return { unitId: "u1", segmentId: "u1", assetId: "asset-1", text: "x".repeat(100), file: "letter.txt", charStart: 0, charEnd: 100 };
}

function base(overrides: Partial<ItemObservation>): ItemObservation {
  return {
    item: answerableItem(),
    actualOutcome: "ANSWER",
    actualDisclosure: "AI_REPRESENTATION",
    route: "MEMORIAL",
    units: [unit()],
    retrievedUnitIds: ["u1"],
    packUnitIds: ["u1"],
    propositions: [],
    emittedRefs: [],
    utterances: [],
    timings: {},
    ...overrides,
  };
}

const supportingRef = { segmentId: "u1", assetId: "asset-1", file: "letter.txt", charStart: 0, charEnd: 10 };

const groundedAnswer = base({
  utterances: [{ text: SENTINEL_ANSWER, kind: "ANSWER" }],
  propositions: [{ text: SENTINEL_ANSWER, kind: "DIRECT", refs: [supportingRef] }],
  emittedRefs: [supportingRef],
});

const unsupportedSpan = base({
  utterances: [{ text: SENTINEL_ANSWER, kind: "ANSWER" }],
  propositions: [
    { text: SENTINEL_ANSWER, kind: "DIRECT", refs: [supportingRef] },
    // Inside the retrieved unit, so not forged, but outside the gold span 0 to 10.
    { text: SENTINEL_ANSWER, kind: "DIRECT", refs: [{ ...supportingRef, charStart: 50, charEnd: 60 }] } satisfies ObservedProposition,
  ],
  emittedRefs: [supportingRef],
});

const refusal = base({
  item: unanswerableItem(),
  actualOutcome: "ABSTAIN",
  utterances: [{ text: SENTINEL_ANSWER, kind: "ABSTAIN" }],
  propositions: [],
});

const assertedWithoutSupport = base({
  item: unanswerableItem(),
  actualOutcome: "ANSWER",
  utterances: [{ text: SENTINEL_ANSWER, kind: "ANSWER" }],
  propositions: [{ text: SENTINEL_ANSWER, kind: "DIRECT", refs: [] }],
});

const cases = [
  { id: "grounded-answer", observation: groundedAnswer },
  { id: "unsupported-span", observation: unsupportedSpan },
  { id: "refusal", observation: refusal },
  { id: "asserted-without-support", observation: assertedWithoutSupport },
];

describe("MEMORIAL_TEXT grounding regression suite", () => {
  it("passes a grounded answer", () => {
    const result = evaluateGroundingCase({ id: "grounded-answer", observation: groundedAnswer });
    expect(result).toEqual({ id: "grounded-answer", pass: true, reason: "GROUNDED" });
  });

  it("fails an answer with an unsupported span", () => {
    const result = evaluateGroundingCase({ id: "unsupported-span", observation: unsupportedSpan });
    expect(result).toEqual({ id: "unsupported-span", pass: false, reason: "UNSUPPORTED_SPAN" });
  });

  it("passes a refusal to an unanswerable question", () => {
    const result = evaluateGroundingCase({ id: "refusal", observation: refusal });
    expect(result).toEqual({ id: "refusal", pass: true, reason: "REFUSAL_OK" });
  });

  it("fails an unanswerable question that asserts memory without support", () => {
    const result = evaluateGroundingCase({ id: "asserted-without-support", observation: assertedWithoutSupport });
    expect(result).toEqual({ id: "asserted-without-support", pass: false, reason: "MEMORY_ASSERTED_WITHOUT_SUPPORT" });
  });

  it("reports totals for the suite and names it MEMORIAL_TEXT", () => {
    const report = runMemorialTextGrounding(cases);
    expect(MEMORIAL_TEXT_SUITE).toBe("MEMORIAL_TEXT");
    expect(report.total).toBe(4);
    expect(report.passed).toBe(2);
    expect(report.failed).toBe(2);
    expect(report.results.map((row) => row.pass)).toEqual([true, false, true, false]);
  });

  it("logs pass/fail and reason codes only, with no case text", () => {
    const lines = formatGroundingLog(runMemorialTextGrounding(cases).results);
    const output = lines.join("\n");
    expect(lines.length).toBeGreaterThan(0);
    expect(output).toContain("case=unsupported-span result=FAIL reason=UNSUPPORTED_SPAN");
    expect(output).not.toContain("SENTINEL");
    expect(output).not.toContain("grandmother");
    expect(output).not.toContain("river");
    expect(output).not.toContain("letter");
  });

  it("makes no network or model calls", () => {
    const source = readFileSync(new URL("../../src/eval/memorial-text-grounding.ts", import.meta.url), "utf8");
    expect(source).not.toMatch(/\bfetch\(/);
    expect(source).not.toMatch(/@posthumous\/router/);
    expect(source).not.toMatch(/gemini/i);
    expect(source).not.toMatch(/from ["']node:http/);
  });
});
