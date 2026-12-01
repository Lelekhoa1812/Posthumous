import { attachDatabasePool } from "@vercel/functions";
import { getPool } from "@posthumous/db";

let attached = false;

/** Shared pg pool. On Vercel, idle clients drain before the instance freezes. */
export function appPool() {
  const pool = getPool();
  if (!attached && process.env.VERCEL) {
    attachDatabasePool(pool);
    attached = true;
  }
  return pool;
}
