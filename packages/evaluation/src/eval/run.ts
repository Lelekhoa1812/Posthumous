import { execFileSync } from "node:child_process";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import type { EvidenceRef } from "@posthumous/contracts";
import type { Router } from "@posthumous/router";
import type { EvalItem } from "../eval-schema";
import type { AskResult, PipelineAdapter, SuiteName } from "./adapter";
import { evaluateGates } from "./gates";
import { JUDGE_PROXY_NOTE, judgeProposition, scoreCalibration } from "./judge";
import { notMeasured, scoreRun, type ItemObservation, type ObservedRef, type ObservedUnit } from "./metrics";
import { itemFailures, writeReport, type EvalReport } from "./report";
import { loadSuite } from "./suite";

export type RunOptions = {
  suite: SuiteName;
  mode: "cassette" | "live";
  outDir: string;
  adapter: PipelineAdapter;
  mock: boolean;
  limit?: number;
  lang?: "en" | "vi";
  gitSha?: string;
  judgeRouter?: Router;
  now?: () => Date;
};

export async function runEval(options: RunOptions): Promise<{ exitCode: number; report: EvalReport }> {
  const loaded = loadSuite(options.suite);
  let items = loaded.items;
  if (options.lang) items = items.filter((item) => item.language === options.lang);
  if (options.limit != null) items = items.slice(0, options.limit);

  const prepared = await options.adapter.prepare(options.suite);
  const observations: ItemObservation[] = [];
  try {
    for (const item of items) {
      const viewer = prepared.viewers[item.viewerAudience];
      const result = await options.adapter.ask(item, viewer);
      observations.push(toObservation(item, result));
    }
    if (options.judgeRouter) await applyJudge(options.judgeRouter, observations);
  } finally {
    await options.adapter.cleanup();
  }

  const metrics = scoreRun(observations);
  const gateReport = evaluateGates(metrics);
  let calibration = notMeasured("judge did not run");
  if (options.judgeRouter) {
    try {
      calibration = await scoreCalibration(options.judgeRouter);
    } catch {
      calibration = notMeasured("judge calibration failed");
    }
  }

  const report: EvalReport = {
    suite: options.suite,
    datasetId: loaded.datasetId,
    datasetVersion: loaded.version,
    mode: options.mode,
    mock: options.mock,
    models: options.mock ? "fake adapter; no provider calls" : options.mode === "cassette" ? "cassette replay" : "live providers",
    gitSha: options.gitSha ?? readGitSha(),
    generatedAt: (options.now ?? (() => new Date()))().toISOString(),
    items: observations.length,
    metrics,
    gates: gateReport.gates,
    hardFailed: gateReport.hardFailed,
    judgeProxy: JUDGE_PROXY_NOTE,
    calibration,
    failures: itemFailures(observations, metrics.items),
  };
  writeReport(options.outDir, report);
  return { exitCode: gateReport.hardFailed ? 1 : 0, report };
}

function toObservation(item: EvalItem, result: AskResult): ItemObservation {
  const units: ObservedUnit[] = result.pack.map((unit) => ({
    unitId: unit.unitId,
    segmentId: unit.segmentId,
    assetId: unit.assetId,
    text: unit.text,
    ...(unit.file ? { file: unit.file } : {}),
    ...(unit.charStart != null ? { charStart: unit.charStart } : {}),
    ...(unit.charEnd != null ? { charEnd: unit.charEnd } : {}),
  }));
  const files = new Map(units.map((unit) => [unit.segmentId, unit.file]));
  const utterances: { text: string; kind: string }[] = [];
  const propositions: ItemObservation["propositions"] = [];
  const emittedRefs: ObservedRef[] = [];
  const envelope = result.envelope;
  if (envelope) {
    for (const utterance of envelope.utterances) {
      utterances.push({ text: utterance.text, kind: utterance.kind });
      const refs = utterance.evidence.map((ref) => toRef(ref, files));
      emittedRefs.push(...refs);
      if (utterance.kind === "DIRECT" || utterance.kind === "CORROBORATED") {
        propositions.push({ text: utterance.text, kind: utterance.kind, refs });
      }
    }
    if (envelope.originalClip) emittedRefs.push(toRef(envelope.originalClip, files));
  }
  return {
    item,
    actualOutcome: envelope?.outcome ?? "NONE",
    actualDisclosure: envelope?.disclosure ?? null,
    route: result.route,
    units,
    retrievedUnitIds: result.retrievedUnitIds,
    packUnitIds: result.pack.map((unit) => unit.unitId),
    propositions,
    emittedRefs,
    utterances,
    timings: result.timings,
  };
}

function toRef(ref: EvidenceRef, files: Map<string, string | undefined>): ObservedRef {
  return {
    segmentId: ref.segmentId,
    assetId: ref.assetId,
    ...(files.get(ref.segmentId) ? { file: files.get(ref.segmentId) } : {}),
    ...(ref.charStart != null ? { charStart: ref.charStart } : {}),
    ...(ref.charEnd != null ? { charEnd: ref.charEnd } : {}),
  };
}

async function applyJudge(router: Router, observations: ItemObservation[]): Promise<void> {
  for (const obs of observations) {
    for (const proposition of obs.propositions) {
      if (proposition.kind !== "DIRECT" && proposition.kind !== "CORROBORATED") continue;
      try {
        proposition.judge = await judgeProposition(router, {
          proposition: proposition.text,
          spans: spanQuotes(obs, proposition.refs),
        });
      } catch {
        return;
      }
    }
  }
}

function spanQuotes(obs: ItemObservation, refs: readonly ObservedRef[]): { quote: string }[] {
  const quotes: { quote: string }[] = [];
  for (const ref of refs) {
    const unit = obs.units.find((candidate) => candidate.segmentId === ref.segmentId);
    if (!unit) continue;
    if (ref.charStart != null && ref.charEnd != null && unit.charStart != null) {
      const start = ref.charStart - unit.charStart;
      const end = ref.charEnd - unit.charStart;
      if (start >= 0 && end <= unit.text.length && end > start) {
        quotes.push({ quote: unit.text.slice(start, end) });
        continue;
      }
    }
    quotes.push({ quote: unit.text });
  }
  return quotes;
}

function readGitSha(): string {
  try {
    const packageRoot = join(dirname(fileURLToPath(import.meta.url)), "../..");
    return execFileSync("git", ["rev-parse", "HEAD"], { cwd: packageRoot, encoding: "utf8" }).trim();
  } catch {
    return "unknown";
  }
}
