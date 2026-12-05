#!/usr/bin/env node
/**
 * Automated Non-Destructive Neon PITR Restore Drill (Runbook RB-1, B08/B09, Threat T15).
 *
 * Creates an ephemeral read-only point-in-time branch (`pitr-drill-<timestamp>`) via the `neon` CLI,
 * extracts its connection URI into memory ONLY (never printed or persisted), executes five read-only
 * metadata integrity assertions via `pg`, ALWAYS deletes the ephemeral branch in a `finally` block,
 * and emits a zero-secret Markdown + JSON restore-proof certificate.
 *
 * Usage:
 *   node scripts/ops/restore-drill.mjs --dry-run
 *   node scripts/ops/restore-drill.mjs --project-id <id> --parent production --minutes-ago 5
 *   pnpm ops:restore-drill -- --dry-run
 */

import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { readdir, readFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const SCRIPT_DIR = dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = resolve(SCRIPT_DIR, "..", "..");
const MIGRATIONS_DIR = join(REPO_ROOT, "packages", "db", "migrations");
const EXPECTED_LATEST_MIGRATION = "0040_erasure_dag_and_export_orphan_sweep.sql";
const EPHEMERAL_BRANCH_PREFIX = "pitr-drill-";

function usage() {
  console.log(`Usage:
  node scripts/ops/restore-drill.mjs --dry-run [options]
  node scripts/ops/restore-drill.mjs [--project-id <id>] [--parent <branch>] [--minutes-ago <n>] [options]

Options:
  --dry-run                  Print the planned restore-drill sequence and checks without mutating Neon
  --project-id <id>          Neon project ID (defaults to NEON_PROJECT_ID or local .neon context)
  --parent <branch>          Parent branch name or ID (default: "production")
  --minutes-ago <n>          Point-in-time offset in minutes (default: 5; 0 targets current head)
  --point-in-time <iso>      Explicit ISO-8601 UTC PITR target (overrides --minutes-ago)
  --format <both|json|md>    Certificate output format (default: "both")
  --timeout <ms>             Postgres connection & statement timeout in ms (default: 30000)
  -h, --help                 Show this help text`);
}

function parseArgs(argv) {
  const opts = {
    dryRun: false,
    projectId: process.env.NEON_PROJECT_ID ?? "",
    parent: "production",
    minutesAgo: 5,
    pointInTime: "",
    format: "both",
    timeoutMs: 30_000,
    help: false,
  };

  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === "--") continue;
    if (arg === "-h" || arg === "--help") {
      opts.help = true;
    } else if (arg === "--dry-run") {
      opts.dryRun = true;
    } else if (arg === "--project-id" && argv[i + 1]) {
      opts.projectId = argv[++i];
    } else if (arg === "--parent" && argv[i + 1]) {
      opts.parent = argv[++i];
    } else if (arg === "--minutes-ago" && argv[i + 1]) {
      const parsed = Number(argv[++i]);
      if (!Number.isFinite(parsed) || parsed < 0 || parsed > 10_080) {
        throw new Error("--minutes-ago must be a number between 0 and 10080");
      }
      opts.minutesAgo = parsed;
    } else if (arg === "--point-in-time" && argv[i + 1]) {
      opts.pointInTime = argv[++i];
    } else if (arg === "--format" && argv[i + 1]) {
      const fmt = argv[++i].toLowerCase();
      if (!["both", "json", "md", "markdown"].includes(fmt)) {
        throw new Error("--format must be one of: both, json, md");
      }
      opts.format = fmt === "markdown" ? "md" : fmt;
    } else if (arg === "--timeout" && argv[i + 1]) {
      const parsed = Number(argv[++i]);
      if (!Number.isFinite(parsed) || parsed < 1000) {
        throw new Error("--timeout must be a number >= 1000");
      }
      opts.timeoutMs = Math.floor(parsed);
    } else {
      throw new Error(`Unknown or incomplete argument: ${arg}`);
    }
  }
  return opts;
}

/**
 * Scrubs connection strings, passwords, and API key prefixes so no secret can ever reach stdout/stderr.
 */
