/**
 * Server stage latency report (mission T9, server half). Reads the stage timings every committed turn already stores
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
    const text = renderSummary(summary, `last ${days} days`);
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
