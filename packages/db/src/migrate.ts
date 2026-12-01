/**
 * Forward-only SQL migration runner.
 *
 * Migrations live in ../migrations as NNNN_name.sql and run in lexical order, each in its own transaction,
 * under a session advisory lock so concurrent deploys cannot interleave. Applied files are recorded with a
 * sha256; an applied file whose content later changes aborts the run instead of silently diverging.
 * Connects with the owner role (NEON_POSTGRES_URL_DIRECT, falling back to NEON_POSTGRES_URL) on the direct,
 * non-pooled endpoint.
 */
import { createHash } from "node:crypto";
import { readdir, readFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import pg from "pg";

const MIGRATIONS_DIR = join(dirname(fileURLToPath(import.meta.url)), "..", "migrations");
const LOCK_KEY = 7_300_451_202; // arbitrary, stable advisory-lock id for this app

export type MigrationFile = { name: string; sql: string; sha256: string };

export async function loadMigrations(dir = MIGRATIONS_DIR): Promise<MigrationFile[]> {
  const names = (await readdir(dir)).filter((f) => /^\d{4}_[a-z0-9_]+\.sql$/.test(f)).sort();
  return Promise.all(
    names.map(async (name) => {
      const sql = await readFile(join(dir, name), "utf8");
      return { name, sql, sha256: createHash("sha256").update(sql).digest("hex") };
    }),
  );
}

const neonEndpoint = (url: string) => new URL(url).hostname.replace("-pooler", "");

export function connectionString(env: NodeJS.ProcessEnv = process.env): string {
  const pooled = env.NEON_POSTGRES_URL;
  const direct = env.NEON_POSTGRES_URL_DIRECT;
  // Pointing NEON_POSTGRES_URL at the test branch must never fall through to a production direct URL.
  if (pooled && direct && neonEndpoint(pooled) !== neonEndpoint(direct)) {
    throw new Error("NEON_POSTGRES_URL_DIRECT and NEON_POSTGRES_URL target different endpoints; unset NEON_POSTGRES_URL_DIRECT");
  }
  const raw = direct || pooled;
  if (!raw) throw new Error("NEON_POSTGRES_URL is not set");
  // The run holds a session-level advisory lock. Through PgBouncer a killed run leaves that lock on a pooled
  // backend forever, so migrations always use the direct endpoint.
  const url = new URL(raw.replace("sslmode=require", "sslmode=verify-full"));
  url.hostname = neonEndpoint(url.toString());
  return url.toString();
}

export async function migrate(opts: { dryRun?: boolean; log?: (m: string) => void } = {}) {
  const log = opts.log ?? console.log;
  const client = new pg.Client({ connectionString: connectionString() });
  await client.connect();
  try {
    await client.query("select pg_advisory_lock($1)", [LOCK_KEY]);
    await client.query(`create table if not exists public.schema_migrations (
      name text primary key, sha256 text not null, applied_at timestamptz not null default now())`);
    const applied = new Map<string, string>(
      (await client.query<{ name: string; sha256: string }>("select name, sha256 from public.schema_migrations")).rows.map(
        (r) => [r.name, r.sha256],
      ),
    );
    const files = await loadMigrations();
    const pending: MigrationFile[] = [];
    for (const f of files) {
      const prior = applied.get(f.name);
      if (prior && prior !== f.sha256) throw new Error(`migration ${f.name} changed after it was applied`);
      if (!prior) pending.push(f);
    }
    for (const f of pending) {
      if (opts.dryRun) {
        log(`pending ${f.name}`);
        continue;
      }
      await client.query("begin");
      try {
        await client.query(f.sql);
        await client.query("insert into public.schema_migrations(name, sha256) values ($1, $2)", [f.name, f.sha256]);
        await client.query("commit");
        log(`applied ${f.name}`);
      } catch (e) {
        await client.query("rollback");
        throw new Error(`migration ${f.name} failed: ${(e as Error).message}`);
      }
    }
    return { applied: opts.dryRun ? [] : pending.map((p) => p.name), pending: opts.dryRun ? pending.map((p) => p.name) : [] };
  } finally {
    await client.query("select pg_advisory_unlock($1)", [LOCK_KEY]).catch(() => {});
    await client.end();
  }
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const cmd = process.argv[2] ?? "up";
  migrate({ dryRun: cmd === "status" })
    .then((r) => {
      if (cmd === "status") console.log(r.pending.length ? `${r.pending.length} pending` : "up to date");
    })
    .catch((e) => {
      console.error(e.message);
      process.exit(1);
    });
}
