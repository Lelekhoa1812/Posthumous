import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, describe, expect, it } from "vitest";
import { SLOS } from "../../src/latency-report";

const THIS_DIR = dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = resolve(THIS_DIR, "../../../..");
const SCRIPT_PATH = join(REPO_ROOT, "scripts/ops/slo-check.mjs");

const tempDirs: string[] = [];

function writeTempSnapshot(name: string, payload: unknown): string {
  const dir = mkdtempSync(join(tmpdir(), "posthumous-slo-"));
  tempDirs.push(dir);
  const filePath = join(dir, name);
  writeFileSync(filePath, JSON.stringify(payload, null, 2), "utf8");
  return filePath;
}

function runScript(args: string[]): { status: number; stdout: string; stderr: string } {
  try {
    const stdout = execFileSync(process.execPath, [SCRIPT_PATH, ...args], {
      encoding: "utf8",
      stdio: ["ignore", "pipe", "pipe"],
    });
    return { status: 0, stdout, stderr: "" };
  } catch (err) {
    const e = err as { status?: number; stdout?: string; stderr?: string };
    return {
      status: e.status ?? 1,
      stdout: e.stdout ?? "",
      stderr: e.stderr ?? "",
    };
  }
}

afterEach(() => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop();
    if (dir) rmSync(dir, { recursive: true, force: true });
  }
});

