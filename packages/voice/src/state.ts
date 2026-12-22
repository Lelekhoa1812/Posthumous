import { Redis } from "@upstash/redis";
import type { SpeechProvider } from "./keys";

/** Pool scopes cool independently: a quota on synthesis must not stop transcription on the same key. */
export type KeyScope = "stt" | "tts" | "clone" | "asr" | "all";

/** Holds key fingerprints, timestamps and booleans only. Never audio, text or secrets. */
export interface KeyStateStore {
  coolUntil(provider: SpeechProvider, fp: string, scope: KeyScope): Promise<number>;
  cool(provider: SpeechProvider, fp: string, scope: KeyScope, untilMs: number): Promise<void>;
  acquire(provider: SpeechProvider, fp: string, maxInflight: number): Promise<boolean>;
  release(provider: SpeechProvider, fp: string): Promise<void>;
  getFact(provider: SpeechProvider, fp: string, name: string): Promise<number | null>;
  setFact(provider: SpeechProvider, fp: string, name: string, value: number, ttlSeconds: number): Promise<void>;
}

const INFLIGHT_TTL_S = 120;

export class MemoryKeyStateStore implements KeyStateStore {
  private cools = new Map<string, number>();
  private inflight = new Map<string, number>();
  private facts = new Map<string, { value: number; expiresAt: number }>();
  constructor(private readonly now: () => number = Date.now) {}

  async coolUntil(provider: SpeechProvider, fp: string, scope: KeyScope): Promise<number> {
    const own = this.cools.get(`${provider}:${fp}:${scope}`) ?? 0;
    const all = this.cools.get(`${provider}:${fp}:all`) ?? 0;
    const until = Math.max(own, all);
    return until > this.now() ? until : 0;
  }

  async cool(provider: SpeechProvider, fp: string, scope: KeyScope, untilMs: number): Promise<void> {
    const k = `${provider}:${fp}:${scope}`;
    this.cools.set(k, Math.max(this.cools.get(k) ?? 0, untilMs));
  }

  async acquire(provider: SpeechProvider, fp: string, maxInflight: number): Promise<boolean> {
    const k = `${provider}:${fp}`;
    const n = this.inflight.get(k) ?? 0;
    if (n >= maxInflight) return false;
    this.inflight.set(k, n + 1);
    return true;
  }

  async release(provider: SpeechProvider, fp: string): Promise<void> {
    const k = `${provider}:${fp}`;
    this.inflight.set(k, Math.max(0, (this.inflight.get(k) ?? 0) - 1));
  }

  async getFact(provider: SpeechProvider, fp: string, name: string): Promise<number | null> {
    const f = this.facts.get(`${provider}:${fp}:${name}`);
    if (!f || f.expiresAt <= this.now()) return null;
    return f.value;
  }

  async setFact(provider: SpeechProvider, fp: string, name: string, value: number, ttlSeconds: number): Promise<void> {
    this.facts.set(`${provider}:${fp}:${name}`, { value, expiresAt: this.now() + ttlSeconds * 1000 });
  }
}

export class RedisKeyStateStore implements KeyStateStore {
  private redis: Redis;
  constructor(
    private readonly namespace: string,
    redis?: Redis,
  ) {
    this.redis =
      redis ??
      new Redis({
        url: process.env.UPSTASH_REDIS_REST_URL ?? "",
        token: process.env.UPSTASH_REDIS_REST_TOKEN ?? "",
        signal: () => AbortSignal.timeout(2_000),
      });
  }

  private k(provider: SpeechProvider, fp: string, ...parts: string[]): string {
    return `vx:${this.namespace}:${provider}:${fp}:${parts.join(":")}`;
  }

  async coolUntil(provider: SpeechProvider, fp: string, scope: KeyScope): Promise<number> {
    const [own, all] = await this.redis.mget<(number | null)[]>(
      this.k(provider, fp, "cool", scope),
      this.k(provider, fp, "cool", "all"),
    );
    const until = Math.max(Number(own ?? 0), Number(all ?? 0));
    return until > Date.now() ? until : 0;
  }

  async cool(provider: SpeechProvider, fp: string, scope: KeyScope, untilMs: number): Promise<void> {
    const ms = untilMs - Date.now();
    if (ms <= 0) return;
    await this.redis.set(this.k(provider, fp, "cool", scope), untilMs, { px: ms + 1000 });
  }