function redactSecrets(text) {
  if (!text) return "";
  return String(text)
    .replace(/postgres(?:ql)?:\/\/[^\s"'`<>]+/gi, "postgresql://[REDACTED]")
    .replace(/\b(?:npg_|napi_|AIza|nvapi-|sk-or-|sk_|AKIA)[A-Za-z0-9._-]+/g, "[REDACTED_KEY]")
    .replace(/(Bearer\s+)\S+/gi, "$1[REDACTED]")
    .replace(/((?:password|passwd|secret|token)\s*[:=]\s*)[^\s,;]+/gi, "$1[REDACTED]");
}

function formatBranchTimestamp(date) {
  return date.toISOString().replace(/[-:]/g, "").replace(/\.\d{3}Z$/, "Z");
}

function resolvePitrTarget(opts, now) {
  if (opts.pointInTime) {
    const parsed = new Date(opts.pointInTime);
    if (Number.isNaN(parsed.getTime())) {
      throw new Error(`Invalid --point-in-time ISO-8601 timestamp: ${opts.pointInTime}`);
    }
    return parsed.toISOString().replace(/\.\d{3}Z$/, "Z");
  }
  if (opts.minutesAgo === 0) return null;
  const target = new Date(now.getTime() - opts.minutesAgo * 60_000);
  return target.toISOString().replace(/\.\d{3}Z$/, "Z");
}

async function loadExpectedMigrations() {
  const names = (await readdir(MIGRATIONS_DIR))
    .filter((f) => /^\d{4}_[a-z0-9_]+\.sql$/.test(f))
    .sort();
  return Promise.all(
    names.map(async (name) => {
      const sql = await readFile(join(MIGRATIONS_DIR, name), "utf8");
      return {
        name,
        sha256: createHash("sha256").update(sql).digest("hex"),
      };
    }),
  );
}

function loadPgModule() {
  const require = createRequire(import.meta.url);
  const pgPath = require.resolve("pg", {
    paths: [REPO_ROOT, join(REPO_ROOT, "packages", "db")],
  });
  const mod = require(pgPath);
  return mod.default ?? mod;
}

function runNeonCli(args, { timeoutMs = 60_000, stdin } = {}) {
  const result = spawnSync("neon", args, {
    encoding: "utf8",
    input: stdin,
    timeout: timeoutMs,
    maxBuffer: 10 * 1024 * 1024,
  });

  if (result.error) {
    if (result.error.code === "ENOENT") {
      throw new Error("`neon` CLI not found on PATH. Install Neon CLI or run with --dry-run.");
    }
    throw new Error(`neon CLI failed to launch: ${redactSecrets(result.error.message)}`);
  }

  if (result.status !== 0) {
    const errSummary = redactSecrets(result.stderr || result.stdout || "")
      .split(/\r?\n/)
      .map((line) => line.trim())
      .filter(Boolean)
      .slice(-3)
      .join(" | ");
    throw new Error(`neon ${args.slice(0, 2).join(" ")} exited ${result.status}${errSummary ? `: ${errSummary}` : ""}`);
  }

  return result.stdout || "";
}

function parseJsonStrict(raw, context) {
  try {
    return JSON.parse(raw);
  } catch {
    throw new Error(`Failed to parse JSON output from ${context}`);
  }
}

function buildCreateCommand(opts, branchName, pitrTarget) {
  const args = ["branches", "create", "--name", branchName, "--type", "read_only"];
  if (opts.projectId) {
    args.push("--project-id", opts.projectId);
  }
  // In Neon CLI v9, `--parent` accepts either a branch name/id OR an ISO-8601 PITR timestamp
  // (which targets the project's default branch, `production`).
  if (pitrTarget && opts.parent === "production") {
    args.push("--parent", pitrTarget);
  } else {
    args.push("--parent", opts.parent);
  }
  args.push("--output", "json");
  return args;
}

function buildDeleteCommand(opts, branchIdentifier) {
  const args = ["branches", "delete", branchIdentifier];
  if (opts.projectId) {
    args.push("--project-id", opts.projectId);
  }
  args.push("--output", "json");
  return args;
}

function createEphemeralBranch(opts, branchName, pitrTarget) {
  // If targeting a non-default parent branch at a past timestamp, resolve its branch ID
  // and check whether it is the project's default branch.
  if (pitrTarget && opts.parent !== "production") {
    const listArgs = ["branches", "list"];
    if (opts.projectId) listArgs.push("--project-id", opts.projectId);
    listArgs.push("--output", "json");
    const listPayload = parseJsonStrict(runNeonCli(listArgs), "neon branches list");
    const branches = Array.isArray(listPayload) ? listPayload : (listPayload.branches ?? []);
    const matched = branches.find((b) => b.name === opts.parent || b.id === opts.parent);
    if (!matched) {
      throw new Error(`Parent branch "${opts.parent}" not found in Neon project`);
    }
    if (!matched.default) {
      if (!opts.projectId && !matched.project_id) {
        throw new Error("--project-id is required for PITR branching from a non-default parent branch");
      }
      const projectId = opts.projectId || matched.project_id;
      const body = JSON.stringify({
        branch: {
          name: branchName,
          parent_id: matched.id,
          parent_timestamp: pitrTarget,
        },
        endpoints: [{ type: "read_only" }],
      });
      const raw = runNeonCli(
        ["api", `/projects/${projectId}/branches`, "-X", "POST", "-H", "Content-Type: application/json", "-d", body],
        { timeoutMs: 90_000 },
      );
      return parseJsonStrict(raw, "neon api create branch");
    }
    // Non-"production" name is still the default branch: standard `neon branches create --parent <timestamp>` works.
    const args = ["branches", "create", "--name", branchName, "--type", "read_only", "--parent", pitrTarget];
    if (opts.projectId) args.push("--project-id", opts.projectId);
    args.push("--output", "json");
    return parseJsonStrict(runNeonCli(args, { timeoutMs: 90_000 }), "neon branches create");
  }

  const createArgs = buildCreateCommand(opts, branchName, pitrTarget);
  return parseJsonStrict(runNeonCli(createArgs, { timeoutMs: 90_000 }), "neon branches create");
}

function extractConnectionUri(createPayload, opts, branchId) {
  const fromCreate = createPayload?.connection_uris?.[0]?.connection_uri;
  if (typeof fromCreate === "string" && fromCreate.length > 0) {
    return fromCreate;
  }
  const csArgs = ["connection-string", branchId];
  if (opts.projectId) csArgs.push("--project-id", opts.projectId);
  const uri = runNeonCli(csArgs).trim();
  if (!uri || !/^postgres(?:ql)?:\/\//i.test(uri)) {
    throw new Error("Unable to extract connection URI for ephemeral PITR branch");
  }
  return uri;
}

function prepareDirectReadOnlyUri(rawUri) {
  const url = new URL(rawUri.replace("sslmode=require", "sslmode=verify-full"));
  url.hostname = url.hostname.replace("-pooler", "");
  if (!url.searchParams.has("sslmode")) {
    url.searchParams.set("sslmode", "verify-full");
  }
  return url.toString();
}

const PLANNED_CHECKS = [
  {
    id: "schema_migrations",
    name: "Schema migrations head & checksums",
    description: `Confirm applied count matches local migrations, latest is ${EXPECTED_LATEST_MIGRATION}, and zero SHA-256 drift`,
  },
  {
    id: "forced_rls",
    name: "Forced RLS on all protected tables",
    description: "Confirm every public base table (excluding schema_migrations) has relrowsecurity = true and relforcerowsecurity = true",
  },
  {
    id: "no_active_sessions_on_deleted_subjects",
    name: "Zero ACTIVE sessions on DELETED subjects",
    description: "Confirm zero rows in public.sessions with state = 'ACTIVE' joined to subjects with lifecycle_state = 'DELETED'",
  },
  {
    id: "deletion_ledger_integrity",
    name: "Deletion ledger integrity (Threat T15)",
    description: "Confirm every COMPLETED row in public.erasure_requests has a matching row in public.deletion_ledger",
  },
  {
    id: "roles_nobypassrls",
    name: "Application & worker roles NOBYPASSRLS",
    description: "Confirm posthumous_app and posthumous_worker exist and both have rolbypassrls = false",
  },
];

async function runVerificationAssertions(client, expectedMigrations) {
  const results = [];

  // 1. schema_migrations count, latest migration, and SHA-256 integrity (Invariant 2).
  {
    const { rows } = await client.query(
      "SELECT name, sha256 FROM public.schema_migrations ORDER BY name ASC",
    );
    const appliedMap = new Map(rows.map((r) => [r.name, r.sha256]));
    const latestApplied = rows.length > 0 ? rows[rows.length - 1].name : null;
    const expectedLatest = expectedMigrations.length > 0
      ? expectedMigrations[expectedMigrations.length - 1].name
      : EXPECTED_LATEST_MIGRATION;

    const missing = expectedMigrations.filter((m) => !appliedMap.has(m.name)).map((m) => m.name);
    const checksumMismatches = expectedMigrations
      .filter((m) => appliedMap.has(m.name) && appliedMap.get(m.name) !== m.sha256)
      .map((m) => m.name);

    const ok =
      rows.length === expectedMigrations.length &&
      latestApplied === expectedLatest &&
      missing.length === 0 &&
      checksumMismatches.length === 0;

    results.push({
      id: "schema_migrations",
      name: PLANNED_CHECKS[0].name,
      status: ok ? "PASS" : "FAIL",
      detail: ok
        ? `${rows.length}/${expectedMigrations.length} applied; latest=${latestApplied}; 0 checksum mismatches`
        : `applied=${rows.length} (expected ${expectedMigrations.length}), latest=${latestApplied ?? "none"} (expected ${expectedLatest}), missing=${missing.length}, checksumMismatches=${checksumMismatches.length}`,
      metrics: {
        appliedCount: rows.length,
        expectedCount: expectedMigrations.length,
        latestMigration: latestApplied,
        expectedLatestMigration: expectedLatest,
        missingCount: missing.length,
        checksumMismatchCount: checksumMismatches.length,
      },
    });
  }

  // 2. Forced RLS on all tenant/protected public tables.
  {
    const { rows } = await client.query(`
      SELECT c.relname, c.relrowsecurity, c.relforcerowsecurity
      FROM pg_class c
      JOIN pg_namespace n ON n.oid = c.relnamespace
      WHERE n.nspname = 'public'
        AND c.relkind = 'r'
        AND c.relname <> 'schema_migrations'
      ORDER BY c.relname ASC
    `);
    const unprotected = rows
      .filter((r) => !r.relrowsecurity || !r.relforcerowsecurity)
      .map((r) => r.relname);
    const ok = rows.length > 0 && unprotected.length === 0;

    results.push({
      id: "forced_rls",
      name: PLANNED_CHECKS[1].name,
      status: ok ? "PASS" : "FAIL",
      detail: ok
        ? `${rows.length}/${rows.length} public tables enforce ENABLE + FORCE RLS`
        : `${unprotected.length} unprotected table(s): ${unprotected.join(", ")}`,
      metrics: {
        totalProtectedTables: rows.length,
        unprotectedTableCount: unprotected.length,
        unprotectedTables: unprotected,
      },
    });
  }

  // 3. Zero active sessions on DELETED subjects.
  {
    const { rows } = await client.query(`
      SELECT
        count(*)::int AS active_on_deleted,
        (SELECT count(*)::int FROM public.subjects WHERE lifecycle_state = 'DELETED') AS deleted_subjects
      FROM public.sessions ses
      JOIN public.subjects sub ON sub.id = ses.subject_id
      WHERE sub.lifecycle_state = 'DELETED'
        AND ses.state = 'ACTIVE'
    `);
    const activeOnDeleted = Number(rows[0]?.active_on_deleted ?? 0);
    const deletedSubjects = Number(rows[0]?.deleted_subjects ?? 0);
    const ok = activeOnDeleted === 0;

    results.push({
      id: "no_active_sessions_on_deleted_subjects",
      name: PLANNED_CHECKS[2].name,
      status: ok ? "PASS" : "FAIL",
      detail: ok
        ? `0 ACTIVE sessions across ${deletedSubjects} DELETED subject(s)`
        : `found ${activeOnDeleted} ACTIVE session(s) on DELETED subject(s)`,
      metrics: {
        activeSessionsOnDeletedSubjects: activeOnDeleted,
        deletedSubjectCount: deletedSubjects,
      },
    });
  }

  // 4. deletion_ledger integrity (all COMPLETED erasure requests have matching ledger rows).
  {
    const { rows } = await client.query(`
      SELECT
        count(*)::int AS completed_requests,
        count(*) FILTER (
          WHERE NOT EXISTS (
            SELECT 1
            FROM public.deletion_ledger dl
            WHERE dl.erasure_request_id = er.id
               OR (dl.target_type = er.scope AND dl.target_id = er.target_id)
          )
        )::int AS missing_ledger_rows,
        (SELECT count(*)::int FROM public.deletion_ledger) AS total_ledger_rows
      FROM public.erasure_requests er
      WHERE er.state = 'COMPLETED'
    `);
    const completedRequests = Number(rows[0]?.completed_requests ?? 0);
    const missingLedgerRows = Number(rows[0]?.missing_ledger_rows ?? 0);
    const totalLedgerRows = Number(rows[0]?.total_ledger_rows ?? 0);
    const ok = missingLedgerRows === 0;

    results.push({
      id: "deletion_ledger_integrity",
      name: PLANNED_CHECKS[3].name,
      status: ok ? "PASS" : "FAIL",
      detail: ok
        ? `${completedRequests}/${completedRequests} COMPLETED erasure request(s) backed by deletion_ledger (${totalLedgerRows} ledger row(s))`
        : `${missingLedgerRows} of ${completedRequests} COMPLETED erasure request(s) missing deletion_ledger row`,
      metrics: {
        completedErasureRequests: completedRequests,
        missingLedgerRows,
        totalDeletionLedgerRows: totalLedgerRows,
      },
    });
  }

  // 5. posthumous_app and posthumous_worker roles have rolbypassrls = false.
  {
    const { rows } = await client.query(`
      SELECT rolname, rolbypassrls
      FROM pg_roles
      WHERE rolname IN ('posthumous_app', 'posthumous_worker')
      ORDER BY rolname ASC
    `);
    const roleMap = new Map(rows.map((r) => [r.rolname, Boolean(r.rolbypassrls)]));
    const expectedRoles = ["posthumous_app", "posthumous_worker"];
    const missingRoles = expectedRoles.filter((r) => !roleMap.has(r));
    const bypassRoles = expectedRoles.filter((r) => roleMap.get(r) === true);
    const ok = missingRoles.length === 0 && bypassRoles.length === 0;

    results.push({
      id: "roles_nobypassrls",
      name: PLANNED_CHECKS[4].name,
      status: ok ? "PASS" : "FAIL",
      detail: ok
        ? "posthumous_app (rolbypassrls=false), posthumous_worker (rolbypassrls=false)"
        : `missing=[${missingRoles.join(", ")}], bypassEnabled=[${bypassRoles.join(", ")}]`,
      metrics: {
        posthumous_app_bypassrls: roleMap.has("posthumous_app") ? roleMap.get("posthumous_app") : null,
        posthumous_worker_bypassrls: roleMap.has("posthumous_worker") ? roleMap.get("posthumous_worker") : null,
      },
    });
  }

  return results;
}

function renderMarkdownCertificate(cert) {
  const lines = [
    "# Neon PITR Restore-Proof Certificate (RB-1)",
    "",
    "| Field | Value |",
    "|---|---|",
    `| Mode | \`${cert.mode}\` |`,
    `| Overall status | **${cert.overallStatus}** |`,
    `| Executed at (UTC) | \`${cert.executedAt}\` |`,
    `| Duration | \`${cert.durationMs} ms\` |`,
    `| Parent branch | \`${cert.parentBranch}\` |`,
    `| PITR target (UTC) | \`${cert.pitrTarget}\` |`,
    `| Ephemeral branch | \`${cert.ephemeralBranch}\` |`,
    `| Ephemeral cleanup | \`${cert.cleanup.status}\` (${cert.cleanup.detail}) |`,
    "",
  ];

  if (cert.plannedSequence) {
    lines.push("## Planned Sequence (Dry Run — Zero Neon Mutations)", "");
    cert.plannedSequence.forEach((step, idx) => {
      lines.push(`${idx + 1}. ${step}`);
    });
    lines.push("");
  }

  lines.push("## Verification Assertions", "");
  lines.push("| # | Check | Status | Detail |");
  lines.push("|---|---|---|---|");
  cert.checks.forEach((chk, idx) => {
    lines.push(`| ${idx + 1} | \`${chk.id}\` | **${chk.status}** | ${chk.detail} |`);
  });

  if (cert.error) {
    lines.push("", `> **Error:** ${cert.error}`);
  }

  lines.push("", `> **Threat T15 note:** ${cert.t15Reminder}`);
  return lines.join("\n");
}

function emitCertificate(cert, format) {
  if (format === "json") {
    console.log(JSON.stringify(cert, null, 2));
    return;
  }
  if (format === "md") {
    console.log(renderMarkdownCertificate(cert));
    return;
  }
  console.log(renderMarkdownCertificate(cert));
  console.log("\n```json\n" + JSON.stringify(cert, null, 2) + "\n```");
}

async function main() {
  const startedAt = Date.now();
  const now = new Date();
  const opts = parseArgs(process.argv.slice(2));
  if (opts.help) {
    usage();
    process.exit(0);
  }

  const expectedMigrations = await loadExpectedMigrations();
  const latestLocalMigration = expectedMigrations.at(-1)?.name ?? EXPECTED_LATEST_MIGRATION;
  const pitrTarget = resolvePitrTarget(opts, now);
  const branchName = `${EPHEMERAL_BRANCH_PREFIX}${formatBranchTimestamp(now)}`;
  const t15Reminder =
    "In a real PITR recovery, compare production public.deletion_ledger against the restored branch and replay any erasures recorded after the PITR timestamp before promoting traffic.";

  if (opts.dryRun) {
    const createStep =
      pitrTarget && opts.parent !== "production"
        ? `Resolve parent branch \`${opts.parent}\` via \`neon branches list --output json\` and create read-only PITR branch \`${branchName}\` at \`${pitrTarget}\` (\`neon branches create\` if default branch, else \`neon api /projects/<id>/branches\`)`
        : `Create ephemeral read-only PITR branch: \`neon ${buildCreateCommand(opts, branchName, pitrTarget).join(" ")}\``;
    const deleteCmd = `neon ${buildDeleteCommand(opts, branchName).join(" ")}`;
    const cert = {
      certificateVersion: "1.0",
      mode: "dry-run",
      overallStatus: "DRY_RUN",
      executedAt: now.toISOString(),
      durationMs: Date.now() - startedAt,
      parentBranch: opts.parent,
      pitrTarget: pitrTarget ?? "HEAD",
      ephemeralBranch: branchName,
      expectedMigrations: {
        count: expectedMigrations.length,
        latest: latestLocalMigration,
      },
      plannedSequence: [
        createStep,
        "Extract connection URI from JSON response into process memory only (never logged or written to disk), strip `-pooler`, and enforce `sslmode=verify-full` + `SET SESSION CHARACTERISTICS AS TRANSACTION READ ONLY`",
        `Run 5 read-only SQL verification assertions via \`pg\` (migrations ${expectedMigrations.length} files up to \`${latestLocalMigration}\`, forced RLS, zero ACTIVE sessions on DELETED subjects, deletion_ledger integrity, NOBYPASSRLS roles)`,
        `Delete ephemeral branch unconditionally in \`finally\`: \`${deleteCmd}\``,
        "Emit structured Markdown + JSON restore-proof certificate with zero secrets",
      ],
      checks: PLANNED_CHECKS.map((chk) => ({
        id: chk.id,
        name: chk.name,
        status: "PLANNED",
        detail: chk.description,
      })),
      cleanup: {
        attempted: false,
        deleted: false,
        status: "SKIPPED_DRY_RUN",
        branchName,
        detail: "No branch created in dry-run mode",
      },
      t15Reminder,
    };

    emitCertificate(cert, opts.format);
    process.exit(0);
  }

  const pg = loadPgModule();
  let createdBranchId = null;
  let createdBranchName = null;
  let client = null;
  let checks = [];
  let runError = null;

  const cleanup = {
    attempted: false,
    deleted: false,
    status: "NOT_CREATED",
    branchName,
    branchId: null,
    detail: "Branch was not created",
  };

  const deleteEphemeralBranchSafe = () => {
    if (cleanup.attempted) return;
    const targetName = createdBranchName;
    const targetId = createdBranchId;
    if (!targetName && !targetId) return;
    if (targetName && !targetName.startsWith(EPHEMERAL_BRANCH_PREFIX)) {
      cleanup.attempted = true;
      cleanup.deleted = false;
      cleanup.status = "REFUSED_UNSAFE_NAME";
      cleanup.detail = `Refused to delete non-drill branch "${targetName}"`;
      return;
    }

    cleanup.attempted = true;
    cleanup.branchId = targetId;
    try {
      const deleteTarget = targetId || targetName;
      runNeonCli(buildDeleteCommand(opts, deleteTarget), { timeoutMs: 60_000 });
      cleanup.deleted = true;
      cleanup.status = "DELETED";
      cleanup.detail = `Ephemeral branch ${targetName ?? targetId} deleted`;
    } catch (err) {
      cleanup.deleted = false;
      cleanup.status = "CLEANUP_FAILED";
      cleanup.detail = `Manual cleanup required for ${targetName ?? targetId}: ${redactSecrets(
        err instanceof Error ? err.message : String(err),
      )}`;
    }
  };

  const onSignal = (signal) => {
    deleteEphemeralBranchSafe();
    console.error(`Restore drill interrupted by ${signal}; cleanup status: ${cleanup.status}`);
    process.exit(130);
  };
  process.once("SIGINT", onSignal);
  process.once("SIGTERM", onSignal);

  try {
    const createPayload = createEphemeralBranch(opts, branchName, pitrTarget);
    createdBranchId = createPayload?.branch?.id ?? null;
    createdBranchName = createPayload?.branch?.name ?? branchName;

    // Extract connection URI into local memory ONLY — never printed, never persisted.
    const rawUri = extractConnectionUri(createPayload, opts, createdBranchId || createdBranchName);
    const directUri = prepareDirectReadOnlyUri(rawUri);

    client = new pg.Client({
      connectionString: directUri,
      connectionTimeoutMillis: opts.timeoutMs,
      statement_timeout: opts.timeoutMs,
      query_timeout: opts.timeoutMs,
    });
    await client.connect();
    await client.query("SET SESSION CHARACTERISTICS AS TRANSACTION READ ONLY");

    checks = await runVerificationAssertions(client, expectedMigrations);
  } catch (err) {
    runError = redactSecrets(err instanceof Error ? err.message : String(err));
  } finally {
    process.off("SIGINT", onSignal);
    process.off("SIGTERM", onSignal);
    if (client) {
      await client.end().catch(() => {});
    }
    deleteEphemeralBranchSafe();
  }

  const allChecksPassed = !runError && checks.length === PLANNED_CHECKS.length && checks.every((c) => c.status === "PASS");
  const cleanupOk = cleanup.deleted || cleanup.status === "NOT_CREATED";
  const overallStatus = allChecksPassed && cleanupOk ? "PASS" : "FAIL";

  const cert = {
    certificateVersion: "1.0",
    mode: "live",
    overallStatus,
    executedAt: now.toISOString(),
    durationMs: Date.now() - startedAt,
    parentBranch: opts.parent,
    pitrTarget: pitrTarget ?? "HEAD",
    ephemeralBranch: createdBranchName ?? branchName,
    ephemeralBranchId: createdBranchId,
    checks,
    cleanup,
    ...(runError ? { error: runError } : {}),
    t15Reminder,
  };

  emitCertificate(cert, opts.format);
  process.exit(overallStatus === "PASS" ? 0 : 1);
}

main().catch((err) => {
  console.error(`Restore drill error: ${redactSecrets(err instanceof Error ? err.message : String(err))}`);
  process.exit(2);
});
