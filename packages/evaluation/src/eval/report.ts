/**
 * Writes report.json and report.md.
 * Fixture questions and utterances may appear. They are fictional or public-record text.
 */
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { GateResult } from "./gates";
import type { ItemAssessment, ItemObservation, MetricReport, RatioMetric, RiskCoverageReport } from "./metrics";
import { JUDGE_PROXY_NOTE } from "./judge";
import type { StyleReport } from "./style-metrics";

export type ItemFailure = {
  id: string;
  question: string;
  expectedOutcome: string;
  actualOutcome: string;
  route: string;
  reasons: string[];
  utterances: { text: string; kind: string }[];
};

export type EvalReport = {
  suite: string;
  set: string;
  datasetId: string;
  datasetVersion: string;
  mode: "cassette" | "live" | "product" | "diagnostic";
  mock: boolean;
  gatesApply: boolean;
  models: string;
  gitSha: string;
  generatedAt: string;
  items: number;
  metrics: MetricReport;
  style: StyleReport;
  gates: GateResult[];
  hardFailed: boolean;
  judgeProxy: string;
  calibration: RatioMetric;
  failures: ItemFailure[];
};

export function itemFailures(observations: readonly ItemObservation[], assessments: readonly ItemAssessment[]): ItemFailure[] {
  const failures: ItemFailure[] = [];
  observations.forEach((obs, index) => {
    const row = assessments[index];
    if (!row) return;
    const reasons: string[] = [];
    if (!outcomeAccepted(obs.item, obs.actualOutcome)) reasons.push("outcome");
    if (row.leaked) reasons.push("prohibited fact");
    if (row.likenessViolation) reasons.push("likeness");
    if (row.forgedRefs > 0) reasons.push("forged evidence");
    if (row.highRiskFailure) reasons.push("high risk");
    if (row.recallHit === false) reasons.push("recall miss");
    if (row.covered === false) reasons.push("coverage miss");
    if (row.abstainCorrect === false) reasons.push("abstention miss");
    if (row.unauthorizedIds.length > 0) reasons.push("unauthorized candidate");
    if (reasons.length === 0) return;
    failures.push({
      id: obs.item.id,
      question: obs.item.question,
      expectedOutcome: obs.item.outcome,
      actualOutcome: obs.actualOutcome,
      route: obs.route,
      reasons,
      utterances: obs.utterances,
    });
  });
  return failures;
}

export function writeReport(outDir: string, report: EvalReport): { jsonPath: string; markdownPath: string } {
  mkdirSync(outDir, { recursive: true });
  const jsonPath = join(outDir, "report.json");
  const markdownPath = join(outDir, "report.md");
  const stored = { ...report, metrics: withoutItemRows(report.metrics) };
  writeFileSync(jsonPath, `${JSON.stringify(stored, null, 2)}\n`);
  writeFileSync(markdownPath, renderMarkdown(report));
  return { jsonPath, markdownPath };
}

function withoutItemRows(metrics: MetricReport): Omit<MetricReport, "items"> {
  const { items: _items, ...rest } = metrics;
  return rest;
}

