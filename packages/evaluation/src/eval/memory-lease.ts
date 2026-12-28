import { LeaseStore } from "@posthumous/runtime";

/**
 * Named eval mock: an in-process stand-in for the Redis lease store, for eval runs that must not hold the shared Redis
 * credentials (for example a disposable sandbox). One eval process asks one turn at a time, so a Map is a faithful lock here.
 * The default for eval runs (see evalLeases); production code never imports this file.
 */
export class MemoryLeaseRedis {
  private readonly values = new Map<string, { value: string; expires: number }>();

  async set(key: string, value: string, opts: { nx?: boolean; px?: number }): Promise<"OK" | null> {
    const now = Date.now();
    const held = this.values.get(key);
    if (opts.nx && held && held.expires > now) return null;
    this.values.set(key, { value, expires: now + (opts.px ?? 60_000) });
    return "OK";
  }

  async eval(script: string, keys: string[], args: string[]): Promise<number> {
    const key = keys[0]!;
    const held = this.values.get(key);
    if (!held || held.value !== args[0]) return 0;
    if (script.includes("pexpire")) {
      held.expires = Date.now() + Number(args[1]);
      return 1;
    }
    this.values.delete(key);
    return 1;
  }
}

/**
 * The lease store an eval run uses: the in-process mock by default, or the shared Redis when EVAL_REDIS_LEASE=1.
 * Evals used the shared Upstash database by default until 2026-12-22, when hundreds of full runs (a set, renewals and a
 * release per turn) took the free plan past its 500,000-command monthly limit and production readiness and rate
 * limits started failing. An eval process asks one turn at a time, so the mock is a faithful lock; opt into Redis only
 * to test the lease itself. EVAL_MEMORY_LEASE=1 is still accepted and means the default.
 */
export function evalLeases(prefix: string, env: NodeJS.ProcessEnv = process.env): LeaseStore {
  if (env.EVAL_REDIS_LEASE === "1") {
    // The passed env is the authority: a unit test that omits the Redis keys must throw even when the host process has them.
    if (!env.UPSTASH_REDIS_REST_URL || !env.UPSTASH_REDIS_REST_TOKEN) {
      throw new Error("UPSTASH_REDIS_REST_URL / UPSTASH_REDIS_REST_TOKEN are not set");
    }
    return LeaseStore.fromEnv(prefix);
  }
  return new LeaseStore(new MemoryLeaseRedis() as never, `${prefix}:`);
}