describe("scripts/ops/slo-check.mjs", () => {
  it("matches latency-report SLOS and emits valid JSON in --dry-run --json mode with exit 0", () => {
    const res = runScript(["--dry-run", "--json"]);
    expect(res.status).toBe(0);
    expect(res.stderr).toBe("");

    const parsed = JSON.parse(res.stdout) as {
      ok: boolean;
      status: string;
      dryRun: boolean;
      measured: boolean;
      thresholds: Record<string, number>;
      checks: Array<{ id: string; status: string }>;
    };

    expect(parsed.ok).toBe(true);
    expect(parsed.dryRun).toBe(true);
    expect(parsed.status).toBe("not_measured");
    expect(parsed.measured).toBe(false);
    expect(parsed.thresholds.ttfaP50Ms).toBe(1200);
    expect(parsed.thresholds.ttfaP95Ms).toBe(2000);
    expect(parsed.thresholds.serverP95Ms).toBe(SLOS.serverP95Ms);
    expect(parsed.thresholds.failureRate).toBe(SLOS.failureRate);
    expect(parsed.thresholds.outcomeUnknownRate).toBe(SLOS.unknownRate);
    expect(parsed.checks.every((c) => c.status === "not_measured")).toBe(true);
  });

  it("passes with exit 0 when all observed turn and talk metrics meet SLO thresholds", () => {
    const inputPath = writeTempSnapshot("healthy.json", {
      windowDays: 7,
      turns: {
        started: 500,
        committed: 497,
        failed: 3,
        outcomeUnknown: 0,
        abstained: 40,
        prevAbstainRate: 0.07,
        serverP95Ms: 2450,
        stages: {
          retrieve: { p50: 75, p95: 150 },
          plan: { p50: 820, p95: 1650 },
          verify: { p50: 110, p95: 320 },
        },
      },
      talk: {
        turnCount: 120,
        ttfaMs: { p50Ms: 920, p95Ms: 1750 },
        bargeInStopP95Ms: 190,
      },
    });

    const jsonRes = runScript(["--input", inputPath, "--json"]);
    expect(jsonRes.status).toBe(0);
    const parsed = JSON.parse(jsonRes.stdout) as {
      ok: boolean;
      status: string;
      measured: boolean;
      breaches: string[];
      warnings: string[];
      errorBudgets: { failureBudgetRemainingPct: number; unknownBudgetRemainingPct: number };
    };
    expect(parsed.ok).toBe(true);
    expect(parsed.status).toBe("pass");
    expect(parsed.measured).toBe(true);
    expect(parsed.breaches).toEqual([]);
    expect(parsed.warnings).toEqual([]);
    expect(parsed.errorBudgets.failureBudgetRemainingPct).toBe(40);
    expect(parsed.errorBudgets.unknownBudgetRemainingPct).toBe(100);

    // Table output mode also exits 0 and prints PASS.
    const tableRes = runScript(["--input", inputPath]);
    expect(tableRes.status).toBe(0);
    expect(tableRes.stdout).toContain("SLO Check: PASS");
    expect(tableRes.stdout).toContain("Voice TTFA p50");
  });

  it("exits 1 on hard SLO breach (TTFA, failure rate, server p95, or outcome unknown)", () => {
    const inputPath = writeTempSnapshot("breach.json", {
      windowDays: 7,
      turns: {
        started: 100,
        committed: 95,
        failed: 4,
        outcomeUnknown: 1,
        serverP95Ms: 9500,
        stages: {
          retrieve: { p95: 250 },
          plan: { p95: 2600 },
          verify: { p95: 650 },
        },
      },
      talk: {
        turnCount: 40,
        ttfaMs: { p50Ms: 1450, p95Ms: 2350 },
        bargeInStopP95Ms: 420,
      },
    });

    const res = runScript(["--input", inputPath, "--json"]);
    expect(res.status).toBe(1);

    const parsed = JSON.parse(res.stdout) as {
      ok: boolean;
      status: string;
      breaches: string[];
      warnings: string[];
    };
    expect(parsed.ok).toBe(false);
    expect(parsed.status).toBe("fail");
    expect(parsed.breaches).toEqual(
      expect.arrayContaining([
        "ttfa_p50_ms",
        "ttfa_p95_ms",
        "barge_in_stop_p95_ms",
        "server_p95_ms",
        "failure_rate",
        "outcome_unknown_rate",
      ]),
    );
    expect(parsed.warnings).toEqual(
      expect.arrayContaining(["retrieve_p95_ms", "plan_p95_ms", "verify_p95_ms"]),
    );
  });

  it("handles empty/zero-turn staging gracefully with not_measured and exit 0 under --allow-empty", () => {
    const emptyPath = writeTempSnapshot("empty.json", {
      windowDays: 7,
      turns: { started: 0, committed: 0, failed: 0, outcomeUnknown: 0 },
      talk: { turnCount: 0, ttfaMs: { p50Ms: null, p95Ms: null } },
    });

    const res = runScript(["--input", emptyPath, "--allow-empty", "--json"]);
    expect(res.status).toBe(0);

    const parsed = JSON.parse(res.stdout) as {
      ok: boolean;
      status: string;
      measured: boolean;
      samples: { turnsStarted: number; talkTurns: number };
    };
    expect(parsed.ok).toBe(true);
    expect(parsed.status).toBe("not_measured");
    expect(parsed.measured).toBe(false);
    expect(parsed.samples.turnsStarted).toBe(0);
    expect(parsed.samples.talkTurns).toBe(0);

    // --fail-on-empty turns an unmeasured snapshot into exit 1 for strict CI gates.
    const strictEmpty = runScript(["--input", emptyPath, "--fail-on-empty", "--json"]);
    expect(strictEmpty.status).toBe(1);
  });

  it("aggregates raw turnRows and talkMetrics arrays cleanly", () => {
    const rawPath = writeTempSnapshot("raw.json", {
      turnRows: [
        { state: "COMMITTED", responseClass: "DIRECT", timings: { query: 40, embed: 60, retrieve: 90, plan: 800, verify: 150 } },
        { state: "COMMITTED", responseClass: "ABSTAIN", timings: { query: 30, embed: 50, retrieve: 80, plan: 700, verify: 120 } },
      ],
      talkMetrics: [
        { sessionId: "11111111-1111-4111-8111-111111111111", turnCount: 2, ttfaMs: 850, ttfaP95Ms: 1100, bargeInCutP95Ms: 120 },
        { sessionId: "22222222-2222-4222-8222-222222222222", turnCount: 3, ttfaMs: 950, ttfaP95Ms: 1400, bargeInCutP95Ms: 180 },
      ],
    });

    const res = runScript(["--input", rawPath, "--json"]);
    expect(res.status).toBe(0);
    const parsed = JSON.parse(res.stdout) as { ok: boolean; status: string; samples: { turnsStarted: number; talkTurns: number } };
    expect(parsed.ok).toBe(true);
    expect(parsed.status).toBe("pass");
    expect(parsed.samples.turnsStarted).toBe(2);
    expect(parsed.samples.talkTurns).toBe(5);
  });
});
