import { Redis } from "@upstash/redis";
import { OVERLOAD_BASE_S, OVERLOAD_MAX_S, OVERLOAD_WINDOW_S, RETIRE_STRIKE_TTL_S, retireSeconds } from "../constants";
import type { Provider } from "../catalog";
import { sleep } from "../sleep";
import type { AcquireResult, RouterStateStore } from "./types";
import { ACQUIRE_LUA } from "./lua";

export class RedisStateStore implements RouterStateStore {
  readonly namespace: string;
  private redis: Redis;
  private acquireSha: string | null = null;

  constructor(namespace: string, redis?: Redis) {
    this.namespace = namespace;
    const url = process.env.UPSTASH_REDIS_REST_URL;
    const token = process.env.UPSTASH_REDIS_REST_TOKEN;
    this.redis = redis ?? new Redis({ url: url!, token: token!, signal: () => AbortSignal.timeout(2_000) });
  }

  private k(provider: string, ...parts: string[]): string {
    return `rt:${this.namespace}:${provider}:${parts.join(":")}`;
  }

  private async evalAcquire(
    provider: Provider,
    model: string,
    keyFps: string[],
    rpm: number,
    nowMs: number,
  ): Promise<AcquireResult> {
    const args = [
      this.namespace,
      provider.name,
      model,
      String(rpm),
      String(nowMs),
      String(keyFps.length),
      ...keyFps,
      provider.sharedQuota ? "1" : "0",
    ];
    let result: [number, string];
    try {
      if (this.acquireSha) {
        result = (await this.redis.evalsha(this.acquireSha, [], args)) as [number, string];
      } else {
        result = (await this.redis.eval(ACQUIRE_LUA, [], args)) as [number, string];
        const sha = await this.redis.scriptLoad(ACQUIRE_LUA);
        this.acquireSha = sha;
      }
    } catch {
      result = (await this.redis.eval(ACQUIRE_LUA, [], args)) as [number, string];
    }
    if (Number(result[0]) === 1) return { fp: String(result[1]), readyAtMs: nowMs };
    return { fp: null, readyAtMs: Number(result[1]) };
  }

  async acquire(params: {
    provider: Provider;
    model: string;
    keyFps: string[];
    rpm: number;
    nowMs: number;
    deadlineMs: number;
    sharedPaceId?: string;
    signal?: AbortSignal;
  }): Promise<AcquireResult> {
    void params.sharedPaceId;
    const shuffled = [...params.keyFps];
    for (let i = shuffled.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [shuffled[i], shuffled[j]] = [shuffled[j]!, shuffled[i]!];
    }
    let clock = params.nowMs;
    while (clock < params.deadlineMs) {
      if (params.signal?.aborted) return { fp: null, readyAtMs: clock };
      const r = await this.evalAcquire(params.provider, params.model, shuffled, params.rpm, clock);
      if (r.fp) {
        if (params.signal?.aborted) {
          await this.release({ provider: params.provider, fp: r.fp });
          return { fp: null, readyAtMs: clock };
        }
        return r;
      }
      if (params.signal?.aborted) return { fp: null, readyAtMs: r.readyAtMs };
      if (r.readyAtMs > params.deadlineMs) return r;
      const wait = Math.min(50, Math.max(1, r.readyAtMs - clock), Math.max(0, params.deadlineMs - clock));
      if (wait <= 0) return r;
      await sleep(wait, params.signal);
      if (params.signal?.aborted) return { fp: null, readyAtMs: r.readyAtMs };
      clock = Date.now();
    }
    return { fp: null, readyAtMs: params.deadlineMs };
  }

  async release(params: { provider: Provider; fp: string }): Promise<void> {
    const key = this.k(params.provider.name, "inflight", params.fp);
    const v = await this.redis.decr(key);
    if (v < 0) await this.redis.set(key, 0, { ex: 300 });
  }

  async cool(params: {
    provider: Provider;
    fp: string;
    model: string;
    seconds: number;
    nowMs: number;
    allFps?: string[];
  }): Promise<void> {
    const until = params.nowMs + params.seconds * 1000;
    const fps = params.allFps ?? [params.fp];
    await Promise.all(
      fps.map((fp) =>
        this.redis.set(this.k(params.provider.name, "cool", fp, params.model), until, {
          px: params.seconds * 1000 + 1000,
        }),
      ),
    );
  }

  async retire(params: { provider: Provider; fp: string; nowMs: number }): Promise<void> {
    const strikeKey = this.k(params.provider.name, "strikes", params.fp);
    const strike = Number(await this.redis.incr(strikeKey));
    await this.redis.expire(strikeKey, RETIRE_STRIKE_TTL_S);
    const seconds = retireSeconds(strike);
    await this.redis.set(this.k(params.provider.name, "bad", params.fp), params.nowMs + seconds * 1000, { ex: seconds });
  }

  async demote(params: { provider: Provider; model: string; untilMs: number }): Promise<void> {
    const ttl = Math.max(1, Math.ceil((params.untilMs - Date.now()) / 1000));
    await this.redis.set(this.k(params.provider.name, "demote", params.model), params.untilMs, { ex: ttl });
  }

  async demotedUntil(params: { provider: Provider; model: string; nowMs: number }): Promise<number> {
    const v = await this.redis.get<number>(this.k(params.provider.name, "demote", params.model));
    return v ?? 0;
  }

  async overloadDuration(params: { provider: Provider; model: string; nowMs: number }): Promise<number> {
    const hkey = this.k(params.provider.name, "overload", params.model);
    const prev = await this.redis.hgetall<Record<string, string>>(hkey);
    let count = 1;
    const last = prev?.last ? Number(prev.last) : 0;
    const prevCount = prev?.count ? Number(prev.count) : 0;
    if (last && params.nowMs - last <= OVERLOAD_WINDOW_S * 1000) count = prevCount + 1;
    await this.redis.hset(hkey, { count: String(count), last: String(params.nowMs) });
    await this.redis.expire(hkey, OVERLOAD_WINDOW_S);
    return Math.min(OVERLOAD_MAX_S, OVERLOAD_BASE_S * 2 ** (count - 1));
  }

  async clearOverload(params: { provider: Provider; model: string }): Promise<void> {
    await this.redis.del(this.k(params.provider.name, "overload", params.model));
  }

  async isRetired(params: { provider: Provider; fp: string; nowMs: number }): Promise<boolean> {
    const v = await this.redis.get<number>(this.k(params.provider.name, "bad", params.fp));
    return (v ?? 0) > params.nowMs;
  }

  async deleteNamespace(): Promise<void> {
    let cursor = 0;
    do {
      const pattern = `rt:${this.namespace}:*`;
      const keys: string[] = [];
      const scan = await this.redis.scan(cursor, { match: pattern, count: 100 });
      cursor = Number(scan[0]);
      keys.push(...(scan[1] as string[]));
      if (keys.length) await this.redis.del(...keys);
    } while (cursor !== 0);
  }
}