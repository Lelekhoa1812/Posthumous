import { describe, expect, it } from "vitest";
import { guardedByteCache, type ByteCache } from "../../src/voice-cache";

function mockCache() {
  const stored = new Map<string, Uint8Array>();
  const cache: ByteCache = {
    read: async (key) => stored.get(key) ?? null,
    write: async (key, bytes) => void stored.set(key, bytes),
    remove: async (key) => void stored.delete(key),
  };
  return { cache, stored };
}

describe("guardedByteCache", () => {
  const clip = new Uint8Array(64);

  it("keeps a clip while the voice stands", async () => {
    const { cache, stored } = mockCache();
    await guardedByteCache(cache, async () => true).write("k", clip, "audio/wav");
    expect(stored.has("k")).toBe(true);
  });

  it("removes a clip that finished after the voice was withdrawn", async () => {
    const { cache, stored } = mockCache();
    await guardedByteCache(cache, async () => false).write("k", clip, "audio/wav");
    expect(stored.has("k")).toBe(false);
  });

  it("removes the clip when the check itself fails", async () => {
    const { cache, stored } = mockCache();
    await guardedByteCache(cache, async () => Promise.reject(new Error("db down"))).write("k", clip, "audio/wav");
    expect(stored.has("k")).toBe(false);
  });
});
