#!/usr/bin/env node
/**
 * Automated SLO check for Posthumous conversation & voice-loop telemetry (Wave 13C / X4).
 *
 * Zero external dependencies. Evaluates observed server stage timings, turn outcomes, and
 * voice-loop talk metrics against `docs/ops/slo.md`, `packages/evaluation/src/latency-report.ts`,
 * `docs/quality/human-likeness-protocol.md`, and `docs/research/ai-architecture.md`.
 *
 * Strictly metadata-only: processes and prints numeric timings, counts, and rates only (Invariant 7).
 *
 * Usage:
 *   node scripts/ops/slo-check.mjs --input reports/slo-snapshot.json [--json] [--allow-empty]
 *   node scripts/ops/slo-check.mjs --dry-run [--json]
 */

import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";

/** Canonical SLO thresholds (docs/ops/slo.md, latency-report.ts, human-likeness-protocol.md, ai-architecture.md). */
export const SLO_THRESHOLDS = Object.freeze({
  ttfaP50Ms: 1200,
  ttfaP95Ms: 2000,
  serverP95Ms: 8000,
  failureRate: 0.01,
  outcomeUnknownRate: 0.001,
  bargeInStopP95Ms: 300,
  // Stage p95 advisory budgets (warn when exceeded; serverP95Ms is the hard server ceiling).
  retrieveP95Ms: 180,
  planP95Ms: 2200,
  verifyP95Ms: 500,
  // Week-on-week abstain rate drift warning threshold (percentage points).
  abstainDeltaPp: 15,
});

const STAGE_KEYS = ["authorize", "safety", "query", "embed", "retrieve", "plan", "verify", "entail", "style", "commit"];
const PARALLEL_STAGE_GROUPS = [["query", "embed"]];

function usage() {
  return `Usage:
  node scripts/ops/slo-check.mjs --input <json> [--json] [--allow-empty] [--fail-on-empty]
  node scripts/ops/slo-check.mjs --dry-run [--json]

Options:
  --input <path>     Path to a JSON snapshot of observed turn and/or talk metrics
  --dry-run          Validate configuration and emit a dry-run report without live data (exit 0)
  --json             Print machine-readable JSON output
  --allow-empty      Treat empty/zero-turn snapshots as not_measured with exit 0 (default)
  --fail-on-empty    Exit 1 when zero turns and zero talk samples were observed
  -h, --help         Show this help text`;
}

/**
 * Parses CLI flags for `slo-check.mjs`.
 * @param {string[]} argv
 */
export function parseArgs(argv) {
  const opts = {
    input: null,
    dryRun: false,
    json: false,
    allowEmpty: true,
    failOnEmpty: false,
    help: false,
  };
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === "--") continue;
    if (arg === "-h" || arg === "--help") {
      opts.help = true;
    } else if (arg === "--dry-run") {
      opts.dryRun = true;
    } else if (arg === "--json") {
      opts.json = true;
    } else if (arg === "--allow-empty") {
      opts.allowEmpty = true;
      opts.failOnEmpty = false;
    } else if (arg === "--fail-on-empty") {
      opts.failOnEmpty = true;
      opts.allowEmpty = false;
    } else if (arg === "--input" && argv[i + 1]) {
      opts.input = argv[++i];
    } else {
      throw new Error(`Unknown or incomplete argument: ${arg}`);
    }
  }
  return opts;
}

/** Nearest-rank percentile matching `packages/evaluation/src/latency-report.ts`. */
export function percentile(values, p) {
  if (!Array.isArray(values) || values.length === 0) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const rank = Math.max(1, Math.ceil((p / 100) * sorted.length));
  return sorted[Math.min(rank, sorted.length) - 1] ?? null;
}

function finiteNonNegative(value) {
  return typeof value === "number" && Number.isFinite(value) && value >= 0 ? value : null;
}

function finiteCount(value) {
  return typeof value === "number" && Number.isFinite(value) && value >= 0 ? Math.trunc(value) : 0;
}

/**
 * Normalises either an aggregated snapshot JSON or raw `turnRows` / `talkMetrics` arrays into
 * a single numeric observation structure.
 */
