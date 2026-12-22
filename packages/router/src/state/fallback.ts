import type { Provider } from "../catalog";
import { MemoryStateStore } from "./memory";
import { RedisStateStore } from "./redis";
import type { AcquireResult, RouterStateStore } from "./types";

/** After Redis refuses a command, this long passes before it is asked again. */
export const REDIS_RETRY_MS = 30_000;

/**
 * Shared key state, with this server's own memory standing in while Redis refuses (quota spent, outage, timeout).
 * Pacing and cooling only save quota and time, so losing the shared view for a while is better than losing the turn.
 */
export class FallbackStateStore implements RouterStateStore {
  readonly namespace: string;
  private downUntil = 0;
  /** Slots taken in memory, by key: their release must go back to memory, or the slot would leak. */
  private localSlots = new Map<string, number>();

  constructor(
    private readonly primary: RouterStateStore,
    private readonly local: RouterStateStore = new MemoryStateStore(primary.namespace),
    private readonly now: () => number = Date.now,
  ) {
    this.namespace = primary.namespace;
  }

  private async via<T>(shared: () => Promise<T>, own: () => Promise<T>): Promise<T> {
    if (this.now() < this.downUntil) return own();
    try {
      return await shared();
    } catch (err) {
      this.downUntil = this.now() + REDIS_RETRY_MS;
      console.error("redis_fallback", { store: "model_keys", name: err instanceof Error ? err.name : "unknown" });
      return own();
    }
  }

  acquire(params: Parameters<RouterStateStore["acquire"]>[0]): Promise<AcquireResult> {
    return this.via(
      () => this.primary.acquire(params),
      async () => {
        const r = await this.local.acquire(params);
        if (r.fp) this.localSlots.set(r.fp, (this.localSlots.get(r.fp) ?? 0) + 1);
        return r;
      },
    );
  }

  async release(params: { provider: Provider; fp: string }): Promise<void> {
    const held = this.localSlots.get(params.fp) ?? 0;
    if (held > 0) {
      this.localSlots.set(params.fp, held - 1);
      return this.local.release(params);
    }
    // A slot Redis could not take back expires there on its own.
    return this.via(() => this.primary.release(params), async () => undefined);
  }

  cool(params: Parameters<RouterStateStore["cool"]>[0]): Promise<void> {
    return this.via(() => this.primary.cool(params), () => this.local.cool(params));
  }

  retire(params: Parameters<RouterStateStore["retire"]>[0]): Promise<void> {
    return this.via(() => this.primary.retire(params), () => this.local.retire(params));
  }

  demote(params: Parameters<RouterStateStore["demote"]>[0]): Promise<void> {
    return this.via(() => this.primary.demote(params), () => this.local.demote(params));
  }

  demotedUntil(params: Parameters<RouterStateStore["demotedUntil"]>[0]): Promise<number> {
    return this.via(() => this.primary.demotedUntil(params), () => this.local.demotedUntil(params));
  }

  overloadDuration(params: Parameters<RouterStateStore["overloadDuration"]>[0]): Promise<number> {
    return this.via(() => this.primary.overloadDuration(params), () => this.local.overloadDuration(params));
  }

  clearOverload(params: Parameters<RouterStateStore["clearOverload"]>[0]): Promise<void> {
    return this.via(() => this.primary.clearOverload(params), () => this.local.clearOverload(params));
  }

  isRetired(params: Parameters<RouterStateStore["isRetired"]>[0]): Promise<boolean> {
    return this.via(() => this.primary.isRetired(params), () => this.local.isRetired(params));
  }
}

/** The state store live requests use: shared Redis, with this server's memory while Redis refuses. */
export function liveStateStore(namespace: string): RouterStateStore {
  return new FallbackStateStore(new RedisStateStore(namespace));
}
