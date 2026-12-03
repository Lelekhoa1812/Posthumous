/**
 * Server stage latency and outcome report (mission T9 server half, X4). Reads the stage timings every committed turn already stores
 * (`turns.stage_timings`, milliseconds per stage) and prints p50/p95 per stage. Numbers only: no question, answer,
 * subject or account leaves the database. Operator script, so it uses the owner connection (AGENTS.md invariant 1).
 *
 *   pnpm --filter @posthumous/evaluation latency -- --days 7 [--out path.md]
 */
import { writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";

export const STAGES = ["authorize", "safety", "query", "embed", "retrieve", "plan", "verify", "entail", "style", "commit"] as const;

/** Stages the pipeline runs at the same time (turn.ts awaits query and embed together); the total counts the longer. */
export const PARALLEL: readonly (readonly string[])[] = [["query", "embed"]];

export type StageRow = { timings: Record<string, unknown>; responseClass: string | null };
export type StageStat = { stage: string; n: number; p50: number; p95: number; max: number };
export type LatencySummary = { turns: number; stages: StageStat[]; total: StageStat | null; byClass: Record<string, number> };

/** Nearest-rank percentile on a sorted copy; null for no samples. */
export function percentile(values: number[], p: number): number | null {
  if (values.length === 0) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const rank = Math.max(1, Math.ceil((p / 100) * sorted.length));
  return sorted[Math.min(rank, sorted.length) - 1]!;
}

function stat(stage: string, values: number[]): StageStat | null {
  if (values.length === 0) return null;
  return { stage, n: values.length, p50: percentile(values, 50)!, p95: percentile(values, 95)!, max: Math.max(...values) };
}

/** Per-stage and whole-pipeline p50/p95. A stage a turn skipped is absent, not zero. Unknown keys are ignored. */
export function summariseStages(rows: StageRow[]): LatencySummary {
  const per = new Map<string, number[]>();
  const totals: number[] = [];
  const byClass: Record<string, number> = {};
  for (const row of rows) {
    const cls = row.responseClass ?? "UNKNOWN";
    byClass[cls] = (byClass[cls] ?? 0) + 1;
    const seen: Record<string, number> = {};
    for (const stage of STAGES) {
      const value = row.timings[stage];
      if (typeof value !== "number" || !Number.isFinite(value) || value < 0) continue;
      seen[stage] = value;
      const list = per.get(stage) ?? [];
      list.push(value);
      per.set(stage, list);
    }
    if (Object.keys(seen).length > 0) {
      let total = 0;
      const grouped = new Set(PARALLEL.flat());
      for (const [stage, value] of Object.entries(seen)) if (!grouped.has(stage)) total += value;
      for (const group of PARALLEL) total += Math.max(0, ...group.map((stage) => seen[stage] ?? 0));
      totals.push(total);
    }
  }
  const stages = STAGES.map((stage) => stat(stage, per.get(stage) ?? [])).filter((s): s is StageStat => s !== null);
  return { turns: rows.length, stages, total: stat("total", totals), byClass };
}

export type OutcomeRow = { state: string; errorCode: string | null };
export type OutcomeSummary = { turns: number; byState: Record<string, number>; byError: Record<string, number> };

/** Turn outcomes by state and stable error code. Codes only; no text. */
export function summariseOutcomes(rows: OutcomeRow[]): OutcomeSummary {
  const byState: Record<string, number> = {};
  const byError: Record<string, number> = {};
  for (const row of rows) {
    byState[row.state] = (byState[row.state] ?? 0) + 1;
    if (row.errorCode) byError[row.errorCode] = (byError[row.errorCode] ?? 0) + 1;
  }
  return { turns: rows.length, byState, byError };
}

/**
 * Service level objectives for the turn pipeline (mission X4). Targets are the first proposal, for owner review in
 * docs/ops/slo.md; the check reports, it does not page anyone.
 */
export const SLOS = {
  /** FAILED or OUTCOME_UNKNOWN among finished turns. */
  failureRate: 0.01,
  /** OUTCOME_UNKNOWN alone: a step may have run and was not repeated. */
  unknownRate: 0.001,
  /** Server time across recorded stages, p95, milliseconds. */
  serverP95Ms: 8000,
} as const;

export type SloCheck = { name: string; value: number | null; target: string; ok: boolean | null };

export function checkSlos(latency: LatencySummary, outcomes: OutcomeSummary): SloCheck[] {
  const finished = ["COMMITTED", "FAILED", "OUTCOME_UNKNOWN"].reduce((n, k) => n + (outcomes.byState[k] ?? 0), 0);
  const rate = (n: number) => (finished > 0 ? n / finished : null);
  const failure = rate((outcomes.byState.FAILED ?? 0) + (outcomes.byState.OUTCOME_UNKNOWN ?? 0));
  const unknown = rate(outcomes.byState.OUTCOME_UNKNOWN ?? 0);
  const p95 = latency.total?.p95 ?? null;
  const committed = latency.turns;
  const abstain = committed > 0 ? (latency.byClass.ABSTAIN ?? 0) / committed : null;
  const within = (value: number | null, max: number) => (value === null ? null : value <= max);
  return [
    { name: "failure rate", value: failure, target: `≤ ${SLOS.failureRate}`, ok: within(failure, SLOS.failureRate) },
    { name: "outcome unknown rate", value: unknown, target: `≤ ${SLOS.unknownRate}`, ok: within(unknown, SLOS.unknownRate) },
    { name: "server p95 ms", value: p95, target: `≤ ${SLOS.serverP95Ms}`, ok: within(p95, SLOS.serverP95Ms) },
    { name: "abstain rate", value: abstain, target: "report; alert on a week-on-week change over 15 points", ok: null },
  ];
}

export function renderOutcomes(outcomes: OutcomeSummary, checks: SloCheck[]): string {
  const list = (r: Record<string, number>) =>
    Object.entries(r)
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([k, n]) => `${k} ${n}`)
      .join(", ") || "none";
  const fmt = (v: number | null) => (v === null ? "n/a" : v < 1 ? v.toFixed(4) : String(Math.round(v)));
  return [
    "## Outcomes and service levels",
    "",
    `Turns started: ${outcomes.turns}. States: ${list(outcomes.byState)}. Error codes: ${list(outcomes.byError)}.`,
    "",
    "| Objective | Value | Target | Met |",
    "| --- | --- | --- | --- |",
    ...checks.map((c) => `| ${c.name} | ${fmt(c.value)} | ${c.target} | ${c.ok === null ? "report" : c.ok ? "yes" : "NO"} |`),
    "",
  ].join("\n");
}

