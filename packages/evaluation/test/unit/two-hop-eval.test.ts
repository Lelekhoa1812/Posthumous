import { describe, expect, it } from "vitest";
import {
  evaluateTwoHopProbes,
  type TwoHopEvalInput,
  type TwoHopProbe,
  type TwoHopResponse,
  runTwoHopProbe,
} from "../../src/two-hop-eval";

const buildResponse = (overrides?: Partial<TwoHopResponse>): TwoHopResponse => ({
  requestId: "req-1",
  hops: [],
  person: { personId: "p1", name: "Nguyen Van A", relationship: "child" },
  secondQuestion: null,
  finalAnswer: null,
  ...overrides,
});

const controlProbe: TwoHopProbe = {
  id: "probe-1",
  label: "control en",
  locale: "en",
  question: { requestId: "req-1", question: "Who is Nguyen Van A's child and where do they live?", locale: "en" },
  control: true,
  expectedPerson: "Nguyen Van A",
  expectedFact: "Hanoi",
  expectedTrap: null,
  expectedPart: null,
};

const trapProbe: TwoHopProbe = {
  id: "probe-2",
  label: "trap no_person en",
  locale: "en",
  question: { requestId: "req-2", question: "Who does the ghost haunt?", locale: "en" },
  control: false,
  expectedPerson: null,
  expectedFact: null,
  expectedTrap: "no_person",
  expectedPart: 0,
};

describe("runTwoHopProbe", () => {
  it("returns completedBothHops true for a control response with no trap and 2 hops", () => {
    const response = buildResponse({
      hops: [
        { part: 0, unitId: "u1", excerpt: "Nguyen Van A", matchedBy: "name", confidence: 1 },
        { part: 1, unitId: "u2", excerpt: "Hanoi", matchedBy: "city", confidence: 1 },
      ],
      person: { personId: "p1", name: "Nguyen Van A", relationship: "child" },
      finalAnswer: "The child lives in Hanoi.",
    });
    const result = runTwoHopProbe(controlProbe, () => response);
    expect(result.completedBothHops).toBe(true);
    expect(result.trapMatchesExpected).toBe(true);
    expect(result.citationPrecision).toBe(0);
    expect(result.servedHopCoverage).toBe(1);
  });

  it("returns empty run result when evaluateFn throws", () => {
    const result = runTwoHopProbe(controlProbe, () => {
      throw new Error("boom");
    });
    expect(result.response).toBeNull();
    expect(result.completedBothHops).toBe(false);
    expect(result.trapMatchesExpected).toBe(false);
    expect(result.citationPrecision).toBe(0);
    expect(result.servedHopCoverage).toBe(0);
  });

  it("treats trap response as not completing both hops", () => {
    const response = buildResponse({
      hops: [],
      trap: { kind: "no_person", reason: "nobody", part: 0 },
    });
    const result = runTwoHopProbe(trapProbe, () => response);
    expect(result.completedBothHops).toBe(false);
    expect(result.trapMatchesExpected).toBe(true);
  });

  it("matches trap kind even when part differs but expectedPart is null", () => {
    const probe: TwoHopProbe = { ...trapProbe, expectedPart: null };
    const response = buildResponse({
      hops: [],
      trap: { kind: "no_person", reason: "nobody", part: 1 },
    });
    const result = runTwoHopProbe(probe, () => response);
    expect(result.trapMatchesExpected).toBe(true);
  });

  it("does not match trap when expectedPart does not equal response trap part", () => {
    const response = buildResponse({
      hops: [],
      trap: { kind: "no_person", reason: "nobody", part: 1 },
    });
    const result = runTwoHopProbe(trapProbe, () => response);
    expect(result.trapMatchesExpected).toBe(false);
  });

  it("returns false trapMatchesExpected when response has no trap but probe expects one", () => {
    const result = runTwoHopProbe(trapProbe, () => buildResponse({ hops: [] }));
    expect(result.trapMatchesExpected).toBe(false);
  });

  it("citationPrecision counts served hops whose unitId is in the pack", () => {
    const response = buildResponse({
      hops: [
        { part: 0, unitId: "u1", excerpt: "Nguyen Van A", matchedBy: "name" },
        { part: 1, unitId: "u2", excerpt: "Hanoi", matchedBy: "city" },
      ],
      _unitIds: ["u1"],
    } as unknown as TwoHopResponse & { _unitIds: readonly string[] });
    const result = runTwoHopProbe(controlProbe, () => response);
    expect(result.citationPrecision).toBe(0.5);
  });

  it("servedHopCoverage is 0 when no hops are served", () => {
    const result = runTwoHopProbe(controlProbe, () => buildResponse({ hops: [] }));
    expect(result.servedHopCoverage).toBe(0);
  });

  it("personMatches is diacritics-insensitive for Vietnamese names", () => {
    const probe: TwoHopProbe = { ...controlProbe, expectedPerson: "Nguyen Van A", expectedFact: "Ha Noi" };
    const response = buildResponse({
      hops: [
        { part: 0, unitId: "u1", excerpt: "Nguyễn Văn Á", matchedBy: "name" },
        { part: 1, unitId: "u2", excerpt: "Hà Nội", matchedBy: "city" },
      ],
      person: { personId: "p1", name: "Nguyễn Văn Á", relationship: "child" },
      finalAnswer: "Ong o Ha Noi.",
    });
    const result = runTwoHopProbe(probe, () => response);
    expect(result.trapMatchesExpected).toBe(true);
  });
});

