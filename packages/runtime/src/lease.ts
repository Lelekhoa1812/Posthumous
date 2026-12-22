import { randomUUID } from "node:crypto";
import { Redis } from "@upstash/redis";

const RENEW = `if redis.call('get', KEYS[1]) == ARGV[1] then return redis.call('pexpire', KEYS[1], ARGV[2]) else return 0 end`;
const RELEASE = `if redis.call('get', KEYS[1]) == ARGV[1] then return redis.call('del', KEYS[1]) else return 0 end`;

export type Lease = {
  key: string; token: string; ttlMs: number;
  /** Set when Redis refused: nothing is held there, and the Postgres fence alone guards the turn. */
  fenceOnly?: true;
};

const REDIS_TIMEOUT_MS = 2_000;

/** Mirrors `@posthumous/store-scope`'s `redisKeyNamespace` without introducing a cross-package cycle. */
export function leaseRedisNamespace(env: Record<string, string | undefined> = process.env): string {
  const explicit = env.STORE_SCOPE?.trim();
  const vercel = env.VERCEL_ENV?.trim();
  const scope =
    explicit === "preview" || explicit === "production"
      ? explicit
      : vercel === "production"
        ? "production"
        : "preview";
  if (vercel === "preview" && scope !== "preview") {
    throw new Error("STORE_SCOPE must be preview when VERCEL_ENV is preview");
  }
  if (vercel === "production" && scope !== "production") {
    throw new Error("STORE_SCOPE must be production when VERCEL_ENV is production");
  }
  return scope;
}

/**
 * Redis leases expire on their own, so a dead function needs no sweeper. A lease alone is not a fence:
 * callers pair it with the Postgres `turns.fence` counter so a stale holder's commit matches zero rows.
 */
export class LeaseStore {
  private readonly prefix: string;

  constructor(private readonly redis: Redis, prefix?: string) {
    this.prefix = prefix ?? `rt:${leaseRedisNamespace()}:lease:`;
  }

  static fromEnv(prefix?: string): LeaseStore {
    const url = process.env.UPSTASH_REDIS_REST_URL;
    const token = process.env.UPSTASH_REDIS_REST_TOKEN;
    if (!url || !token) throw new Error("UPSTASH_REDIS_REST_URL / UPSTASH_REDIS_REST_TOKEN are not set");
    return new LeaseStore(
      new Redis({
        url,
        token,
        automaticDeserialization: false,
        signal: () => AbortSignal.timeout(REDIS_TIMEOUT_MS),
      }),
      prefix,
    );
  }

  async acquire(name: string, ttlMs: number, token: string = randomUUID()): Promise<Lease | null> {
    const key = this.prefix + name;
    const ok = await this.redis.set(key, token, { nx: true, px: ttlMs });
    return ok === "OK" ? { key, token, ttlMs } : null;
  }

  async renew(lease: Lease): Promise<boolean> {
    if (lease.fenceOnly) return true;
    return Number(await this.redis.eval(RENEW, [lease.key], [lease.token, String(lease.ttlMs)])) === 1;
  }

  async release(lease: Lease): Promise<boolean> {
    if (lease.fenceOnly) return true;
    return Number(await this.redis.eval(RELEASE, [lease.key], [lease.token])) === 1;
  }
}
