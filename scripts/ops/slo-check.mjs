#!/usr/bin/env node
/**
 * Automated SLO check for Posthumous conversation & voice-loop telemetry (Wave 13C / 15D / X4).
 *
 * Evaluates observed server stage timings, turn outcomes, and voice-loop talk metrics against
 * `docs/ops/slo.md`, `packages/evaluation/src/latency-report.ts`,
 * `docs/quality/human-likeness-protocol.md`, and `docs/research/ai-architecture.md`.
 *
 * Zero external dependencies in `--input` and `--dry-run` modes.
 * In `--live` operator mode, lazily loads `pg` (and optionally `mongodb`) to read strictly
 * non-content aggregate metadata from Postgres `public.turns` and MongoDB `talk_metrics`.
 *
 * Strictly metadata-only: processes and prints numeric timings, counts, and rates only.
 * Never reads subject content (`input_text`, `output_envelope`) and never prints secrets or URIs
 * (AGENTS.md Invariant 7).
 *
 * Usage:
 *   node scripts/ops/slo-check.mjs --input reports/slo-snapshot.json [--json] [--allow-empty]
 *   node scripts/ops/slo-check.mjs --live [--days 7] [--db-url-env NEON_POSTGRES_URL] [--json]
 *   node scripts/ops/slo-check.mjs --dry-run [--json]
 */

import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const SCRIPT_DIR = dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = resolve(SCRIPT_DIR, "..", "..");

export const DEFAULT_DAYS = 7;
export const MIN_DAYS = 1;
export const MAX_DAYS = 90;
export const DEFAULT_DB_URL_ENV = "NEON_POSTGRES_URL";
const ENV_VAR_NAME_RE = /^[A-Za-z_][A-Za-z0-9_]*$/;

/**
 * Strictly non-content SQL queries for `--live` operator mode (Invariant 7).
 * Never selects `input_text`, `output_envelope`, `speech`, or `evidence_manifest`.
 */
export const LIVE_TURNS_SQL = `
SELECT state, response_class, stage_timings
FROM public.turns
WHERE created_at >= now() - make_interval(days => $1::int)
`.trim();

export const LIVE_PREV_ABSTAIN_SQL = `
SELECT
  count(*) FILTER (WHERE state = 'COMMITTED')::int AS committed,
  count(*) FILTER (WHERE state = 'COMMITTED' AND response_class = 'ABSTAIN')::int AS abstained
FROM public.turns
WHERE created_at >= now() - make_interval(days => $1::int * 2)
  AND created_at < now() - make_interval(days => $1::int)
`.trim();

/** Strictly non-content numeric projection for MongoDB `talk_metrics` (Invariant 7). */
export const LIVE_TALK_METRICS_PROJECTION = Object.freeze({
  _id: 0,
  turnCount: 1,
  ttfaMs: 1,
  ttfaP95Ms: 1,
  bargeInCutMs: 1,
  bargeInCutP95Ms: 1,
});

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

const KEY_PREFIX_RE = new RegExp(
  `\\b(?:${["npg", "napi"].join("_|")}_|${["AI", "za"].join("")}|${["nv", "api-"].join("")}|${["sk", "-or-"].join("")}|sk_|${["AK", "IA"].join("")})[A-Za-z0-9._-]+`,
  "g",
);

/**
 * Scrubs connection strings, passwords, bearer tokens, and API key prefixes so no secret can ever
 * reach stdout or stderr (Invariant 7).
 * @param {unknown} text
 */