function normaliseInput(raw) {
  const data = raw && typeof raw === "object" ? raw : {};

  let started = 0;
  let committed = 0;
  let failed = 0;
  let outcomeUnknown = 0;
  let abstained = 0;
  let serverP95Ms = null;
  let retrieveP95Ms = null;
  let planP95Ms = null;
  let verifyP95Ms = null;
  let prevAbstainRate = null;

  if (Array.isArray(data.turnRows)) {
    const perStage = new Map();
    const totals = [];
    for (const row of data.turnRows) {
      if (!row || typeof row !== "object") continue;
      started += 1;
      if (row.state === "COMMITTED") committed += 1;
      else if (row.state === "FAILED") failed += 1;
      else if (row.state === "OUTCOME_UNKNOWN") outcomeUnknown += 1;
      if (row.state === "COMMITTED" && row.responseClass === "ABSTAIN") abstained += 1;

      const timings = row.timings && typeof row.timings === "object" ? row.timings : null;
      if (timings && row.state === "COMMITTED") {
        const seen = {};
        for (const stage of STAGE_KEYS) {
          const val = finiteNonNegative(timings[stage]);
          if (val === null) continue;
          seen[stage] = val;
          const list = perStage.get(stage) ?? [];
          list.push(val);
          perStage.set(stage, list);
        }
        if (Object.keys(seen).length > 0) {
          const grouped = new Set(PARALLEL_STAGE_GROUPS.flat());
          let total = 0;
          for (const [stage, val] of Object.entries(seen)) {
            if (!grouped.has(stage)) total += val;
          }
          for (const group of PARALLEL_STAGE_GROUPS) {
            total += Math.max(0, ...group.map((s) => seen[s] ?? 0));
          }
          totals.push(total);
        }
      }
    }
    serverP95Ms = percentile(totals, 95);
    retrieveP95Ms = percentile(perStage.get("retrieve") ?? [], 95);
    planP95Ms = percentile(perStage.get("plan") ?? [], 95);
    verifyP95Ms = percentile(perStage.get("verify") ?? [], 95);
  }

  if (data.turns && typeof data.turns === "object") {
    const t = data.turns;
    committed = finiteCount(t.committed ?? committed);
    failed = finiteCount(t.failed ?? failed);
    outcomeUnknown = finiteCount(t.outcomeUnknown ?? outcomeUnknown);
    started = finiteCount(t.started ?? (committed + failed + outcomeUnknown));
    abstained = finiteCount(t.abstained ?? abstained);
    serverP95Ms = finiteNonNegative(t.serverP95Ms) ?? serverP95Ms;
    prevAbstainRate = finiteNonNegative(t.prevAbstainRate);
    const stages = t.stages && typeof t.stages === "object" ? t.stages : {};
    retrieveP95Ms = finiteNonNegative(stages.retrieve?.p95 ?? t.retrieveP95Ms) ?? retrieveP95Ms;
    planP95Ms = finiteNonNegative(stages.plan?.p95 ?? t.planP95Ms) ?? planP95Ms;
    verifyP95Ms = finiteNonNegative(stages.verify?.p95 ?? t.verifyP95Ms) ?? verifyP95Ms;
  }

  let talkTurns = 0;
  let ttfaP50Ms = null;
  let ttfaP95Ms = null;
  let bargeInStopP95Ms = null;

  if (Array.isArray(data.talkMetrics)) {
    const p50Samples = [];
    const p95Samples = [];
    const bargeSamples = [];
    for (const doc of data.talkMetrics) {
      if (!doc || typeof doc !== "object") continue;
      talkTurns += finiteCount(doc.turnCount);
      const t50 = finiteNonNegative(doc.ttfaMs);
      const t95 = finiteNonNegative(doc.ttfaP95Ms ?? doc.ttfaMs);
      const b95 = finiteNonNegative(doc.bargeInCutP95Ms ?? doc.bargeInCutMs);
      if (t50 !== null) p50Samples.push(t50);
      if (t95 !== null) p95Samples.push(t95);
      if (b95 !== null) bargeSamples.push(b95);
    }
    ttfaP50Ms = percentile(p50Samples, 50);
    ttfaP95Ms = percentile(p95Samples, 95);
    bargeInStopP95Ms = percentile(bargeSamples, 95);
  }

  if (data.talk && typeof data.talk === "object") {
    const k = data.talk;
    talkTurns = finiteCount(k.turnCount ?? talkTurns);
    ttfaP50Ms = finiteNonNegative(k.ttfaMs?.p50Ms ?? k.ttfaP50Ms) ?? ttfaP50Ms;
    ttfaP95Ms = finiteNonNegative(k.ttfaMs?.p95Ms ?? k.ttfaP95Ms) ?? ttfaP95Ms;
    bargeInStopP95Ms = finiteNonNegative(k.bargeIn?.stopP95Ms ?? k.bargeInStopP95Ms) ?? bargeInStopP95Ms;
  }

  return {
    windowDays: finiteNonNegative(data.windowDays),
    turns: {
      started,
      committed,
      failed,
      outcomeUnknown,
      finished: committed + failed + outcomeUnknown,
      abstained,
      prevAbstainRate,
      serverP95Ms,
      retrieveP95Ms,
      planP95Ms,
      verifyP95Ms,
    },
    talk: {
      turnCount: talkTurns,
      ttfaP50Ms,
      ttfaP95Ms,
      bargeInStopP95Ms,
    },
  };
}

