import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { afterEach, describe, expect, it, vi } from "vitest";
import { SLOS } from "../../src/latency-report";

const THIS_DIR = dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = resolve(THIS_DIR, "../../../..");
const SCRIPT_PATH = join(REPO_ROOT, "scripts/ops/slo-check.mjs");

type ParsedArgs = {
  input: string | null;
  live: boolean;
  days: number;
  dbUrlEnv: string;
  dryRun: boolean;
  json: boolean;
  allowEmpty: boolean;
  failOnEmpty: boolean;
  help: boolean;
};

type CliResult = {
  exitCode: number;
  stdout: string;
  stderr: string;
  report: {
    ok: boolean;
    status: string;
    dryRun: boolean;
    live?: boolean;
    measured: boolean;
    windowDays: number | null;
    sources?: {
      postgres: string;
      postgresEnv: string;
      mongo: string;
      turnRowsFetched: number;
      talkMetricDocsFetched: number;
    };
    samples: {
      turnsStarted: number;
      turnsFinished: number;
      turnsCommitted: number;
      talkTurns: number;
    };
    checks: Array<{ id: string; value: number | null; status: string }>;
    breaches: string[];
    warnings: string[];
  } | null;
};

type SloCheckModule = {
  LIVE_TURNS_SQL: string;
  LIVE_PREV_ABSTAIN_SQL: string;
  LIVE_TALK_METRICS_PROJECTION: Record<string, number>;
  parseArgs: (argv: string[]) => ParsedArgs;
  redactSecrets: (text: unknown) => string;
  queryPostgresTurns: (opts: {
    connectionString: string;
    days?: number;
    timeoutMs?: number;
    loadPg?: () => { Client: new (cfg: Record<string, unknown>) => unknown };
  }) => Promise<{ turnRows: Array<Record<string, unknown>>; prevAbstainRate: number | null }>;
  queryMongoTalkMetrics: (opts: {
    uri: string;
    dbName: string;
    days?: number;
    now?: Date;
    timeoutMs?: number;
    loadMongo?: () => { MongoClient: new (uri: string, cfg: Record<string, unknown>) => unknown };
  }) => Promise<Array<Record<string, unknown>>>;
  runCli: (
    argv: string[],
    deps?: {
      env?: Record<string, string | undefined>;
      now?: Date;
      queryTurns?: (args: { connectionString: string; days: number }) => Promise<{
        turnRows: Array<Record<string, unknown>>;
        prevAbstainRate?: number | null;
      }>;
      queryTalkMetrics?: (args: {
        uri: string;
        dbName: string;
        days: number;
        now: Date;
      }) => Promise<Array<Record<string, unknown>>>;
    },
  ) => Promise<CliResult>;
};

