import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { getProvider } from "../../src/catalog";
import { FallbackStateStore, REDIS_RETRY_MS } from "../../src/state/fallback";
import { MemoryStateStore } from "../../src/state/memory";
import type { RouterStateStore } from "../../src/state/types";

/** Named test double: a shared store that can be told to refuse, as Upstash does once its quota is spent. */
class RefusingStore extends MemoryStateStore {
  refuse = false;
  calls = 0;
  private gate(): void {
    this.calls += 1;
    if (this.refuse) throw new Error("ERR max requests limit exceeded");
  }
  override async acquire(p: Parameters<RouterStateStore["acquire"]>[0]) { this.gate(); return super.acquire(p); }
  override async release(p: Parameters<RouterStateStore["release"]>[0]) { this.gate(); return super.release(p); }
  override async demotedUntil(p: Parameters<RouterStateStore["demotedUntil"]>[0]) { this.gate(); return super.demotedUntil(p); }
  override async isRetired(p: Parameters<RouterStateStore["isRetired"]>[0]) { this.gate(); return super.isRetired(p); }
}

const provider = getProvider("nim");
const ask = (nowMs: number, rpm = 1) => ({ provider, model: "m", keyFps: ["fp1"], rpm, nowMs, deadlineMs: nowMs + 5 });

beforeEach(() => void vi.spyOn(console, "error").mockImplementation(() => undefined));
afterEach(() => vi.restoreAllMocks());

describe("model key state while Redis refuses", () => {
  it("still hands out keys, still paces them, and asks Redis again later", async () => {
    let t = 1_000_000;
    const shared = new RefusingStore();
    const store = new FallbackStateStore(shared, undefined, () => t);
    shared.refuse = true;
    expect((await store.acquire(ask(t))).fp).toBe("fp1");
    expect((await store.acquire(ask(t + 1))).fp).toBeNull();
    expect(await store.isRetired({ provider, fp: "fp1", nowMs: t })).toBe(false);
    expect(shared.calls).toBe(1);
    shared.refuse = false;
    t += REDIS_RETRY_MS + 1;
    await store.demotedUntil({ provider, model: "m", nowMs: t });
    expect(shared.calls).toBe(2);
  });

  it("uses Redis alone while it answers, and never throws on release", async () => {
    const shared = new RefusingStore();
    const local = new MemoryStateStore();
    const spy = vi.spyOn(local, "acquire");
    const store = new FallbackStateStore(shared, local);
    const now = Date.now();
    expect((await store.acquire(ask(now))).fp).toBe("fp1");
    expect(spy).not.toHaveBeenCalled();
    shared.refuse = true;
    await expect(store.release({ provider, fp: "fp1" })).resolves.toBeUndefined();
  });
});
