import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { voiceSpeechCacheObjectKey } from "@posthumous/storage";
import { chooseCloneSamples, voicePreviewText } from "../../src/voice";
import { isMissingStoredObject, readThroughByteCache, type ByteCache } from "../../src/voice-cache";

const WS = "018f6b2e-7b6a-7000-8000-000000000004";
const SUBJECT = "018f6b2e-7b6a-7000-8000-000000000003";

function row(id: string, snr: number, rate: number, active = 100_000) {
  return {
    id,
    object_key: `k-${id}`,
    duration_ms: active,
    transcript: null,
    metrics: { metrics: { snrDb: snr, activeSpeechMs: active, sampleRate: rate } },
  };
}

describe("chooseCloneSamples", () => {
  it("prefers wideband takes when a phone take is also present", () => {
    const chosen = chooseCloneSamples([
      row("phone", 50, 8000),
      row("wide-quiet", 10, 24000),
      row("wide-clean", 30, 48000),
    ]);
    expect(chosen.map((sample) => sample.id)).toEqual(["wide-clean", "wide-quiet"]);
    expect(chosen.every((sample) => sample.bandLimited === false)).toBe(true);
  });

  it("keeps a phone take when it is the only speech", () => {
    const chosen = chooseCloneSamples([row("phone", 20, 8000, 40_000)]);
    expect(chosen).toHaveLength(1);
    expect(chosen[0]?.bandLimited).toBe(true);
  });
});

describe("preview audio cache", () => {
  it("reads a stored line once and writes a miss", async () => {
    const stored = new Map<string, Uint8Array>();
    let loads = 0;
    const cache: ByteCache = {
      async read(key) {
        return stored.get(key) ?? null;
      },
      async write(key, bytes) {
        stored.set(key, bytes);
      },
    };
    const key = "ws/cache/line";
    const first = await readThroughByteCache(cache, key, "audio/mpeg", async () => {
      loads += 1;
      return new Uint8Array(80);
    });
    const second = await readThroughByteCache(cache, key, "audio/mpeg", async () => {
      loads += 1;
      return new Uint8Array(80);
    });
    expect(first.hit).toBe(false);
    expect(second.hit).toBe(true);
    expect(loads).toBe(1);
    expect(second.bytes).toEqual(first.bytes);
  });

  it("treats a missing object as a miss and keeps the voice prefix", () => {
    expect(isMissingStoredObject({ name: "NoSuchKey", $metadata: { httpStatusCode: 404 } })).toBe(true);
    expect(isMissingStoredObject(new Error("network"))).toBe(false);
    const digest = "a".repeat(64);
    const key = voiceSpeechCacheObjectKey(WS, SUBJECT, digest);
    expect(key.endsWith(`ws/${WS}/voice/${SUBJECT}/cache/${digest}.mp3`)).toBe(true);
  });

  it("uses the same allow-listed lines as the paid probe", () => {
    const src = readFileSync(new URL("../../../../scripts/probe/fish-paid.mjs", import.meta.url), "utf8");
    for (const id of ["greeting", "everyday", "warm"] as const) {
      expect(src).toContain(voicePreviewText("en", id));
    }
  });
});