  async acquire(provider: SpeechProvider, fp: string, maxInflight: number): Promise<boolean> {
    const key = this.k(provider, fp, "inflight");
    const n = await this.redis.incr(key);
    await this.redis.expire(key, INFLIGHT_TTL_S);
    if (n <= maxInflight) return true;
    await this.redis.decr(key);
    return false;
  }

  async release(provider: SpeechProvider, fp: string): Promise<void> {
    const key = this.k(provider, fp, "inflight");
    const n = await this.redis.decr(key);
    if (n < 0) await this.redis.set(key, 0, { ex: INFLIGHT_TTL_S });
  }

  async getFact(provider: SpeechProvider, fp: string, name: string): Promise<number | null> {
    const v = await this.redis.get<number>(this.k(provider, fp, "fact", name));
    return v === null || v === undefined ? null : Number(v);
  }

  async setFact(provider: SpeechProvider, fp: string, name: string, value: number, ttlSeconds: number): Promise<void> {
    await this.redis.set(this.k(provider, fp, "fact", name), value, { ex: Math.max(1, Math.round(ttlSeconds)) });
  }

  async deleteNamespace(): Promise<void> {
    let cursor = 0;
    do {
      const [next, keys] = await this.redis.scan(cursor, { match: `vx:${this.namespace}:*`, count: 100 });
      cursor = Number(next);
      if (keys.length) await this.redis.del(...(keys as string[]));
    } while (cursor !== 0);
  }
}

/** After Redis refuses a command, this long passes before it is asked again. */
const REDIS_RETRY_MS = 30_000;

/**
 * Shared voice-key state, with this server's own memory standing in while Redis refuses (quota spent, outage, timeout).
 * Cooling and slot counts only save quota and time, so losing the shared view for a while is better than losing her voice.
 */
export class FallbackKeyStateStore implements KeyStateStore {
  private downUntil = 0;
  /** Slots taken in memory, by key: their release must go back to memory, or the slot would leak. */
  private localSlots = new Map<string, number>();

  constructor(
    private readonly primary: KeyStateStore,
    private readonly now: () => number = Date.now,
    private readonly local: KeyStateStore = new MemoryKeyStateStore(now),
  ) {}

  private async via<T>(shared: () => Promise<T>, own: () => Promise<T>): Promise<T> {
    if (this.now() < this.downUntil) return own();
    try {
      return await shared();
    } catch (err) {
      this.downUntil = this.now() + REDIS_RETRY_MS;
      console.error("redis_fallback", { store: "voice_keys", name: err instanceof Error ? err.name : "unknown" });
      return own();
    }
  }

  coolUntil(provider: SpeechProvider, fp: string, scope: KeyScope): Promise<number> {
    return this.via(() => this.primary.coolUntil(provider, fp, scope), () => this.local.coolUntil(provider, fp, scope));
  }

  cool(provider: SpeechProvider, fp: string, scope: KeyScope, untilMs: number): Promise<void> {
    return this.via(() => this.primary.cool(provider, fp, scope, untilMs), () => this.local.cool(provider, fp, scope, untilMs));
  }

  acquire(provider: SpeechProvider, fp: string, maxInflight: number): Promise<boolean> {
    return this.via(
      () => this.primary.acquire(provider, fp, maxInflight),
      async () => {
        const ok = await this.local.acquire(provider, fp, maxInflight);
        const k = `${provider}:${fp}`;
        if (ok) this.localSlots.set(k, (this.localSlots.get(k) ?? 0) + 1);
        return ok;
      },
    );
  }

  async release(provider: SpeechProvider, fp: string): Promise<void> {
    const k = `${provider}:${fp}`;
    const held = this.localSlots.get(k) ?? 0;
    if (held > 0) {
      this.localSlots.set(k, held - 1);
      return this.local.release(provider, fp);
    }
    // A slot Redis could not take back expires there on its own.
    return this.via(() => this.primary.release(provider, fp), async () => undefined);
  }

  getFact(provider: SpeechProvider, fp: string, name: string): Promise<number | null> {
    return this.via(() => this.primary.getFact(provider, fp, name), () => this.local.getFact(provider, fp, name));
  }

  setFact(provider: SpeechProvider, fp: string, name: string, value: number, ttlSeconds: number): Promise<void> {
    return this.via(
      () => this.primary.setFact(provider, fp, name, value, ttlSeconds),
      () => this.local.setFact(provider, fp, name, value, ttlSeconds),
    );
  }
}

/** The state store live requests use: shared Redis, with this server's memory while Redis refuses. */
export function liveKeyStateStore(namespace: string): KeyStateStore {
  return new FallbackKeyStateStore(new RedisKeyStateStore(namespace));
}
