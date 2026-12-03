import { describe, expect, it } from "vitest";
import { checkSlos, percentile, renderOutcomes, renderSummary, summariseOutcomes, summariseStages } from "../../src/latency-report";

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

  it("checks service levels from outcomes and latency, codes only", () => {
    const latency = summariseStages([
      { timings: { plan: 1000 }, responseClass: "ANSWER" },
      { timings: { plan: 9000 }, responseClass: "ABSTAIN" },
    ]);
    const outcomes = summariseOutcomes([
      { state: "COMMITTED", errorCode: null },
      { state: "COMMITTED", errorCode: null },
      { state: "FAILED", errorCode: "provider_timeout" },
      { state: "CANCELLED", errorCode: null },
    ]);
    const checks = checkSlos(latency, outcomes);
    expect(checks.find((c) => c.name === "failure rate")).toMatchObject({ value: 1 / 3, ok: false });
    expect(checks.find((c) => c.name === "server p95 ms")).toMatchObject({ value: 9000, ok: false });
    expect(checks.find((c) => c.name === "abstain rate")).toMatchObject({ value: 0.5, ok: null });
    const text = renderOutcomes(outcomes, checks);
    expect(text).toContain("Error codes: provider_timeout 1.");
    expect(text).toContain("| failure rate | 0.3333 | ≤ 0.01 | NO |");
  });
});
