import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { FallbackKeyStateStore, MemoryKeyStateStore, type KeyStateStore } from "../../src/state";

/** Named test double: a shared store that can be told to refuse, as Upstash does once its quota is spent. */
class RefusingStore extends MemoryKeyStateStore {
  refuse = false;
  calls = 0;
  private gate(): void {
    this.calls += 1;
    if (this.refuse) throw new Error("ERR max requests limit exceeded");
  }
  override async acquire(...a: Parameters<KeyStateStore["acquire"]>) { this.gate(); return super.acquire(...a); }
  override async release(...a: Parameters<KeyStateStore["release"]>) { this.gate(); return super.release(...a); }
  override async coolUntil(...a: Parameters<KeyStateStore["coolUntil"]>) { this.gate(); return super.coolUntil(...a); }
  override async cool(...a: Parameters<KeyStateStore["cool"]>) { this.gate(); return super.cool(...a); }
}

beforeEach(() => void vi.spyOn(console, "error").mockImplementation(() => undefined));
afterEach(() => vi.restoreAllMocks());

describe("voice key state while Redis refuses", () => {
  it("keeps working from memory, limits included, and asks Redis again after 30 s", async () => {
    let t = 1_000_000;
    const shared = new RefusingStore(() => t);
    const store = new FallbackKeyStateStore(shared, () => t);
    shared.refuse = true;
    expect(await store.acquire("elevenlabs", "k1", 1)).toBe(true);
    expect(await store.acquire("elevenlabs", "k1", 1)).toBe(false);
    await store.cool("elevenlabs", "k1", "tts", t + 60_000);
    expect(await store.coolUntil("elevenlabs", "k1", "tts")).toBe(t + 60_000);
    expect(shared.calls).toBe(1);
    shared.refuse = false;
    t += 30_001;
    expect(await store.coolUntil("elevenlabs", "k2", "tts")).toBe(0);
    expect(shared.calls).toBe(2);
  });

  it("gives a slot back to the store it came from, so none leaks across an outage", async () => {
    let t = 1_000_000;
    const shared = new RefusingStore(() => t);
    const store = new FallbackKeyStateStore(shared, () => t);
    shared.refuse = true;
    expect(await store.acquire("elevenlabs", "k1", 1)).toBe(true);
    shared.refuse = false;
    t += 30_001;
    await store.release("elevenlabs", "k1");
    shared.refuse = true;
    expect(await store.acquire("elevenlabs", "k1", 1)).toBe(true);
  });

  it("does not throw when Redis refuses to take a slot back", async () => {
    const shared = new RefusingStore();
    const store = new FallbackKeyStateStore(shared);
    expect(await store.acquire("elevenlabs", "k1", 1)).toBe(true);
    shared.refuse = true;
    await expect(store.release("elevenlabs", "k1")).resolves.toBeUndefined();
  });
});
