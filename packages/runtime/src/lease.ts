import { randomUUID } from "node:crypto";
import { Redis } from "@upstash/redis";

const RENEW = `if redis.call('get', KEYS[1]) == ARGV[1] then return redis.call('pexpire', KEYS[1], ARGV[2]) else return 0 end`;
const RELEASE = `if redis.call('get', KEYS[1]) == ARGV[1] then return redis.call('del', KEYS[1]) else return 0 end`;

export type Lease = { key: string; token: string; ttlMs: number };

/**
 * Redis leases expire on their own, so a dead function needs no sweeper. A lease alone is not a fence:
 * callers pair it with the Postgres `turns.fence` counter so a stale holder's commit matches zero rows.
 */
export class LeaseStore {
  constructor(private readonly redis: Redis, private readonly prefix = "rt:lease:") {}

  static fromEnv(prefix?: string): LeaseStore {
    const url = process.env.UPSTASH_REDIS_REST_URL;
    const token = process.env.UPSTASH_REDIS_REST_TOKEN;
    if (!url || !token) throw new Error("UPSTASH_REDIS_REST_URL / UPSTASH_REDIS_REST_TOKEN are not set");
    return new LeaseStore(new Redis({ url, token, automaticDeserialization: false }), prefix);
  }

  async acquire(name: string, ttlMs: number, token: string = randomUUID()): Promise<Lease | null> {
    const key = this.prefix + name;
    const ok = await this.redis.set(key, token, { nx: true, px: ttlMs });
    return ok === "OK" ? { key, token, ttlMs } : null;
  }

  async renew(lease: Lease): Promise<boolean> {
    return Number(await this.redis.eval(RENEW, [lease.key], [lease.token, String(lease.ttlMs)])) === 1;
  }

  async release(lease: Lease): Promise<boolean> {
    return Number(await this.redis.eval(RELEASE, [lease.key], [lease.token])) === 1;
  }
}