export function redactSecrets(text) {
  if (!text) return "";
  return String(text)
    .replace(/postgres(?:ql)?:\/\/[^\s"'`<>]+/gi, "postgresql://[REDACTED]")
    .replace(/mongodb(?:\+srv)?:\/\/[^\s"'`<>]+/gi, "mongodb://[REDACTED]")
    .replace(/rediss?:\/\/[^\s"'`<>]+/gi, "redis://[REDACTED]")
    .replace(/https?:\/\/[^/\s"'`<>@]+@[^\s"'`<>]+/gi, "https://[REDACTED]")
    .replace(KEY_PREFIX_RE, "[REDACTED_KEY]")
    .replace(/(Bearer\s+)\S+/gi, "$1[REDACTED]")
    .replace(/((?:password|passwd|secret|token|auth|credential)\s*[:=]\s*)[^\s,;]+/gi, "$1[REDACTED]");
}

function usage() {
  return `Usage:
  node scripts/ops/slo-check.mjs --input <json> [--json] [--allow-empty] [--fail-on-empty]
  node scripts/ops/slo-check.mjs --live [--days <n>] [--db-url-env <NAME>] [--json] [--allow-empty] [--fail-on-empty]
  node scripts/ops/slo-check.mjs --dry-run [--json]

Options:
  --input <path>        Path to a JSON snapshot of observed turn and/or talk metrics
  --live                Query live non-content metrics from Postgres turns (+ optional Mongo talk_metrics)
  --days <n>            Lookback window in days for --live mode (default: 7, clamped 1..90)
  --db-url-env <NAME>   Env var name holding the Postgres connection string (default: NEON_POSTGRES_URL)
  --dry-run             Validate configuration and emit a dry-run report without live data (exit 0)
  --json                Print machine-readable JSON output
  --allow-empty         Treat empty/zero-turn snapshots as not_measured with exit 0 (default)
  --fail-on-empty       Exit 1 when zero turns and zero talk samples were observed
  -h, --help            Show this help text`;
}

/**
 * Parses CLI flags for `slo-check.mjs`.
 * @param {string[]} argv
 */
export function parseArgs(argv) {
  const opts = {
    input: null,
    live: false,
    days: DEFAULT_DAYS,
    dbUrlEnv: DEFAULT_DB_URL_ENV,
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
    } else if (arg === "--live") {
      opts.live = true;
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
    } else if (arg === "--days") {
      if (i + 1 >= argv.length) {
        throw new Error("--days requires a numeric value (1..90)");
      }
      const rawDays = argv[++i];
      const parsed = Number(rawDays);
      if (!String(rawDays).trim() || !Number.isFinite(parsed) || parsed <= 0) {
        throw new Error("--days must be a positive number (clamped to 1..90)");
      }
      opts.days = Math.min(MAX_DAYS, Math.max(MIN_DAYS, Math.trunc(parsed)));
    } else if (arg === "--db-url-env") {
      if (i + 1 >= argv.length) {
        throw new Error("--db-url-env requires an environment variable name");
      }
      const envName = argv[++i];
      if (!ENV_VAR_NAME_RE.test(envName)) {
        throw new Error("--db-url-env must be a valid environment variable name");
      }
      opts.dbUrlEnv = envName;
    } else {
      throw new Error(`Unknown or incomplete argument: ${redactSecrets(arg)}`);
    }
  }
  if (opts.live && opts.input) {
    throw new Error("Cannot combine --live and --input");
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
  let prevAbstainRate = finiteNonNegative(data.prevAbstainRate);

  if (Array.isArray(data.turnRows)) {
    const perStage = new Map();
    const totals = [];
    for (const row of data.turnRows) {
      if (!row || typeof row !== "object") continue;
      started += 1;
      if (row.state === "COMMITTED") committed += 1;
      else if (row.state === "FAILED") failed += 1;
      else if (row.state === "OUTCOME_UNKNOWN") outcomeUnknown += 1;
      const responseClass = row.responseClass ?? row.response_class ?? null;
      if (row.state === "COMMITTED" && responseClass === "ABSTAIN") abstained += 1;

      const rawTimings = row.timings ?? row.stage_timings;
      const timings = rawTimings && typeof rawTimings === "object" ? rawTimings : null;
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
    started =
      t.started !== undefined
        ? finiteCount(t.started)
        : Array.isArray(data.turnRows)
          ? started
          : committed + failed + outcomeUnknown;
    abstained = finiteCount(t.abstained ?? abstained);
    serverP95Ms = finiteNonNegative(t.serverP95Ms) ?? serverP95Ms;
    prevAbstainRate = finiteNonNegative(t.prevAbstainRate) ?? prevAbstainRate;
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
  const isEmpty = measuredChecks.length === 0;

  let status;
  if (hardBreaches.length > 0) status = "fail";
  else if (isEmpty) status = "not_measured";
  else if (warnings.length > 0) status = "warn";
  else status = "pass";

  return {
    ok: hardBreaches.length === 0,
    status,
    dryRun: Boolean(options.dryRun),
    ...(options.live ? { live: true } : {}),
    measured: !isEmpty,
    windowDays: obs.windowDays,
    ...(options.sources ? { sources: options.sources } : {}),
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
  const suffix = report.dryRun
    ? " (dry-run)"
    : report.live
      ? ` (live, ${report.windowDays ?? DEFAULT_DAYS}d)`
      : "";
  const header = `SLO Check: ${report.status.toUpperCase()}${suffix}`;
  const summary = `Samples: turns=${report.samples.turnsStarted} (finished=${report.samples.turnsFinished}), talkTurns=${report.samples.talkTurns}`;
  const lines = [header, summary];
  if (report.sources) {
    lines.push(
      `Sources: postgres=${report.sources.postgres} (${report.sources.postgresEnv}), mongo=${report.sources.mongo}`,
    );
  }
  lines.push(
    "",
    "| Objective | Observed | Target | Status |",
    "| --- | --- | --- | --- |",
    ...report.checks.map((c) => {
      const target = `<= ${formatMetricValue(c.threshold, c.unit)}`;
      const observed = formatMetricValue(c.value, c.unit);
      return `| ${c.label} | ${observed} | ${target} | ${c.status.toUpperCase()} |`;
    }),
  );
  if (report.errorBudgets.failureBudgetRemainingPct !== null) {
    lines.push(
      "",
      `Error budgets remaining: failure=${report.errorBudgets.failureBudgetRemainingPct}%, outcome_unknown=${report.errorBudgets.unknownBudgetRemainingPct ?? "n/a"}%`,
    );
  }
  return `${lines.join("\n")}\n`;
}

function loadPgModule() {
  const require = createRequire(import.meta.url);
  const pgPath = require.resolve("pg", {
    paths: [REPO_ROOT, join(REPO_ROOT, "packages", "db")],
  });
  const mod = require(pgPath);
  return mod.default ?? mod;
}

function loadMongoModule() {
  const require = createRequire(import.meta.url);
  const mongoPath = require.resolve("mongodb", {
    paths: [REPO_ROOT, join(REPO_ROOT, "packages", "telemetry")],
  });
  const mod = require(mongoPath);
  return mod.default ?? mod;
}

/**
 * Resolves the MongoDB database name without importing workspace TypeScript packages.
 * Mirrors `@posthumous/store-scope` defaults (`MONGODB_DB` or `posthumous` / `posthumous_preview`).
 * @param {Record<string, string | undefined>} env
 */
export function resolveMongoDbName(env = process.env) {
  const configured = env?.MONGODB_DB?.trim();
  if (configured) return configured;
  const scope = env?.STORE_SCOPE?.trim();
  if (scope === "production") return "posthumous";
  if (scope === "preview") return "posthumous_preview";
  return env?.VERCEL_ENV?.trim() === "production" ? "posthumous" : "posthumous_preview";
}

/**
 * Queries strictly non-content turn latency/outcome rows from Postgres `public.turns` in a
 * read-only session. Never selects `input_text` or `output_envelope` (Invariant 7).
 */
export async function queryPostgresTurns({
  connectionString,
  days = DEFAULT_DAYS,
  timeoutMs = 30_000,
  loadPg = loadPgModule,
}) {
  const pg = loadPg();
  const safeUri = String(connectionString).replace("sslmode=require", "sslmode=verify-full");
  const client = new pg.Client({
    connectionString: safeUri,
    connectionTimeoutMillis: Math.min(timeoutMs, 15_000),
    statement_timeout: timeoutMs,
    query_timeout: timeoutMs,
  });

  await client.connect();
  try {
    await client.query("SET SESSION CHARACTERISTICS AS TRANSACTION READ ONLY");
    const [turnsRes, prevRes] = await Promise.all([
      client.query(LIVE_TURNS_SQL, [days]),
      client.query(LIVE_PREV_ABSTAIN_SQL, [days]),
    ]);

    const turnRows = (turnsRes?.rows ?? []).map((row) => ({
      state: typeof row?.state === "string" ? row.state : "",
      responseClass: typeof row?.response_class === "string" ? row.response_class : null,
      timings: row?.stage_timings && typeof row.stage_timings === "object" ? row.stage_timings : null,
    }));

    const prevRow = prevRes?.rows?.[0];
    const prevCommitted = finiteCount(Number(prevRow?.committed ?? 0));
    const prevAbstained = finiteCount(Number(prevRow?.abstained ?? 0));
    const prevAbstainRate = prevCommitted > 0 ? prevAbstained / prevCommitted : null;

    return { turnRows, prevAbstainRate };
  } finally {
    await client.end().catch(() => {});
  }
}

/**
 * Queries strictly non-content numeric voice-loop telemetry from MongoDB `talk_metrics`.
 * Never returns or logs connection strings, IDs, or content fields (Invariant 7).
 */
export async function queryMongoTalkMetrics({
  uri,
  dbName,
  days = DEFAULT_DAYS,
  now = new Date(),
  timeoutMs = 15_000,
  loadMongo = loadMongoModule,
}) {
  const { MongoClient } = loadMongo();
  const cutoff = new Date(now.getTime() - days * 86_400_000);
  const client = new MongoClient(uri, {
    serverSelectionTimeoutMS: timeoutMs,
    connectTimeoutMS: timeoutMs,
    socketTimeoutMS: timeoutMs,
  });

  await client.connect();
  try {
    const docs = await client
      .db(dbName)
      .collection("talk_metrics")
      .find({ createdAt: { $gte: cutoff } }, { projection: LIVE_TALK_METRICS_PROJECTION })
      .toArray();
    return docs.map((doc) => ({
      turnCount: finiteCount(doc?.turnCount),
      ttfaMs: finiteNonNegative(doc?.ttfaMs),
      ttfaP95Ms: finiteNonNegative(doc?.ttfaP95Ms),
      bargeInCutMs: finiteNonNegative(doc?.bargeInCutMs),
      bargeInCutP95Ms: finiteNonNegative(doc?.bargeInCutP95Ms),
    }));
  } finally {
    await client.close().catch(() => {});
  }
}

/**
 * Collects a live non-content SLO snapshot from Postgres `public.turns` and (optionally)
 * MongoDB `talk_metrics`. Supports injected query functions for unit testing.
 */
export async function collectLiveSloSnapshot({
  days = DEFAULT_DAYS,
  dbUrlEnv = DEFAULT_DB_URL_ENV,
  env = process.env,
  now = new Date(),
  queryTurns = queryPostgresTurns,
  queryTalkMetrics = queryMongoTalkMetrics,
} = {}) {
  const pgUrl = env?.[dbUrlEnv]?.trim();
  if (!pgUrl) {
    throw new Error(`Postgres connection env var ${dbUrlEnv} is not set`);
  }

  let pgResult;
  try {
    pgResult = await queryTurns({ connectionString: pgUrl, days });
  } catch (err) {
    throw new Error(`Postgres turns query failed (${dbUrlEnv}): ${redactSecrets(err instanceof Error ? err.message : String(err))}`);
  }

  const turnRows = Array.isArray(pgResult?.turnRows) ? pgResult.turnRows : [];
  const prevAbstainRate = finiteNonNegative(pgResult?.prevAbstainRate);

  const mongoUri = (env?.MONGODB_APP_URI || env?.MONGODB_URI || "").trim();
  let mongoStatus = "unconfigured";
  let talkMetrics = [];

  if (mongoUri) {
    const dbName = resolveMongoDbName(env);
    try {
      const mongoResult = await queryTalkMetrics({ uri: mongoUri, dbName, days, now });
      talkMetrics = Array.isArray(mongoResult) ? mongoResult : [];
      mongoStatus = "ok";
    } catch (err) {
      throw new Error(`MongoDB talk_metrics query failed: ${redactSecrets(err instanceof Error ? err.message : String(err))}`);
    }
  }

  return {
    snapshot: {
      windowDays: days,
      turnRows,
      prevAbstainRate,
      talkMetrics,
    },
    sources: {
      postgres: "ok",
      postgresEnv: dbUrlEnv,
      mongo: mongoStatus,
      turnRowsFetched: turnRows.length,
      talkMetricDocsFetched: talkMetrics.length,
    },
  };
}

/**
 * Executes the CLI logic and returns `{ exitCode, stdout, stderr, report }`.
 * @param {string[]} argv
 * @param {{
 *   env?: Record<string, string | undefined>;
 *   now?: Date;
 *   collectLive?: typeof collectLiveSloSnapshot;
 *   queryTurns?: typeof queryPostgresTurns;
 *   queryTalkMetrics?: typeof queryMongoTalkMetrics;
 * }} [deps]
 */
export async function runCli(argv, deps = {}) {
  let opts;
  try {
    opts = parseArgs(argv);
  } catch (err) {
    return {
      exitCode: 2,
      stdout: "",
      stderr: `slo-check error: ${redactSecrets(err instanceof Error ? err.message : String(err))}\n\n${usage()}\n`,
      report: null,
    };
  }

  if (opts.help) {
    return { exitCode: 0, stdout: `${usage()}\n`, stderr: "", report: null };
  }

  let raw = {};
  let sources = null;

  if (opts.live) {
    if (opts.dryRun) {
      raw = { windowDays: opts.days };
      sources = {
        postgres: "skipped_dry_run",
        postgresEnv: opts.dbUrlEnv,
        mongo: "skipped_dry_run",
        turnRowsFetched: 0,
        talkMetricDocsFetched: 0,
      };
    } else {
      try {
        const collector = deps.collectLive ?? collectLiveSloSnapshot;
        const collected = await collector({
          days: opts.days,
          dbUrlEnv: opts.dbUrlEnv,
          env: deps.env ?? process.env,
          now: deps.now ?? new Date(),
          queryTurns: deps.queryTurns ?? queryPostgresTurns,
          queryTalkMetrics: deps.queryTalkMetrics ?? queryMongoTalkMetrics,
        });
        raw = collected.snapshot;
        sources = collected.sources;
      } catch (err) {
        return {
          exitCode: 2,
          stdout: "",
          stderr: `slo-check error: ${redactSecrets(err instanceof Error ? err.message : String(err))}\n`,
          report: null,
        };
      }
    }
  } else if (opts.input) {
    try {
      const text = readFileSync(resolve(opts.input), "utf8");
      raw = JSON.parse(text);
    } catch (err) {
      return {
        exitCode: 2,
        stdout: "",
        stderr: `slo-check error: failed to read --input: ${redactSecrets(err instanceof Error ? err.message : String(err))}\n`,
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

  const report = evaluateSloSnapshot(raw, {
    dryRun: opts.dryRun,
    live: opts.live,
    ...(sources ? { sources } : {}),
  });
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
  runCli(process.argv.slice(2))
    .then(({ exitCode, stdout, stderr }) => {
      if (stdout) process.stdout.write(stdout);
      if (stderr) process.stderr.write(stderr);
      process.exit(exitCode);
    })
    .catch((err) => {
      process.stderr.write(`slo-check error: ${redactSecrets(err instanceof Error ? err.message : String(err))}\n`);
      process.exit(2);
    });
}
