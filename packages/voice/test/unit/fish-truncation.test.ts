import { afterEach, describe, expect, it, vi } from "vitest";
import { encodeWav } from "../../src/audio/wav";
import { loadSpeechKeys } from "../../src/keys";
import { finaliseStreamedWav, fishTts, wavBodyComplete } from "../../src/providers/fish";
import { parseWav } from "../../src/audio/wav";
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

/** What Fish sends for format "wav": placeholder RIFF and data sizes (0xFFFFFFxx), measured on a live call 2026-12-02. */
function fishStreamedWav(samples: number, extraBytes = 0): Uint8Array {
  const whole = encodeWav(new Float32Array(samples).fill(0.1), 44_100);
  const out = new Uint8Array(whole.byteLength + extraBytes);
  out.set(whole);
  const view = new DataView(out.buffer);
  view.setUint32(4, 4_294_967_076, true);
  view.setUint32(40, 4_294_967_040, true);
  return out;
}

describe("fish streamed WAV headers", () => {
  it("accepts a stream that ended on its own and writes the real sizes", async () => {
    const streamed = fishStreamedWav(44_100);
    expect(wavBodyComplete(streamed)).toBe(false);
    const out = await fishTts(key, "voice", "Hello.", { format: "wav" }, fetchReturning(streamed) as never);
    const view = new DataView(out.value.bytes.buffer, out.value.bytes.byteOffset, out.value.bytes.byteLength);
    expect(view.getUint32(4, true)).toBe(out.value.bytes.byteLength - 8);
    expect(view.getUint32(40, true)).toBe(44_100 * 2);
    const parsed = parseWav(out.value.bytes);
    expect(parsed.ok && parsed.wav.durationMs).toBe(1000);
  });

  it("trims a half sample frame at the end", () => {
    const fixed = finaliseStreamedWav(fishStreamedWav(100, 1));
    expect(new DataView(fixed.buffer).getUint32(40, true)).toBe(200);
    expect(fixed.byteLength).toBe(44 + 200);
  });

  it("leaves a normal WAV and non-WAV bytes unchanged", () => {
    const whole = encodeWav(new Float32Array(100).fill(0.2), 16_000);
    expect(finaliseStreamedWav(whole)).toBe(whole);
    const mp3 = new Uint8Array(100).fill(7);
    expect(finaliseStreamedWav(mp3)).toBe(mp3);
  });

  it("still treats a streamed WAV cut by the deadline as tts_truncated", async () => {
    vi.useFakeTimers();
    const pending = fishTts(key, "voice", "Hello.", { format: "wav" }, fetchReturning(stallingBody([fishStreamedWav(4_000)])) as never);
    const settled = pending.then(
      () => "resolved" as const,
      (error: unknown) => error,
    );
    await vi.advanceTimersByTimeAsync(31_000);
    expect(await settled).toMatchObject({ code: "tts_truncated" });
  });
});

