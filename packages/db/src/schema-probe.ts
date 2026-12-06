import { sql } from "kysely";
import type { Tx } from "./index";

const ABSENT_TTL_MS = 30_000;
const PRESENT_TTL_MS = 300_000;

type CacheEntry = { present: boolean; expiresAt: number };

const cache = new Map<string, CacheEntry>();

export function resetSchemaProbeCache(): void {
  cache.clear();
}

/**
 * Transaction-safe probe for additive columns introduced by migration 0039 (`segments.context_header`
 * and `retrieval_units.context_header`). Uses `pg_catalog.pg_attribute` (readable by `posthumous_app`
 * and `posthumous_worker` under forced RLS) rather than catching PG `42703`, because an error inside
 * a transaction without a savepoint aborts the transaction.
 */
export async function hasContextHeaderColumns(tx: Tx): Promise<boolean> {
  const key = "0039:context_header";
  const now = Date.now();
  const hit = cache.get(key);
  if (hit && hit.expiresAt > now) return hit.present;

  const res = await sql<{ count: number }>`
    select count(*)::int as count
    from pg_catalog.pg_attribute a
    join pg_catalog.pg_class c on c.oid = a.attrelid
    join pg_catalog.pg_namespace n on n.oid = c.relnamespace
    where n.nspname = 'public'
      and c.relname in ('segments', 'retrieval_units')
      and a.attname = 'context_header'
      and not a.attisdropped
  `.execute(tx);

  const present = Number(res.rows[0]?.count ?? 0) === 2;
  cache.set(key, {
    present,
    expiresAt: now + (present ? PRESENT_TTL_MS : ABSENT_TTL_MS),
  });
  return present;
}

/**
 * Transaction-safe probe for additive columns introduced by migration 0042 (`step_up_challenges.session_fingerprint`
 * and `step_up_grants.session_fingerprint`). Uses `pg_catalog.pg_attribute` (readable by `posthumous_app` and
 * `posthumous_worker` under forced RLS) rather than catching PG `42703`, because an error inside a transaction
 * without a savepoint aborts the transaction.
 */
export async function hasStepUpSessionColumns(tx: Tx): Promise<boolean> {
  const key = "0042:step_up_session_fingerprint";
  const now = Date.now();
  const hit = cache.get(key);
  if (hit && hit.expiresAt > now) return hit.present;

  const res = await sql<{ count: number }>`
    select count(*)::int as count
    from pg_catalog.pg_attribute a
    join pg_catalog.pg_class c on c.oid = a.attrelid
    join pg_catalog.pg_namespace n on n.oid = c.relnamespace
    where n.nspname = 'public'
      and c.relname in ('step_up_challenges', 'step_up_grants')
      and a.attname = 'session_fingerprint'
      and not a.attisdropped
  `.execute(tx);

  const present = Number(res.rows[0]?.count ?? 0) === 2;
  cache.set(key, {
    present,
    expiresAt: now + (present ? PRESENT_TTL_MS : ABSENT_TTL_MS),
  });
  return present;
}

/**
 * Transaction-safe probe for the `app.subject_consent_states(uuid)` helper introduced by migration 0045.
 * Uses `pg_catalog.pg_proc` rather than catching PG `42883` so an active transaction is never aborted on an
 * unmigrated database.
 */
export async function hasSubjectConsentStatesFn(tx: Tx): Promise<boolean> {
  const key = "0045:subject_consent_states";
  const now = Date.now();
  const hit = cache.get(key);
  if (hit && hit.expiresAt > now) return hit.present;

  const res = await sql<{ count: number }>`
    select count(*)::int as count
    from pg_catalog.pg_proc p
    join pg_catalog.pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'app'
      and p.proname = 'subject_consent_states'
  `.execute(tx);

  const present = Number(res.rows[0]?.count ?? 0) >= 1;
  cache.set(key, {
    present,
    expiresAt: now + (present ? PRESENT_TTL_MS : ABSENT_TTL_MS),
  });
  return present;
}