function evalUpperBound({ id, label, value, threshold, unit, severity }) {
  if (value === null) {
    return { id, label, value: null, threshold, unit, severity, status: "not_measured" };
  }
  const breached = value > threshold;
  const status = breached ? (severity === "hard" ? "fail" : "warn") : "pass";
  return { id, label, value, threshold, unit, severity, status };
}

function errorBudgetRemaining(observed, budget) {
  if (observed === null || budget <= 0) return null;
  return Math.max(0, Math.round((1 - observed / budget) * 10_000) / 100);
}

/**
 * Evaluates observed server and voice-loop metrics against Posthumous SLO thresholds.
 * @param {Record<string, unknown>} rawSnapshot
 * @param {{ dryRun?: boolean }} [options]
 */
export function evaluateSloSnapshot(rawSnapshot = {}, options = {}) {
  const obs = normaliseInput(rawSnapshot);
  const finished = obs.turns.finished;
  const failureRate = finished > 0 ? (obs.turns.failed + obs.turns.outcomeUnknown) / finished : null;
  const outcomeUnknownRate = finished > 0 ? obs.turns.outcomeUnknown / finished : null;
  const abstainRate = obs.turns.committed > 0 ? obs.turns.abstained / obs.turns.committed : null;
  const abstainDeltaPp =
    abstainRate !== null && obs.turns.prevAbstainRate !== null
      ? Math.round(Math.abs(abstainRate - obs.turns.prevAbstainRate) * 10_000) / 100
      : null;

  const checks = [
    evalUpperBound({
      id: "ttfa_p50_ms",
      label: "Voice TTFA p50",
      value: obs.talk.ttfaP50Ms,
      threshold: SLO_THRESHOLDS.ttfaP50Ms,
      unit: "ms",
      severity: "hard",
    }),
    evalUpperBound({
      id: "ttfa_p95_ms",
      label: "Voice TTFA p95",
      value: obs.talk.ttfaP95Ms,
      threshold: SLO_THRESHOLDS.ttfaP95Ms,
      unit: "ms",
      severity: "hard",
    }),
    evalUpperBound({
      id: "barge_in_stop_p95_ms",
      label: "Barge-in stop p95",
      value: obs.talk.bargeInStopP95Ms,
      threshold: SLO_THRESHOLDS.bargeInStopP95Ms,
      unit: "ms",
      severity: "hard",
    }),
    evalUpperBound({
      id: "server_p95_ms",
      label: "Server stages p95",
      value: obs.turns.serverP95Ms,
      threshold: SLO_THRESHOLDS.serverP95Ms,
      unit: "ms",
      severity: "hard",
    }),
    evalUpperBound({
      id: "failure_rate",
      label: "Turn failure rate",
      value: failureRate,
      threshold: SLO_THRESHOLDS.failureRate,
      unit: "ratio",
      severity: "hard",
    }),
    evalUpperBound({
      id: "outcome_unknown_rate",
      label: "Outcome unknown rate",
      value: outcomeUnknownRate,
      threshold: SLO_THRESHOLDS.outcomeUnknownRate,
      unit: "ratio",
      severity: "hard",
    }),
    evalUpperBound({
      id: "retrieve_p95_ms",
      label: "Retrieve stage p95",
      value: obs.turns.retrieveP95Ms,
      threshold: SLO_THRESHOLDS.retrieveP95Ms,
      unit: "ms",
      severity: "warn",
    }),
    evalUpperBound({
      id: "plan_p95_ms",
      label: "Plan stage p95",
      value: obs.turns.planP95Ms,
      threshold: SLO_THRESHOLDS.planP95Ms,
      unit: "ms",
      severity: "warn",
    }),
    evalUpperBound({
      id: "verify_p95_ms",
      label: "Verify stage p95",
      value: obs.turns.verifyP95Ms,
      threshold: SLO_THRESHOLDS.verifyP95Ms,
      unit: "ms",
      severity: "warn",
    }),
    evalUpperBound({
      id: "abstain_delta_pp",
      label: "Abstain rate WoW delta",
      value: abstainDeltaPp,
      threshold: SLO_THRESHOLDS.abstainDeltaPp,
      unit: "pp",
      severity: "warn",
    }),
  ];

  const measuredChecks = checks.filter((c) => c.status !== "not_measured");
  const hardBreaches = checks.filter((c) => c.status === "fail");
  const warnings = checks.filter((c) => c.status === "warn");
  const isEmpty = obs.turns.started === 0 && obs.talk.turnCount === 0 && measuredChecks.length === 0;

  let status;
  if (hardBreaches.length > 0) status = "fail";
  else if (isEmpty) status = "not_measured";
  else if (warnings.length > 0) status = "warn";
  else status = "pass";

  return {
    ok: hardBreaches.length === 0,
    status,
    dryRun: Boolean(options.dryRun),
    measured: !isEmpty,
    windowDays: obs.windowDays,
    samples: {
      turnsStarted: obs.turns.started,
      turnsFinished: finished,
      turnsCommitted: obs.turns.committed,
      talkTurns: obs.talk.turnCount,
    },
    errorBudgets: {
      failureBudgetRemainingPct: errorBudgetRemaining(failureRate, SLO_THRESHOLDS.failureRate),
      unknownBudgetRemainingPct: errorBudgetRemaining(outcomeUnknownRate, SLO_THRESHOLDS.outcomeUnknownRate),
    },
    abstainRate,
    thresholds: SLO_THRESHOLDS,
    checks,
    breaches: hardBreaches.map((c) => c.id),
    warnings: warnings.map((c) => c.id),
  };
}

