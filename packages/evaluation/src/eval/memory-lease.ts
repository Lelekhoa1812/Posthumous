import { LeaseStore } from "@posthumous/runtime";

/**
 * Named eval mock: an in-process stand-in for the Redis lease store, for eval runs that must not hold the shared Redis
 * credentials (for example a disposable sandbox). One eval process asks one turn at a time, so a Map is a faithful lock here.
 * Used only when EVAL_MEMORY_LEASE=1; production code never imports this file.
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

/** The lease store an eval run uses: Redis from the environment, or the in-process mock when EVAL_MEMORY_LEASE=1. */
export function evalLeases(prefix: string, env: NodeJS.ProcessEnv = process.env): LeaseStore {
  if (env.EVAL_MEMORY_LEASE === "1") return new LeaseStore(new MemoryLeaseRedis() as never, `${prefix}:`);
  return LeaseStore.fromEnv(prefix);
}