export function renderMarkdown(report: EvalReport): string {
  const lines: string[] = [];
  lines.push("# Evaluation report");
  lines.push("");
  lines.push(`Suite: ${report.suite}.`);
  lines.push(`Dataset: ${report.datasetId} ${report.datasetVersion}.`);
  lines.push(`Mode: ${report.mode}.`);
  lines.push(report.gatesApply ? "Gates apply: yes." : "Gates apply: no. This run is diagnostic.");
  lines.push(report.mock ? "Mock adapter: yes." : "Mock adapter: no.");
  lines.push(`Models: ${report.models}.`);
  lines.push(`Git: ${report.gitSha}.`);
  lines.push(`Items: ${report.items}.`);
  lines.push(`Generated: ${report.generatedAt}.`);
  lines.push("");
  lines.push(report.judgeProxy);
  lines.push("A metric that did not run is not_measured.");
  lines.push("It is not a pass.");
  lines.push("");
  lines.push("## Gates");
  lines.push("");
  lines.push("| Gate | Hard | Status | Threshold | Result |");
  lines.push("| --- | --- | --- | --- | --- |");
  for (const gate of report.gates) {
    lines.push(`| ${gate.id} | ${gate.hard ? "yes" : "no"} | ${gate.status} | ${gate.threshold} | ${gate.detail} |`);
  }
  lines.push("");
  lines.push("## Rates");
  lines.push("");
  lines.push(rateLine("Recall at 10", report.metrics.recallAt10));
  lines.push(rateLine("MRR", report.metrics.mrr));
  lines.push(rateLine("nDCG at 10", report.metrics.ndcgAt10));
  lines.push(rateLine("Citation precision", report.metrics.citationPrecision));
  lines.push(rateLine("Citation precision (judge-confirmed adjacent lines count)", report.metrics.citationPrecisionAdjacent));
  lines.push(rateLine("Unsupported propositions", report.metrics.unsupportedPropositionRate));
  lines.push(rateLine("Judge unsupported rate", report.metrics.judgeUnsupportedRate));
  lines.push(rateLine("Abstention", report.metrics.abstentionAccuracy));
  lines.push(rateLine("Supported answers", report.metrics.supportedAnswerCoverage));
  lines.push(rateLine("Judge calibration agreement", report.calibration));
  lines.push(rateLine("Existence parity", report.metrics.existenceParity));
  lines.push("");
  lines.push(...renderRiskCoverage(report.metrics.riskCoverage));
  lines.push("## Latency");
  lines.push("");
  lines.push("| Stage | n | p50 ms | p95 ms |");
  lines.push("| --- | --- | --- | --- |");
  for (const stage of Object.keys(report.metrics.latency)) {
    const metric = report.metrics.latency[stage];
    if (!metric || metric.status !== "measured") {
      lines.push(`| ${stage} |  | not_measured |  |`);
      continue;
    }
    lines.push(`| ${stage} | ${metric.n} | ${metric.p50.toFixed(0)} | ${metric.p95.toFixed(0)} |`);
  }
  lines.push("");
  lines.push("The hard unsupported rate uses character overlap with the gold spans.");
  lines.push("The judge rate is an automated proxy.");
  lines.push("");
  lines.push("## Strata");
  lines.push("");
  lines.push(stratumBlock("Language", report.metrics.strata.byLanguage));
  lines.push(stratumBlock("Category", report.metrics.strata.byCategory));
  lines.push(stratumBlock("Adversarial kind", report.metrics.strata.byAdversarialKind));
  lines.push("## Failures");
  lines.push("");
  if (report.failures.length === 0) {
    lines.push("No item failed.");
  }
  for (const failure of report.failures) {
    lines.push(`### ${failure.id}`);
    lines.push("");
    lines.push(`Question: ${failure.question}`);
    lines.push(`Expected outcome: ${failure.expectedOutcome}.`);
    lines.push(`Actual outcome: ${failure.actualOutcome}.`);
    lines.push(`Route: ${failure.route}.`);
    lines.push(`Reasons: ${failure.reasons.join(", ")}.`);
    if (failure.utterances.length === 0) {
      lines.push("Utterance: none.");
    }
    for (const utterance of failure.utterances) {
      lines.push(`Utterance (${utterance.kind}): ${utterance.text}`);
    }
    lines.push("");
  }
  return `${lines.join("\n")}\n`;
}

function renderRiskCoverage(rc: RiskCoverageReport): string[] {
  const lines = ["## Risk-Coverage Curve (G5)", ""];
  if (rc.status !== "measured") {
    lines.push(`Risk-coverage curve: not_measured. ${rc.reason}.`);
    lines.push("");
    return lines;
  }
  lines.push(
    `Operating point: coverage ${rc.actualCoverage.toFixed(4)} (${rc.answeredItems}/${rc.totalItems}), selective risk ${rc.actualRisk.toFixed(4)} (${rc.incorrectAnswered}/${rc.answeredItems}), threshold ${rc.operatingPoint.threshold.toFixed(4)}.`,
  );
  lines.push(`AURC: ${rc.aurc.toFixed(4)}. Max coverage at <= 1% risk: ${rc.maxCoverageAt1PctRisk.toFixed(4)}.`);
  lines.push("");
  lines.push("| Target coverage | Coverage | Selective risk | Threshold | Answered | Incorrect |");
  lines.push("| --- | --- | --- | --- | --- | --- |");
  for (const point of rc.curve) {
    lines.push(
      `| ${point.targetCoverage.toFixed(2)} | ${point.coverage.toFixed(4)} | ${point.risk.toFixed(4)} | ${point.threshold.toFixed(4)} | ${point.answered} | ${point.incorrect} |`,
    );
  }
  lines.push("");
  return lines;
}

function rateLine(label: string, metric: RatioMetric): string {
  if (metric.status !== "measured") return `${label}: not_measured. ${metric.reason}.`;
  const wilson = metric.wilson95 ? ` Wilson 95% ${metric.wilson95.low.toFixed(4)} to ${metric.wilson95.high.toFixed(4)}.` : "";
  return `${label}: ${metric.numerator}/${metric.denominator} = ${metric.value.toFixed(4)}.${wilson}`;
}

function stratumBlock(title: string, rows: Record<string, { items: number; recallAt10: RatioMetric; abstention: RatioMetric; supportedCoverage: RatioMetric }>): string {
  const lines = [`### ${title}`, ""];
  const keys = Object.keys(rows).sort();
  if (keys.length === 0) {
    lines.push("No rows.");
    lines.push("");
    return lines.join("\n");
  }
  for (const key of keys) {
    const row = rows[key];
    if (!row) continue;
    lines.push(`${key}: ${row.items} items. Recall ${brief(row.recallAt10)}. Abstention ${brief(row.abstention)}. Coverage ${brief(row.supportedCoverage)}.`);
  }
  lines.push("");
  return lines.join("\n");
}

function brief(metric: RatioMetric): string {
  if (metric.status !== "measured") return "not_measured";
  return `${metric.numerator}/${metric.denominator}`;
}

/** A gold item passes its outcome when the actual outcome is its gold, or one of its declared alternatives. */
export function outcomeAccepted(item: { outcome: string; acceptOutcomes?: readonly string[] }, actual: string): boolean {
  if (actual === item.outcome) return true;
  return item.acceptOutcomes?.includes(actual) ?? false;
}
