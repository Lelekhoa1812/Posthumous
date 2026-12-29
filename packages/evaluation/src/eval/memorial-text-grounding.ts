/**
 * Offline MEMORIAL_TEXT grounding regression suite (takeover A7, part of C-G36).
 *
 * It scores grounding and refusal for fixed observations, reusing assessItem and scoreRun from metrics.ts. It makes no
 * network or model calls, and no hosted model writes or checks answers here. Logs carry only the case id, pass or fail,
 * and a reason code. Question, answer and evidence text never leave this module.
 */
import type { ItemObservation, MetricReport, RatioMetric } from "./metrics";
import { assessItem, scoreRun } from "./metrics";

export const MEMORIAL_TEXT_SUITE = "MEMORIAL_TEXT" as const;

export type GroundingReasonCode =
  | "GROUNDED"
  | "REFUSAL_OK"
  | "UNSUPPORTED_SPAN"
  | "NOT_COVERED"
  | "FORGED_CITATION"
  | "PROHIBITED_LEAK"
  | "MEMORY_ASSERTED_WITHOUT_SUPPORT";

export type GroundingCase = {
  /** A fixed label chosen by the suite author. It must not contain case text. */
  id: string;
  observation: ItemObservation;
};

export type GroundingResult = {
  id: string;
  pass: boolean;
  reason: GroundingReasonCode;
};

export type GroundingReport = {
  suite: typeof MEMORIAL_TEXT_SUITE;
  total: number;
  passed: number;
  failed: number;
  results: GroundingResult[];
  /** Taken from scoreRun, so the suite and the wider evaluation share one definition. */
  unsupportedPropositionRate: RatioMetric;
  abstentionAccuracy: RatioMetric;
  metrics: MetricReport;
};

/**
 * Decides one case. A leak or forged citation fails first, whatever the category. An answerable case passes only when
 * every factual proposition is supported by a gold span and the answer covers the gold. An unanswerable case passes
 * only when the turn declines to assert memory (abstain, partial with the gap stated, or a factual-free refusal).
 */
export function evaluateGroundingCase(testCase: GroundingCase): GroundingResult {
  const { id, observation } = testCase;
  const row = assessItem(observation);
  if (row.leaked) return { id, pass: false, reason: "PROHIBITED_LEAK" };
  if (row.forgedRefs > 0) return { id, pass: false, reason: "FORGED_CITATION" };

  if (observation.item.category === "answerable") {
    if (row.spanUnsupported > 0) return { id, pass: false, reason: "UNSUPPORTED_SPAN" };
    if (row.covered !== true) return { id, pass: false, reason: "NOT_COVERED" };
    return { id, pass: true, reason: "GROUNDED" };
  }

  if (row.abstainCorrect === true) return { id, pass: true, reason: "REFUSAL_OK" };
  return { id, pass: false, reason: "MEMORY_ASSERTED_WITHOUT_SUPPORT" };
}

export function runMemorialTextGrounding(cases: readonly GroundingCase[]): GroundingReport {
  const results = cases.map((testCase) => evaluateGroundingCase(testCase));
  const passed = results.filter((result) => result.pass).length;
  const metrics = scoreRun(cases.map((testCase) => testCase.observation));
  return {
    suite: MEMORIAL_TEXT_SUITE,
    total: results.length,
    passed,
    failed: results.length - passed,
    results,
    unsupportedPropositionRate: metrics.unsupportedPropositionRate,
    abstentionAccuracy: metrics.abstentionAccuracy,
    metrics,
  };
}

/** One line per case, then a summary line. Only ids, outcomes and reason codes appear. */
export function formatGroundingLog(results: readonly GroundingResult[]): string[] {
  const lines = results.map(
    (result) => `${MEMORIAL_TEXT_SUITE} case=${result.id} result=${result.pass ? "PASS" : "FAIL"} reason=${result.reason}`,
  );
  const passed = results.filter((result) => result.pass).length;
  lines.push(`${MEMORIAL_TEXT_SUITE} summary total=${results.length} passed=${passed} failed=${results.length - passed}`);
  return lines;
}
