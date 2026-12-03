import { describe, expect, it } from "vitest";
import { percentile, renderSummary, summariseStages } from "../../src/latency-report";

describe("server stage latency report", () => {
  it("uses nearest-rank percentiles", () => {
    expect(percentile([], 50)).toBeNull();
    expect(percentile([5], 95)).toBe(5);
    const hundred = Array.from({ length: 100 }, (_, i) => i + 1);
    expect(percentile(hundred, 50)).toBe(50);
    expect(percentile(hundred, 95)).toBe(95);
  });

  it("summarises stages a turn ran, skips absent or bad values, and totals per turn", () => {
    const summary = summariseStages([
      { timings: { safety: 10, retrieve: 100, plan: 900 }, responseClass: "ANSWER" },
      { timings: { safety: 20, retrieve: 300 }, responseClass: "ABSTAIN" },
      { timings: { safety: "x", plan: -1, mystery: 5 }, responseClass: null },
    ]);
    expect(summary.turns).toBe(3);
    expect(summary.byClass).toEqual({ ANSWER: 1, ABSTAIN: 1, UNKNOWN: 1 });
    expect(summary.stages.map((s) => [s.stage, s.n])).toEqual([
      ["safety", 2],
      ["retrieve", 2],
      ["plan", 1],
    ]);
    expect(summary.total).toMatchObject({ n: 2, p50: 320, max: 1010 });
  });

  it("counts query and embed once, as the longer of the two", () => {
    const summary = summariseStages([{ timings: { safety: 5, query: 300, embed: 200, plan: 1000 }, responseClass: "ANSWER" }]);
    expect(summary.total?.p50).toBe(1305);
  });

  it("renders a numbers-only table", () => {
    const text = renderSummary(summariseStages([{ timings: { plan: 1234.4 }, responseClass: "ANSWER" }]), "test");
    expect(text).toContain("| plan | 1 | 1234 | 1234 | 1234 |");
    expect(text).toContain("Committed turns: 1 (ANSWER 1)");
  });
});
