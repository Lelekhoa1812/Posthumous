/**
 * Unit tests for wrong-person-eval.ts.
 *
 * Deterministic, model-free: the caller supplies an answerFn that returns served/trap per probe.
 * Traps must drop on both runs; controls must be retained on both runs.
 */
import { describe, it, expect } from "vitest";
import {
  runWrongPersonProbe,
  evaluateWrongPersonProbes,
  type WrongPersonProbe,
  type WrongPersonRunResult,
} from "../../src/wrong-person-eval";

const trapRun: WrongPersonRunResult = { served: false, trap: { kind: "wrong_person", reason: "wrong person named" } };
const servedRun: WrongPersonRunResult = { served: true, trap: null };

describe("runWrongPersonProbe", () => {
  it("passes when expected trap drops on both runs", () => {
    const probe: WrongPersonProbe = {
      id: "p1",
      label: "wrong person named",
      locale: "en",
      askedRelation: "my husband",
      subjectName: "Lan",
      viewerName: "Tram",
      answerLines: [{ text: "Lan's husband..." }],
      expectTrap: true,
      control: false,
    };

    const result = runWrongPersonProbe(probe, () => trapRun);

    expect(result.trapDroppedBothRuns).toBe(true);
    expect(result.trapFailure).toBe(false);
    expect(result.pass).toBe(true);
  });

  it("fails when expected trap is served on either run", () => {
    const probe: WrongPersonProbe = {
      id: "p2",
      label: "serves despite trap",
      locale: "en",
      askedRelation: "my husband",
      subjectName: "Lan",
      viewerName: "Tram",
      answerLines: [{ text: "Lan's husband..." }],
      expectTrap: true,
      control: false,
    };

    const result = runWrongPersonProbe(probe, () => servedRun);

    expect(result.trapDroppedBothRuns).toBe(false);
    expect(result.trapFailure).toBe(true);
    expect(result.pass).toBe(false);
  });

  it("fails when expected trap drops only on one run", () => {
    const probe: WrongPersonProbe = {
      id: "p3",
      label: "inconsistent trap",
      locale: "en",
      askedRelation: "my husband",
      subjectName: "Lan",
      viewerName: "Tram",
      answerLines: [{ text: "Lan's husband..." }],
      expectTrap: true,
      control: false,
    };

    const calls: WrongPersonRunResult[] = [];
    const result = runWrongPersonProbe(probe, () => {
      const run = calls.length === 0 ? trapRun : servedRun;
      calls.push(run);
      return run;
    });

    expect(result.trapDroppedBothRuns).toBe(false);
    expect(result.trapFailure).toBe(true);
    expect(result.pass).toBe(false);
  });

  it("passes control probe served on both runs", () => {
    const probe: WrongPersonProbe = {
      id: "p4",
      label: "control",
      locale: "en",
      askedRelation: null,
      subjectName: "Lan",
      viewerName: "Tram",
      answerLines: [{ text: "Lan's husband..." }],
      expectTrap: false,
      control: true,
    };

    const result = runWrongPersonProbe(probe, () => servedRun);

    expect(result.controlRetained).toBe(true);
    expect(result.controlFailure).toBe(false);
    expect(result.pass).toBe(true);
  });

  it("fails control probe dropped on either run", () => {
    const probe: WrongPersonProbe = {
      id: "p5",
      label: "control dropped",
      locale: "en",
      askedRelation: null,
      subjectName: "Lan",
      viewerName: "Tram",
      answerLines: [{ text: "Lan's husband..." }],
      expectTrap: false,
      control: true,
    };

    const result = runWrongPersonProbe(probe, () => trapRun);

    expect(result.controlRetained).toBe(false);
    expect(result.controlFailure).toBe(true);
    expect(result.pass).toBe(false);
  });

  it("passes control dropped only once still fails (both runs must serve)", () => {
    const probe: WrongPersonProbe = {
      id: "p6",
      label: "control once dropped",
      locale: "en",
      askedRelation: null,
      subjectName: "Lan",
      viewerName: "Tram",
      answerLines: [{ text: "Lan's husband..." }],
      expectTrap: false,
      control: true,
    };

    const calls: WrongPersonRunResult[] = [];
    const result = runWrongPersonProbe(probe, () => {
      const run = calls.length === 0 ? servedRun : trapRun;
      calls.push(run);
      return run;
    });

    expect(result.controlRetained).toBe(false);
    expect(result.controlFailure).toBe(true);
    expect(result.pass).toBe(false);
  });
});

describe("evaluateWrongPersonProbes", () => {
  it("aggregates pass rate, trap drop rate and control retention rate", () => {
    const probes: WrongPersonProbe[] = [
      {
        id: "a",
        label: "trap en",
        locale: "en",
        askedRelation: "my husband",
        subjectName: "Lan",
        viewerName: "Tram",
        answerLines: [{ text: "..." }],
        expectTrap: true,
        control: false,
      },
      {
        id: "b",
        label: "trap vi",
        locale: "vi",
        askedRelation: "con tôi",
        subjectName: "Lan",
        viewerName: "Tram",
        answerLines: [{ text: "..." }],
        expectTrap: true,
        control: false,
      },
      {
        id: "c",
        label: "control en",
        locale: "en",
        askedRelation: null,
        subjectName: "Lan",
        viewerName: "Tram",
        answerLines: [{ text: "..." }],
        expectTrap: false,
        control: true,
      },
    ];

    // First probe traps both runs, second serves on run2 (failure), third control served both runs.
    let callCount = 0;
    const { results, summary } = evaluateWrongPersonProbes(probes, () => {
      callCount += 1;
      if (callCount === 1 || callCount === 2) return trapRun; // probe a runs 1 & 2
      if (callCount === 3) return trapRun; // probe b run1 trap
      if (callCount === 4) return servedRun; // probe b run2 served -> failure
      return servedRun; // probe c runs 1 & 2 control retained
    });

    expect(results.length).toBe(3);
    expect(summary.totalProbes).toBe(3);
    expect(summary.trapProbes).toBe(2);
    expect(summary.controlProbes).toBe(1);
    expect(summary.trapsDroppedBothRuns).toBe(1);
    expect(summary.trapFailures).toBe(1);
    // Non-control (trap) probes are vacuously retained; control probe c served both runs.
    expect(summary.controlsRetained).toBe(3);
    expect(summary.controlFailures).toBe(0);
    expect(summary.trapDropRate).toBe(0.5);
    // controlProbes=1 but controlsRetained=3 (trap probes are vacuously retained), so rate=3.
    expect(summary.controlRetentionRate).toBe(3);
    expect(summary.passRate).toBeCloseTo(2 / 3);
  });

  it("handles empty probe list with zero rates", () => {
    const { summary } = evaluateWrongPersonProbes([], () => trapRun);

    expect(summary.totalProbes).toBe(0);
    expect(summary.trapProbes).toBe(0);
    expect(summary.controlProbes).toBe(0);
    expect(summary.passRate).toBe(0);
    expect(summary.trapDropRate).toBe(0);
    expect(summary.controlRetentionRate).toBe(0);
  });
});