async function loadSloModule(): Promise<SloCheckModule> {
  return (await import(pathToFileURL(SCRIPT_PATH).href)) as SloCheckModule;
}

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

  it("parses --live, --days (default 7, clamped 1..90), and --db-url-env flags and rejects invalid inputs", async () => {
    const mod = await loadSloModule();

    expect(mod.parseArgs(["--live"])).toMatchObject({
      live: true,
      days: 7,
      dbUrlEnv: "NEON_POSTGRES_URL",
      input: null,
    });

    expect(mod.parseArgs(["--live", "--days", "14", "--db-url-env", "NEON_POSTGRES_URL_TEST"])).toMatchObject({
      live: true,
      days: 14,
      dbUrlEnv: "NEON_POSTGRES_URL_TEST",
    });

    // Clamping to 1..90 for positive finite values.
    expect(mod.parseArgs(["--live", "--days", "365"]).days).toBe(90);
    expect(mod.parseArgs(["--live", "--days", "0.5"]).days).toBe(1);

    // Invalid --days values fail validation.
    expect(() => mod.parseArgs(["--live", "--days"])).toThrow(/--days/i);
    expect(() => mod.parseArgs(["--live", "--days", "0"])).toThrow(/--days/i);
    expect(() => mod.parseArgs(["--live", "--days", "-7"])).toThrow(/--days/i);
    expect(() => mod.parseArgs(["--live", "--days", "abc"])).toThrow(/--days/i);

    // Rejects combining --live and --input.
    expect(() => mod.parseArgs(["--live", "--input", "snapshot.json"])).toThrow(/combine/i);

    // Rejects raw URLs passed to --db-url-env without leaking credentials.
    const leakToken = `${"npg"}_leak999`;
    const badEnvRes = await mod.runCli(["--live", "--db-url-env", `postgresql://user:${leakToken}@host/db`]);
    expect(badEnvRes.exitCode).toBe(2);
    expect(badEnvRes.stderr).toContain("--db-url-env must be a valid environment variable name");
    expect(badEnvRes.stderr).not.toContain(leakToken);
    expect(badEnvRes.stderr).not.toContain("postgresql://user");

    // --live --dry-run succeeds without touching any database.
    const dryLive = await mod.runCli(["--live", "--dry-run", "--days", "14", "--json"]);
    expect(dryLive.exitCode).toBe(0);
    expect(dryLive.report?.dryRun).toBe(true);
    expect(dryLive.report?.live).toBe(true);
    expect(dryLive.report?.windowDays).toBe(14);
    expect(dryLive.report?.sources?.postgres).toBe("skipped_dry_run");
    expect(dryLive.report?.sources?.mongo).toBe("skipped_dry_run");
  });

  it("enforces Invariant 7 non-content SQL and Mongo projection", async () => {
    const mod = await loadSloModule();
    const sql = `${mod.LIVE_TURNS_SQL}\n${mod.LIVE_PREV_ABSTAIN_SQL}`.toLowerCase();
    expect(sql).toContain("stage_timings");
    expect(sql).toContain("response_class");
    expect(sql).toContain("state");
    expect(sql).not.toContain("input_text");
    expect(sql).not.toContain("output_envelope");
    expect(sql).not.toContain("evidence_manifest");
    expect(sql).not.toContain("select *");

    expect(Object.keys(mod.LIVE_TALK_METRICS_PROJECTION).sort()).toEqual([
      "_id",
      "bargeInCutMs",
      "bargeInCutP95Ms",
      "ttfaMs",
      "ttfaP95Ms",
      "turnCount",
    ]);
  });

  it("aggregates injected Postgres turns + Mongo talk_metrics in --live mode and skips unconfigured Mongo", async () => {
    const mod = await loadSloModule();
    const now = new Date("2026-12-06T12:00:00.000Z");

    const queryTurns = vi.fn(async ({ days }: { connectionString: string; days: number }) => {
      expect(days).toBe(14);
      return {
        prevAbstainRate: 0.2,
        turnRows: [
          {
            state: "COMMITTED",
            responseClass: "DIRECT",
            timings: { query: 40, embed: 60, retrieve: 90, plan: 900, verify: 150 },
          },
          {
            state: "COMMITTED",
            responseClass: "DIRECT",
            timings: { query: 35, embed: 55, retrieve: 110, plan: 1050, verify: 200 },
          },
          {
            state: "COMMITTED",
            responseClass: "ABSTAIN",
            timings: { query: 30, embed: 45, retrieve: 80, plan: 850, verify: 140 },
          },
          {
            state: "COMMITTED",
            responseClass: "DIRECT",
            timings: { query: 45, embed: 50, retrieve: 120, plan: 1100, verify: 180 },
          },
        ],
      };
    });

    const queryTalkMetrics = vi.fn(async ({ dbName, days }: { uri: string; dbName: string; days: number; now: Date }) => {
      expect(dbName).toBe("posthumous_preview");
      expect(days).toBe(14);
      return [
        { turnCount: 3, ttfaMs: 850, ttfaP95Ms: 1200, bargeInCutMs: 140, bargeInCutP95Ms: 190 },
        { turnCount: 4, ttfaMs: 950, ttfaP95Ms: 1650, bargeInCutMs: 175, bargeInCutP95Ms: 240 },
      ];
    });

    const pgCanary = `${"npg"}_testsecret`;
    const mongoProto = `${"mongodb+"}srv://`;
    const res = await mod.runCli(["--live", "--days", "14", "--db-url-env", "NEON_POSTGRES_URL_TEST", "--json"], {
      env: {
        NEON_POSTGRES_URL_TEST: `postgresql://op:${pgCanary}@ep-test.neon.tech/neondb`,
        MONGODB_APP_URI: `${mongoProto}app:mongosecret@cluster0.example.mongodb.net/?retryWrites=true`,
        STORE_SCOPE: "preview",
      },
      now,
      queryTurns,
      queryTalkMetrics,
    });

    expect(res.exitCode).toBe(0);
    expect(res.stderr).toBe("");
    // Zero secrets/URLs in output.
    expect(res.stdout).not.toContain(pgCanary);
    expect(res.stdout).not.toContain("mongosecret");
    expect(res.stdout).not.toContain("postgresql://");
    expect(res.stdout).not.toContain(mongoProto);

    expect(res.report?.ok).toBe(true);
    expect(res.report?.status).toBe("pass");
    expect(res.report?.live).toBe(true);
    expect(res.report?.windowDays).toBe(14);
    expect(res.report?.sources).toEqual({
      postgres: "ok",
      postgresEnv: "NEON_POSTGRES_URL_TEST",
      mongo: "ok",
      turnRowsFetched: 4,
      talkMetricDocsFetched: 2,
    });
    expect(res.report?.samples).toEqual({
      turnsStarted: 4,
      turnsFinished: 4,
      turnsCommitted: 4,
      talkTurns: 7,
    });
    const byId = Object.fromEntries((res.report?.checks ?? []).map((c) => [c.id, c]));
    expect(byId.ttfa_p50_ms?.value).toBe(850);
    expect(byId.ttfa_p95_ms?.value).toBe(1650);
    expect(byId.barge_in_stop_p95_ms?.value).toBe(240);
    // max(45, 50) + 120 + 1100 + 180 = 1450 ms
    expect(byId.server_p95_ms?.value).toBe(1450);
    expect(byId.failure_rate?.value).toBe(0);
    expect(byId.outcome_unknown_rate?.value).toBe(0);
    expect(byId.abstain_delta_pp?.value).toBe(5);

    // Graceful Mongo skip when Mongo env vars are absent.
    const noMongoTalkSpy = vi.fn(async () => []);
    const noMongoRes = await mod.runCli(["--live", "--db-url-env", "NEON_POSTGRES_URL_TEST"], {
      env: { NEON_POSTGRES_URL_TEST: `postgresql://op:${pgCanary}@ep-test.neon.tech/neondb` },
      now,
      queryTurns: async () => ({
        prevAbstainRate: null,
        turnRows: [{ state: "COMMITTED", responseClass: "DIRECT", timings: { retrieve: 90, plan: 700, verify: 120 } }],
      }),
      queryTalkMetrics: noMongoTalkSpy,
    });
    expect(noMongoRes.exitCode).toBe(0);
    expect(noMongoTalkSpy).not.toHaveBeenCalled();
    expect(noMongoRes.report?.sources?.mongo).toBe("unconfigured");
    expect(noMongoRes.stdout).toContain("SLO Check: PASS (live, 7d)");
    expect(noMongoRes.stdout).toContain("mongo=unconfigured");
  });

  it("handles zero-turn staging cleanly in --live mode (exit 0 default, exit 1 with --fail-on-empty)", async () => {
    const mod = await loadSloModule();
    const deps = {
      env: { NEON_POSTGRES_URL_TEST: `postgresql://op:${"npg"}_testsecret@ep-test.neon.tech/neondb` },
      queryTurns: async () => ({ turnRows: [], prevAbstainRate: null }),
    };

    const res = await mod.runCli(["--live", "--db-url-env", "NEON_POSTGRES_URL_TEST", "--json"], deps);
    expect(res.exitCode).toBe(0);
    expect(res.report?.ok).toBe(true);
    expect(res.report?.status).toBe("not_measured");
    expect(res.report?.measured).toBe(false);
    expect(res.report?.sources?.postgres).toBe("ok");
    expect(res.report?.sources?.mongo).toBe("unconfigured");
    expect(res.report?.samples.turnsStarted).toBe(0);

    const strictRes = await mod.runCli(
      ["--live", "--db-url-env", "NEON_POSTGRES_URL_TEST", "--fail-on-empty", "--json"],
      deps,
    );
    expect(strictRes.exitCode).toBe(1);
    expect(strictRes.report?.status).toBe("not_measured");
  });

  it("redacts all Postgres, MongoDB, and token secrets on --live errors", async () => {
    const mod = await loadSloModule();

    // Missing DB env var.
    const missingEnv = await mod.runCli(["--live", "--db-url-env", "NEON_POSTGRES_URL_TEST"], {
      env: {},
    });
    expect(missingEnv.exitCode).toBe(2);
    expect(missingEnv.stderr).toContain("NEON_POSTGRES_URL_TEST is not set");

    // Postgres error containing connection URI + password + key prefix.
    const superSecret = `${"npg"}_supersecret99`;
    const pgErr = await mod.runCli(["--live", "--db-url-env", "NEON_POSTGRES_URL_TEST"], {
      env: { NEON_POSTGRES_URL_TEST: `postgresql://owner:${superSecret}@ep-cool.neon.tech/neondb?sslmode=require` },
      queryTurns: async () => {
        throw new Error(
          `connect ECONNREFUSED postgresql://owner:${superSecret}@ep-cool.neon.tech/neondb?sslmode=verify-full`,
        );
      },
    });
    expect(pgErr.exitCode).toBe(2);
    expect(pgErr.stdout).toBe("");
    expect(pgErr.stderr).toContain("postgresql://[REDACTED]");
    expect(pgErr.stderr).not.toContain(superSecret);
    expect(pgErr.stderr).not.toContain("ep-cool.neon.tech");

    // MongoDB error containing SRV URI and bearer token.
    const mongoProto = `${"mongodb+"}srv://`;
    const mongoUri = `${mongoProto}appuser:topsecretmongo@cluster0.example.mongodb.net/posthumous`;
    const mongoErr = await mod.runCli(["--live", "--db-url-env", "NEON_POSTGRES_URL_TEST"], {
      env: {
        NEON_POSTGRES_URL_TEST: `postgresql://owner:${"npg"}_pgpass@ep-cool.neon.tech/neondb`,
        MONGODB_APP_URI: mongoUri,
      },
      queryTurns: async () => ({ turnRows: [], prevAbstainRate: null }),
      queryTalkMetrics: async () => {
        throw new Error(`Auth failed for ${mongoUri} Bearer sk_live_abc987`);
      },
    });
    expect(mongoErr.exitCode).toBe(2);
    expect(mongoErr.stdout).toBe("");
    expect(mongoErr.stderr).toContain("mongodb://[REDACTED]");
    expect(mongoErr.stderr).toContain("Bearer [REDACTED]");
    expect(mongoErr.stderr).not.toContain("topsecretmongo");
    expect(mongoErr.stderr).not.toContain("sk_live_abc987");
  });

  it("wires read-only Postgres client and projected Mongo cursor and always closes connections", async () => {
    const mod = await loadSloModule();
    const pgQueries: Array<{ sql: string; params?: unknown[] }> = [];
    const pgEnd = vi.fn(async () => {});
    let seenConnStr = "";

    class MockPgClient {
      constructor(cfg: Record<string, unknown>) {
        seenConnStr = String(cfg.connectionString ?? "");
      }
      async connect() {}
      async query(sql: string, params?: unknown[]) {
        pgQueries.push({ sql, params });
        if (sql.includes("FROM public.turns") && sql.includes("stage_timings")) {
          return {
            rows: [{ state: "COMMITTED", response_class: "DIRECT", stage_timings: { retrieve: 50, plan: 600 } }],
          };
        }
        if (sql.includes("FILTER")) {
          return { rows: [{ committed: 10, abstained: 2 }] };
        }
        return { rows: [] };
      }
      end = pgEnd;
    }

    const pgResult = await mod.queryPostgresTurns({
      connectionString: "postgresql://u:p@host/db?sslmode=require",
      days: 7,
      loadPg: () => ({ Client: MockPgClient }),
    });
    expect(seenConnStr).toContain("sslmode=verify-full");
    expect(pgQueries[0]?.sql).toBe("SET SESSION CHARACTERISTICS AS TRANSACTION READ ONLY");
    expect(pgQueries[1]?.params).toEqual([7]);
    expect(pgResult.turnRows).toEqual([
      { state: "COMMITTED", responseClass: "DIRECT", timings: { retrieve: 50, plan: 600 } },
    ]);
    expect(pgResult.prevAbstainRate).toBe(0.2);
    expect(pgEnd).toHaveBeenCalledTimes(1);

    const mongoClose = vi.fn(async () => {});
    let seenCollection = "";
    let seenProjection: Record<string, unknown> | undefined;
    let seenCutoff: Date | undefined;

    class MockMongoClient {
      constructor(_uri: string, _cfg: Record<string, unknown>) {}
      async connect() {}
      db(name: string) {
        expect(name).toBe("posthumous_preview");
        return {
          collection(col: string) {
            seenCollection = col;
            return {
              find(filter: { createdAt?: { $gte?: Date } }, opts: { projection?: Record<string, unknown> }) {
                seenCutoff = filter.createdAt?.$gte;
                seenProjection = opts.projection;
                return {
                  async toArray() {
                    return [{ turnCount: 2, ttfaMs: 780, bargeInCutMs: 110 }];
                  },
                };
              },
            };
          },
        };
      }
      close = mongoClose;
    }

    const now = new Date("2026-12-06T00:00:00.000Z");
    const docs = await mod.queryMongoTalkMetrics({
      uri: `${"mongodb+"}srv://u:p@cluster/db`,
      dbName: "posthumous_preview",
      days: 7,
      now,
      loadMongo: () => ({ MongoClient: MockMongoClient }),
    });
    expect(seenCollection).toBe("talk_metrics");
    expect(seenProjection).toEqual(mod.LIVE_TALK_METRICS_PROJECTION);
    expect(seenCutoff?.toISOString()).toBe("2026-11-29T00:00:00.000Z");
    expect(docs).toEqual([
      { turnCount: 2, ttfaMs: 780, ttfaP95Ms: null, bargeInCutMs: 110, bargeInCutP95Ms: null },
    ]);
    expect(mongoClose).toHaveBeenCalledTimes(1);
  });
});