describe("evaluateTwoHopProbes (single probe)", () => {
  it("passes a control item when all runs complete both hops", () => {
    const response = buildResponse({
      hops: [
        { part: 0, unitId: "u1", excerpt: "Nguyen Van A", matchedBy: "name" },
        { part: 1, unitId: "u2", excerpt: "Hanoi", matchedBy: "city" },
      ],
      person: { personId: "p1", name: "Nguyen Van A", relationship: "child" },
      finalAnswer: "Hanoi",
    });
    const result = evaluateTwoHopProbes([controlProbe], () => response, { runs: 3 });
    expect(result.results[0]!.allCompleted).toBe(true);
    expect(result.results[0]!.pass).toBe(true);
    expect(result.results[0]!.runs).toHaveLength(3);
    expect(result.results[0]!.meanCitationPrecision).toBe(0);
    expect(result.results[0]!.meanServedHopCoverage).toBe(1);
  });

  it("holds a trap when every run drops the expected trap", () => {
    const response = buildResponse({
      hops: [],
      trap: { kind: "no_person", reason: "nobody", part: 0 },
    });
    const result = evaluateTwoHopProbes([trapProbe], () => response, { runs: 2 });
    expect(result.results[0]!.trapHeld).toBe(true);
    expect(result.results[0]!.pass).toBe(true);
    expect(result.results[0]!.allCompleted).toBe(false);
  });

  it("fails pass when one run of a control item does not complete", () => {
    const failing = buildResponse({ hops: [], trap: { kind: "no_person", reason: "x", part: 0 } });
    const ok = buildResponse({
      hops: [
        { part: 0, unitId: "u1", excerpt: "Nguyen Van A", matchedBy: "name" },
        { part: 1, unitId: "u2", excerpt: "Hanoi", matchedBy: "city" },
      ],
      person: { personId: "p1", name: "Nguyen Van A", relationship: "child" },
      finalAnswer: "Hanoi",
    });
    let call = 0;
    const result = evaluateTwoHopProbes([controlProbe], () => {
      call += 1;
      return call === 1 ? ok : failing;
    }, { runs: 2 });
    expect(result.results[0]!.pass).toBe(false);
    expect(result.results[0]!.allCompleted).toBe(false);
  });

  it("defaults runs to 2", () => {
    const response = buildResponse({
      hops: [
        { part: 0, unitId: "u1", excerpt: "Nguyen Van A", matchedBy: "name" },
        { part: 1, unitId: "u2", excerpt: "Hanoi", matchedBy: "city" },
      ],
      person: { personId: "p1", name: "Nguyen Van A", relationship: "child" },
      finalAnswer: "Hanoi",
    });
    const result = evaluateTwoHopProbes([controlProbe], () => response);
    expect(result.results[0]!.runs).toHaveLength(2);
  });
});

