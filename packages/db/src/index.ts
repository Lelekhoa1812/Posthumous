/**
 * Database access. Request and job code never touches the pool directly: it runs inside `withActor` or `withJob`,
 * which open a transaction, drop to a NOBYPASSRLS role and set the verified scope transaction-locally.
 * `withOwner` is for migrations, seeding and operator scripts only.
 */
import {
  DummyDriver,
  Kysely,
  PostgresAdapter,
  PostgresDialect,
  PostgresIntrospector,
  PostgresQueryCompiler,
  sql,
  type RawBuilder,
  type Transaction,
} from "kysely";
import pg from "pg";
import type { DB } from "./types";
import { resetSchemaProbeCache } from "./schema-probe";

export type { DB } from "./types";
export { sql } from "kysely";

const compileOnly = new Kysely<DB>({
  dialect: {
    createAdapter: () => new PostgresAdapter(),
    createDriver: () => new DummyDriver(),
    createIntrospector: (db) => new PostgresIntrospector(db),
    createQueryCompiler: () => new PostgresQueryCompiler(),
  },
});

/** The SQL text a raw statement sends to the server, with `$n` placeholders. No connection is opened. Proof tests assert on it. */
export function compileSqlText(query: RawBuilder<unknown>): string {
  return query.compile(compileOnly).sql;
}
export {
  hasAcceptInvitationTableReturn,
  hasContextHeaderColumns,
  hasErasureTaskDeletedCount,
  hasStepUpSessionColumns,
  hasSubjectConsentStatesFn,
  resetSchemaProbeCache,
} from "./schema-probe";
export type Tx = Transaction<DB>;

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

let pool: pg.Pool | undefined;
let db: Kysely<DB> | undefined;

// int8 (bigint) as JS number: epochs and counters stay far below 2^53.
pg.types.setTypeParser(20, (v) => Number(v));

export function getPool(): pg.Pool {
  if (!pool) {
    const raw = process.env.NEON_POSTGRES_URL;
    if (!raw) throw new Error("NEON_POSTGRES_URL is not set");
    const connectionString = raw.replace("sslmode=require", "sslmode=verify-full");
    pool = new pg.Pool({
      connectionString,
      max: Number(process.env.PG_POOL_MAX ?? 5),
      idleTimeoutMillis: 5_000,
      connectionTimeoutMillis: 30_000,
    });
    pool.on("error", () => {
      /* idle client errors are recycled by the pool */
    });
    // A client checked out for a query emits its own 'error' (e.g. a dropped TLS socket). With no listener on
    // that client, Node treats it as unhandled and kills the process. The query in flight rejects with the same
    // error, so the caller still sees the failure.
    pool.on("connect", (client) => {
      client.on("error", () => {
        /* surfaced through the rejected query */
      });
    });
  }
  return pool;
}

export function getDb(): Kysely<DB> {
  if (!db) db = new Kysely<DB>({ dialect: new PostgresDialect({ pool: getPool() }) });
  return db;
}

export async function closeDb(): Promise<void> {
  resetSchemaProbeCache();
  await db?.destroy();
  db = undefined;
  pool = undefined;
}

function assertUuid(v: string, name: string): string {
  if (!UUID_RE.test(v)) throw new Error(`${name} must be a uuid`);
  return v;
}

/**
 * Server-side time limit for one statement, set per transaction because the pooled connection refuses it as a startup
 * option. A stuck query or lock wait fails instead of holding the request and a pool slot. Jobs get longer: erasure and
 * export touch a whole memorial.
 */
const REQUEST_STATEMENT_TIMEOUT_MS = "15000";
const JOB_STATEMENT_TIMEOUT_MS = "120000";

export type ActorScope = { accountId: string; traceId?: string };
export type JobScope = { workspaceId: string; subjectId?: string | null; jobId?: string };

/**
 * Run `fn` as the verified account under posthumous_app RLS.
 * Role and account id are one statement. The account CTE runs first, then the role CTE.
 * `set_config('role', ..., true)` is SET LOCAL ROLE. RLS stays forced for `fn`.
 */
export async function withActor<T>(scope: ActorScope, fn: (tx: Tx) => Promise<T>): Promise<T> {
  const accountId = assertUuid(scope.accountId, "accountId");
  return getDb().transaction().execute(async (tx) => {
    await sql`
      with account as (
        select set_config('app.account_id', ${accountId}, true) as account_id,
          set_config('statement_timeout', ${REQUEST_STATEMENT_TIMEOUT_MS}, true) as statement_timeout
      ),
      role as (
        select set_config('role', 'posthumous_app', true) as role
        from account
      )
      select account.account_id, role.role from account, role
    `.execute(tx);
    return fn(tx);
  });
}

/** Run `fn` as a durable job scoped to one workspace (and optionally one subject) under posthumous_worker RLS. */
export async function withJob<T>(scope: JobScope, fn: (tx: Tx) => Promise<T>): Promise<T> {
  const ws = assertUuid(scope.workspaceId, "workspaceId");
  const subj = scope.subjectId ? assertUuid(scope.subjectId, "subjectId") : "";
  return getDb().transaction().execute(async (tx) => {
    await sql`set local role posthumous_worker`.execute(tx);
    await sql`select set_config('app.job_workspace_id', ${ws}, true), set_config('app.job_subject_id', ${subj}, true), set_config('statement_timeout', ${JOB_STATEMENT_TIMEOUT_MS}, true)`.execute(tx);
    return fn(tx);
  });
}

/** Signed-out request code: the app role with no account, so RLS shows no rows and only granted definer functions run. */
export async function withAnonymous<T>(fn: (tx: Tx) => Promise<T>): Promise<T> {
  return getDb().transaction().execute(async (tx) => {
    await sql`select set_config('role', 'posthumous_app', true), set_config('statement_timeout', ${REQUEST_STATEMENT_TIMEOUT_MS}, true)`.execute(tx);
    return fn(tx);
  });
}

/** Account resolution happens before an account id exists, so it runs as the app role with no actor set. */
export async function resolveAccount(identity: { issuer: string; sub: string; email: string | null; name: string | null }): Promise<string> {
  return getDb().transaction().execute(async (tx) => {
    await sql`select set_config('role', 'posthumous_app', true), set_config('statement_timeout', ${REQUEST_STATEMENT_TIMEOUT_MS}, true)`.execute(tx);
    const r = await sql<{ id: string }>`select app.upsert_account(${identity.issuer}, ${identity.sub}, ${identity.email}, ${identity.name}) as id`.execute(tx);
    const id = r.rows[0]?.id;
    if (!id) throw new Error("account resolution failed");
    return id;
  });
}

/** Owner connection (BYPASSRLS). Migrations, seeds and operator scripts only; never request handlers. */
export async function withOwner<T>(fn: (tx: Tx) => Promise<T>): Promise<T> {
  return getDb().transaction().execute(fn);
}
