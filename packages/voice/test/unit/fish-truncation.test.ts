import { afterEach, describe, expect, it, vi } from "vitest";
import { encodeWav } from "../../src/audio/wav";
import { loadSpeechKeys } from "../../src/keys";
import { fishTts, wavBodyComplete } from "../../src/providers/fish";
import { TEST_ENV } from "./helpers";

// Mock fetch only. No provider is called.
const key = loadSpeechKeys("fish_audio", TEST_ENV)[0];
if (!key) throw new Error("test key missing");

/** Stream that delivers `chunks`, then waits. It ends only when the consumer cancels it (the deadline). */
function stallingBody(chunks: Uint8Array[]): ReadableStream<Uint8Array> {
  let i = 0;
  return new ReadableStream<Uint8Array>({
    pull(controller) {
      const next = chunks[i];
      i += 1;
      if (next) controller.enqueue(next);
      // No more data: the stream waits until the consumer cancels it.
    },
  });
}

function fetchReturning(body: ReadableStream<Uint8Array> | Uint8Array, headers: Record<string, string> = {}) {
  return async () => new Response(body as BodyInit, { status: 200, headers: { "content-type": "audio/wav", ...headers } });
}

function riffWithDeclaredData(declaredDataBytes: number, actualDataBytes: number): Uint8Array {
  const full = encodeWav(new Float32Array(Math.max(1, actualDataBytes / 2)).fill(0.1), 16_000);
  const out = new Uint8Array(full);
  new DataView(out.buffer).setUint32(40, declaredDataBytes, true);
  return out;
}

afterEach(() => {
  vi.useRealTimers();
});

describe("fish synthesis completeness (V3-13)", () => {
  it("rejects a WAV whose data chunk is longer than the bytes received, as tts_truncated", async () => {
    const cut = riffWithDeclaredData(64_000, 4_000).subarray(0, 4_044);
    await expect(fishTts(key, "voice", "Hello.", { format: "wav" }, fetchReturning(cut) as never)).rejects.toMatchObject({
      code: "tts_truncated",
      retryable: true,
    });
  });

  it("accepts a complete WAV body", async () => {
    const whole = encodeWav(new Float32Array(8_000).fill(0.2), 16_000);
    const out = await fishTts(key, "voice", "Hello.", { format: "wav" }, fetchReturning(whole) as never);
    expect(out.value.bytes.byteLength).toBe(whole.byteLength);
    expect(wavBodyComplete(whole)).toBe(true);
  });

  it("rejects a body shorter than its content-length header", async () => {
    const mp3 = new Uint8Array(4_000).fill(7);
    mp3[0] = 0xff;
    mp3[1] = 0xfb;
    await expect(fishTts(key, "voice", "Hello.", {}, fetchReturning(mp3.subarray(0, 2_000), { "content-length": "4000" }) as never)).rejects.toMatchObject({
      code: "tts_truncated",
    });
  });

  it("treats a stream cut by the deadline after first byte as tts_truncated, not a success", async () => {
    vi.useFakeTimers();
    const first = new Uint8Array(2_000).fill(9);
    first[0] = 0xff;
    first[1] = 0xfb;
    const pending = fishTts(key, "voice", "Hello.", {}, fetchReturning(stallingBody([first])) as never);
    const settled = pending.then(
      () => "resolved" as const,
      (error: unknown) => error,
    );
    await vi.advanceTimersByTimeAsync(31_000);
    const outcome = await settled;
    expect(outcome).not.toBe("resolved");
    expect(outcome).toMatchObject({ code: "tts_truncated" });
  });
});