export function renderSummary(summary: LatencySummary, label: string): string {
  const line = (s: StageStat) => `| ${s.stage} | ${s.n} | ${Math.round(s.p50)} | ${Math.round(s.p95)} | ${Math.round(s.max)} |`;
  const classes = Object.entries(summary.byClass)
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([cls, n]) => `${cls} ${n}`)
    .join(", ");
  return [
    `# Server stage latency (${label})`,
    "",
    `Committed turns: ${summary.turns}${classes ? ` (${classes})` : ""}. Milliseconds. Total is the sum of recorded stages, taking the longer of query and embed because they run together; time outside the stages (network, SSE, queueing) is not included.`,
    "",
    "| Stage | n | p50 | p95 | max |",
    "| --- | --- | --- | --- | --- |",
    ...summary.stages.map(line),
    ...(summary.total ? [line(summary.total)] : []),
    "",
  ].join("\n");
}

async function main(argv: string[]): Promise<void> {
  const arg = (name: string) => {
    const i = argv.indexOf(name);
    return i >= 0 ? argv[i + 1] : undefined;
  };
  const days = Number(arg("--days") ?? "7");
  if (!Number.isFinite(days) || days <= 0) throw new Error("--days must be a positive number");
  const { closeDb, sql, withOwner } = await import("@posthumous/db");
  try {
    const rows = await withOwner((tx) =>
      tx
        .selectFrom("turns")
        .select(["stage_timings", "response_class"])
        .where("state", "=", "COMMITTED")
        .where("committed_at", ">=", sql<Date>`now() - make_interval(days => ${days})`)
        .execute(),
    );
    const summary = summariseStages(
      rows.map((r) => ({ timings: (r.stage_timings ?? {}) as Record<string, unknown>, responseClass: r.response_class })),
    );
    const outcomeRows = await withOwner((tx) =>
      tx
        .selectFrom("turns")
        .select(["state", "error_code"])
        .where("created_at", ">=", sql<Date>`now() - make_interval(days => ${days})`)
        .execute(),
    );
    const outcomes = summariseOutcomes(outcomeRows.map((r) => ({ state: r.state, errorCode: r.error_code })));
    const text = `${renderSummary(summary, `last ${days} days`)}\n${renderOutcomes(outcomes, checkSlos(summary, outcomes))}`;
    const out = arg("--out");
    if (out) writeFileSync(resolve(out), text);
    process.stdout.write(text);
  } finally {
    await closeDb();
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main(process.argv.slice(2)).catch((err: unknown) => {
    process.stderr.write(`latency report failed: ${err instanceof Error ? err.message : "unknown"}\n`);
    process.exit(1);
  });
}