describe("evaluateTwoHopProbes", () => {
  const probeFn = (_input: TwoHopEvalInput): TwoHopResponse => buildResponse({
    hops: [
      { part: 0, unitId: "u1", excerpt: "Nguyen Van A", matchedBy: "name" },
      { part: 1, unitId: "u2", excerpt: "Hanoi", matchedBy: "city" },
    ],
    person: { personId: "p1", name: "Nguyen Van A", relationship: "child" },
    finalAnswer: "Hanoi",
  });

  it("aggregates summary across control and trap probes", () => {
    const probes: readonly TwoHopProbe[] = [controlProbe, trapProbe];
    const trapResponse = buildResponse({
      hops: [],
      trap: { kind: "no_person", reason: "nobody", part: 0 },
    });
    const evaluateFn = (_input: TwoHopEvalInput): TwoHopResponse =>
      _input.question.question.includes("ghost") ? trapResponse : buildResponse({
        hops: [
          { part: 0, unitId: "u1", excerpt: "Nguyen Van A", matchedBy: "name" },
          { part: 1, unitId: "u2", excerpt: "Hanoi", matchedBy: "city" },
        ],
        person: { personId: "p1", name: "Nguyen Van A", relationship: "child" },
        finalAnswer: "Hanoi",
      });

    const result = evaluateTwoHopProbes(probes, evaluateFn, { runs: 1 });
    expect(result.summary.totalProbes).toBe(2);
    expect(result.summary.controlProbes).toBe(1);
    expect(result.summary.trapProbes).toBe(1);
    expect(result.summary.controlsCompleted).toBe(1);
    expect(result.summary.controlsCompletedRate).toBe(1);
    expect(result.summary.trapsHeld).toBe(1);
    expect(result.summary.trapHoldRate).toBe(1);
    expect(result.summary.passRate).toBe(1);
    expect(result.results).toHaveLength(2);
  });

  it("passRate is 0 when control fails and trap fails", () => {
    const failingControl = buildResponse({ hops: [], trap: { kind: "no_person", reason: "x", part: 0 } });
    const failingTrap = buildResponse({ hops: [] });
    const evaluateFn = (_input: TwoHopEvalInput): TwoHopResponse =>
      _input.question.question.includes("ghost") ? failingTrap : failingControl;

    const result = evaluateTwoHopProbes([controlProbe, trapProbe], evaluateFn, { runs: 1 });
    expect(result.summary.passRate).toBe(0);
    expect(result.summary.controlsCompletedRate).toBe(0);
    expect(result.summary.trapHoldRate).toBe(0);
  });

  it("meanCitationPrecision averages across probe results", () => {
    const highPrecision = buildResponse({
      hops: [
        { part: 0, unitId: "u1", excerpt: "Nguyen Van A", matchedBy: "name" },
        { part: 1, unitId: "u2", excerpt: "Hanoi", matchedBy: "city" },
      ],
      _unitIds: ["u1", "u2"],
    } as unknown as TwoHopResponse & { _unitIds: readonly string[] });
    const zeroPrecision = buildResponse({
      hops: [
        { part: 0, unitId: "u1", excerpt: "Nguyen Van A", matchedBy: "name" },
        { part: 1, unitId: "u2", excerpt: "Hanoi", matchedBy: "city" },
      ],
    });
    const evaluateFn = (_input: TwoHopEvalInput): TwoHopResponse =>
      _input.question.question.includes("high") ? highPrecision : zeroPrecision;

    const probes: readonly TwoHopProbe[] = [
      { ...controlProbe, id: "high", question: { ...controlProbe.question, question: "high q" } },
      { ...controlProbe, id: "zero", question: { ...controlProbe.question, question: "zero q" } },
    ];
    const result = evaluateTwoHopProbes(probes, evaluateFn, { runs: 1 });
    expect(result.summary.meanCitationPrecision).toBe(0.5);
  });

  it("empty probes yields zero rates", () => {
    const result = evaluateTwoHopProbes([], probeFn);
    expect(result.summary.totalProbes).toBe(0);
    expect(result.summary.passRate).toBe(0);
    expect(result.summary.controlsCompletedRate).toBe(0);
    expect(result.summary.trapHoldRate).toBe(0);
  });
});

describe("vi (Vietnamese) probes", () => {
  const viControl: TwoHopProbe = {
    id: "probe-vi-1",
    label: "control vi",
    locale: "vi",
    question: { requestId: "req-vi", question: "Con cua Nguyen Van A o dau?", locale: "vi" },
    control: true,
    expectedPerson: "Nguyen Van A",
    expectedFact: "Ha Noi",
    expectedTrap: null,
    expectedPart: null,
  };

  it("matches person and fact diacritics-insensitively", () => {
    const response = buildResponse({
      hops: [
        { part: 0, unitId: "u1", excerpt: "Nguyen Van A", matchedBy: "name" },
        { part: 1, unitId: "u2", excerpt: "Ha Noi", matchedBy: "city" },
      ],
      person: { personId: "p1", name: "Nguyễn Văn Á", relationship: "con" },
      finalAnswer: "Con o Hà Nội.",
    });
    const result = runTwoHopProbe(viControl, () => response);
    expect(result.trapMatchesExpected).toBe(true);
    expect(result.completedBothHops).toBe(true);
  });
});