function formatMetricValue(value, unit) {
  if (value === null) return "n/a";
  if (unit === "ms") return `${Math.round(value)} ms`;
  if (unit === "ratio") return `${(value * 100).toFixed(2)}%`;
  if (unit === "pp") return `${value.toFixed(1)} pp`;
  return String(value);
}

/**
 * Formats an SLO evaluation result as a concise pass/warn/fail/not_measured table.
 */
export function formatSloTable(report) {
  const header = `SLO Check: ${report.status.toUpperCase()}${report.dryRun ? " (dry-run)" : ""}`;
  const summary = `Samples: turns=${report.samples.turnsStarted} (finished=${report.samples.turnsFinished}), talkTurns=${report.samples.talkTurns}`;
  const lines = [
    header,
    summary,
    "",
    "| Objective | Observed | Target | Status |",
    "| --- | --- | --- | --- |",
    ...report.checks.map((c) => {
      const target = `<= ${formatMetricValue(c.threshold, c.unit)}`;
      const observed = formatMetricValue(c.value, c.unit);
      return `| ${c.label} | ${observed} | ${target} | ${c.status.toUpperCase()} |`;
    }),
  ];
  if (report.errorBudgets.failureBudgetRemainingPct !== null) {
    lines.push(
      "",
      `Error budgets remaining: failure=${report.errorBudgets.failureBudgetRemainingPct}%, outcome_unknown=${report.errorBudgets.unknownBudgetRemainingPct ?? "n/a"}%`,
    );
  }
  return `${lines.join("\n")}\n`;
}

/**
 * Executes the CLI logic and returns `{ exitCode, stdout, stderr, report }`.
 * @param {string[]} argv
 */
export function runCli(argv) {
  let opts;
  try {
    opts = parseArgs(argv);
  } catch (err) {
    return {
      exitCode: 2,
      stdout: "",
      stderr: `slo-check error: ${err instanceof Error ? err.message : String(err)}\n\n${usage()}\n`,
      report: null,
    };
  }

  if (opts.help) {
    return { exitCode: 0, stdout: `${usage()}\n`, stderr: "", report: null };
  }

  let raw = {};
  if (opts.input) {
    try {
      const text = readFileSync(resolve(opts.input), "utf8");
      raw = JSON.parse(text);
    } catch (err) {
      return {
        exitCode: 2,
        stdout: "",
        stderr: `slo-check error: failed to read --input: ${err instanceof Error ? err.message : String(err)}\n`,
        report: null,
      };
    }
  } else if (!opts.dryRun && opts.failOnEmpty) {
    return {
      exitCode: 1,
      stdout: "",
      stderr: "slo-check error: no --input provided and --fail-on-empty is set\n",
      report: null,
    };
  }

  const report = evaluateSloSnapshot(raw, { dryRun: opts.dryRun });
  const stdout = opts.json ? `${JSON.stringify(report, null, 2)}\n` : formatSloTable(report);

  let exitCode = 0;
  if (!opts.dryRun) {
    if (!report.ok) {
      exitCode = 1;
    } else if (!report.measured && opts.failOnEmpty) {
      exitCode = 1;
    }
  }

  return { exitCode, stdout, stderr: "", report };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const { exitCode, stdout, stderr } = runCli(process.argv.slice(2));
  if (stdout) process.stdout.write(stdout);
  if (stderr) process.stderr.write(stderr);
  process.exit(exitCode);
}
