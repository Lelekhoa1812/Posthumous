import { readFileSync } from "node:fs";
import path from "node:path";
import vm from "node:vm";
import { describe, expect, it } from "vitest";

type PostedWorkletMessage = Record<string, unknown>;

type WorkletHarness = {
  processor: {
    capacity: number;
    fadeSamples: number;
    prebufferSamples: number;
    available: number;
    readPos: number;
    ring: Float32Array;
    process: (inputs: Float32Array[][], outputs: Float32Array[][]) => boolean;
  };
  send: (msg: Record<string, unknown>) => void;
  messages: PostedWorkletMessage[];
  renderQuantum: (frames?: number) => Float32Array;
};

const WORKLET_SOURCE = readFileSync(
  path.resolve(process.cwd(), "public/audio/pcm-stream-worklet.js"),
  "utf8",
);

function createWorkletHarness(opts: { sampleRate?: number; capacitySamples?: number; prebufferSamples?: number } = {}): WorkletHarness {
  const sr = opts.sampleRate ?? 48_000;
  const messages: PostedWorkletMessage[] = [];
  let registeredCtor: (new (options?: { processorOptions?: Record<string, unknown> }) => WorkletHarness["processor"] & {
    port: { onmessage: ((ev: { data: unknown }) => void) | null; postMessage: (msg: PostedWorkletMessage) => void };
  }) | null = null;

  class MockAudioWorkletProcessor {
    port: {
      onmessage: ((ev: { data: unknown }) => void) | null;
      postMessage: (msg: PostedWorkletMessage) => void;
    };

    constructor() {
      this.port = {
        onmessage: null,
        postMessage: (msg: PostedWorkletMessage) => {
          messages.push(msg);
        },
      };
    }
  }

  const sandbox = {
    sampleRate: sr,
    AudioWorkletProcessor: MockAudioWorkletProcessor,
    registerProcessor: (name: string, ctor: typeof registeredCtor) => {
      if (name === "pcm-stream-processor") registeredCtor = ctor;
    },
    Float32Array,
    Math,
    Number,
  };

  vm.runInNewContext(WORKLET_SOURCE, sandbox, { filename: "pcm-stream-worklet.js" });
  if (!registeredCtor) {
    throw new Error("pcm-stream-processor was not registered");
  }

  const Ctor = registeredCtor as new (options?: {
    processorOptions?: Record<string, unknown>;
  }) => WorkletHarness["processor"] & {
    port: { onmessage: ((ev: { data: unknown }) => void) | null };
  };
  const processorOptions: Record<string, unknown> = {};
  if (opts.capacitySamples !== undefined) processorOptions.capacitySamples = opts.capacitySamples;
  if (opts.prebufferSamples !== undefined) processorOptions.prebufferSamples = opts.prebufferSamples;
  const processor = new Ctor(
    Object.keys(processorOptions).length > 0 ? { processorOptions } : undefined,
  );

  return {
    processor,
    messages,
    send: (msg: Record<string, unknown>) => {
      processor.port.onmessage?.({ data: msg });
    },
    renderQuantum: (frames = 128): Float32Array => {
      const ch0 = new Float32Array(frames);
      const ch1 = new Float32Array(frames);
      const alive = processor.process([], [[ch0, ch1]]);
      expect(alive).toBe(true);
      // Mono signal is mirrored identically across stereo outputs.
      for (let i = 0; i < frames; i += 1) {
        expect(ch1[i]).toBe(ch0[i]);
      }
      return ch0;
    },
  };
}

function maxAdjacentDelta(samples: Float32Array): number {
  let maxJump = 0;
  for (let i = 1; i < samples.length; i += 1) {
    const jump = Math.abs(samples[i]! - samples[i - 1]!);
    if (jump > maxJump) maxJump = jump;
  }
  return maxJump;
}

function concatFloat32(chunks: readonly Float32Array[]): Float32Array {
  const total = chunks.reduce((sum, c) => sum + c.length, 0);
  const out = new Float32Array(total);
  let offset = 0;
  for (const c of chunks) {
    out.set(c, offset);
    offset += c.length;
  }
  return out;
}

describe("pcm-stream-worklet.js: click-free micro-fades, bounded ring capacity, and numeric-only telemetry", () => {
  it("applies a 32-64 sample micro-fade on playback start so full-scale onset never clicks", () => {
    const harness = createWorkletHarness({ sampleRate: 48_000, capacitySamples: 4_096, prebufferSamples: 0 });
    expect(harness.processor.fadeSamples).toBe(48);

    // Silence before audio starts.
    const pre = harness.renderQuantum(128);
    expect(pre.every((s) => s === 0)).toBe(true);

    // Push a worst-case full-scale step (+0.9) and render.
    const tone = new Float32Array(256).fill(0.9);
    harness.send({ type: "push", samples: tone });
    const q0 = harness.renderQuantum(128);

    // First sample ramps gently from 0 instead of hard-stepping to 0.9.
    expect(q0[0]).toBeCloseTo(0.9 / 48, 5);
    expect(q0[47]).toBeCloseTo(0.9, 5);
    expect(q0[64]).toBeCloseTo(0.9, 5);

    const joined = concatFloat32([pre, q0]);
    expect(maxAdjacentDelta(joined)).toBeLessThanOrEqual(0.9 / 48 + 1e-5);
  });

  it("ramps smoothly down on mid-quantum and boundary underrun, ramps smoothly back up on resume, and counts underruns", () => {
    const harness = createWorkletHarness({ sampleRate: 48_000, capacitySamples: 4_096, prebufferSamples: 0 });

    // Push 192 samples (1.5 quanta) at +0.85 so underrun occurs mid-second quantum at frame 64.
    harness.send({ type: "push", samples: new Float32Array(192).fill(0.85) });
    const q0 = harness.renderQuantum(128);
    const q1 = harness.renderQuantum(128); // frames 0..63 audio, frames 64..111 ramp down to 0, frames 112..127 silence
    const q2 = harness.renderQuantum(128); // remains exact silence

    // Frame 63 is +0.85, frame 64 begins linear fade-out (no hard drop to 0.0).
    expect(q1[63]).toBeCloseTo(0.85, 5);
    expect(q1[64]).toBeCloseTo(0.85 * (47 / 48), 5);
    expect(q1[64 + 47]).toBe(0);
    expect(q1[127]).toBe(0);
    expect(q2.every((s) => s === 0)).toBe(true);

    // Resume with opposite-polarity step (-0.85): must ramp up smoothly from 0.0 without a click.
    harness.send({ type: "push", samples: new Float32Array(128).fill(-0.85) });
    const q3 = harness.renderQuantum(128);
    expect(q3[0]).toBeCloseTo(-0.85 / 48, 5);
    expect(q3[47]).toBeCloseTo(-0.85, 5);

    // Trigger a quantum-boundary underrun (ring just emptied on exact frame 128).
    const q4 = harness.renderQuantum(128);
    expect(q4[0]).toBeCloseTo(-0.85 * (47 / 48), 5);
    expect(q4[47]).toBe(0);

    // Resume mid-fade-out from a third underrun to confirm residual crossfade has zero step jump.
    harness.send({ type: "push", samples: new Float32Array(140).fill(0.8) });
    const q5 = harness.renderQuantum(128);
    // Remaining 12 samples trigger underrun at frame 12; render only 24 frames so fade-out stops partway down.
    const q6 = harness.renderQuantum(24);
    expect(q6[23]).toBeGreaterThan(0.5); // Still partway through fade-out!
    harness.send({ type: "push", samples: new Float32Array(128).fill(-0.8) });
    const q7 = harness.renderQuantum(128);

    const fullTimeline = concatFloat32([q0, q1, q2, q3, q4, q5, q6, q7]);
    // Even the worst transition (+0.6 -> -0.8 crossfade over 48 samples) is bounded by ~1.6 / 48 = 0.034.
    expect(maxAdjacentDelta(fullTimeline)).toBeLessThan(0.04);

    // End stream and confirm integer underrun counter reported cleanly (3 distinct underruns).
    harness.send({ type: "end" });
    harness.renderQuantum(128);
    const endedMsg = harness.messages.find((m) => m.type === "ended");
    expect(endedMsg).toBeDefined();
    expect(endedMsg?.underrunCount).toBe(3);
    expect(endedMsg?.droppedSamples).toBe(0);
    expect(typeof endedMsg?.playedSamples).toBe("number");
  });

  it("applies click-free micro-fade on flush, stop, and clear commands instead of hard-stepping to zero", () => {
    for (const command of ["flush", "stop", "clear"] as const) {
      const harness = createWorkletHarness({ sampleRate: 44_100, capacitySamples: 4_096, prebufferSamples: 0 });
      expect(harness.processor.fadeSamples).toBe(44); // ~1.0 ms at 44.1 kHz

      harness.send({ type: "push", samples: new Float32Array(512).fill(0.9) });
      const active = harness.renderQuantum(128);
      expect(active[127]).toBeCloseTo(0.9, 5);

      harness.send({ type: command });
      expect(harness.processor.available).toBe(0);

      const tail = harness.renderQuantum(128);
      // Smooth linear ramp down over 44 samples, never hard-stepping 0.9 -> 0.0.
      expect(tail[0]).toBeCloseTo(0.9 * (43 / 44), 5);
      expect(tail[43]).toBe(0);
      expect(tail[127]).toBe(0);

      const transition = concatFloat32([active, tail]);
      expect(maxAdjacentDelta(transition)).toBeLessThanOrEqual(0.9 / 44 + 1e-5);

      const flushedMsg = harness.messages.find((m) => m.type === "flushed");
      expect(flushedMsg).toBeDefined();
      expect(flushedMsg?.playedSamples).toBe(128);
      expect(flushedMsg?.underrunCount).toBe(0);
    }
  });

  it("enforces bounded ring-buffer capacity, drops overflow cleanly, and reports strictly integer status counters", () => {
    // Unbounded or infinite capacity requests are hard-capped.
    const cappedInf = createWorkletHarness({ sampleRate: 48_000, capacitySamples: Number.POSITIVE_INFINITY });
    expect(cappedInf.processor.capacity).toBe(48_000 * 15);
    expect(cappedInf.processor.ring.length).toBe(cappedInf.processor.capacity);

    const cappedHuge = createWorkletHarness({ sampleRate: 48_000, capacitySamples: 1_000_000_000 });
    expect(cappedHuge.processor.capacity).toBe(48_000 * 30);
    expect(cappedHuge.processor.ring.length).toBe(cappedHuge.processor.capacity);

    // Small bounded ring rejects excess samples cleanly without allocating or overflowing.
    const bounded = createWorkletHarness({ sampleRate: 24_000, capacitySamples: 1_024 });
    expect(bounded.processor.capacity).toBe(1_024);
    expect(bounded.processor.fadeSamples).toBe(32); // clamped floor at 24 kHz (~1.33 ms)

    bounded.send({ type: "push", samples: new Float32Array(2_000).fill(0.25) });
    expect(bounded.processor.available).toBe(1_024);
    expect(bounded.processor.ring.length).toBe(1_024);

    bounded.send({ type: "status" });
    const statusMsg = bounded.messages.find((m) => m.type === "status");
    expect(statusMsg).toEqual({
      type: "status",
      playedSamples: 0,
      bufferedSamples: 1_024,
      underrunCount: 0,
      droppedSamples: 976,
      capacity: 1_024,
    });

    // Invariant 7: every posted message contains strictly primitive numeric/type metadata, never audio arrays.
    for (const msg of bounded.messages) {
      for (const [key, value] of Object.entries(msg)) {
        if (key === "type") {
          expect(typeof value).toBe("string");
        } else {
          expect(typeof value).toBe("number");
          expect(Number.isInteger(value)).toBe(true);
        }
      }
    }
  });

  it("holds ~40 ms jitter pre-buffer without counting underruns and bypasses immediately on end", () => {
    const harness = createWorkletHarness({ sampleRate: 24_000 });
    expect(harness.processor.prebufferSamples).toBe(960); // 40 ms at 24 kHz

    // Push 20 ms (480 samples < 960) -> stays silent until pre-buffer fills (zero underruns).
    harness.send({ type: "push", samples: new Float32Array(480).fill(0.5) });
    const silent = harness.renderQuantum(128);
    expect(silent.every((s) => s === 0)).toBe(true);
    expect(harness.processor.available).toBe(480);

    // Pushing another 480 samples reaches 960 -> playback begins cleanly with micro-fade!
    harness.send({ type: "push", samples: new Float32Array(480).fill(0.5) });
    const active = harness.renderQuantum(128);
    expect(active[0]).toBeGreaterThan(0);
    expect(active[64]).toBeCloseTo(0.5, 5);
    expect(harness.processor.available).toBe(960 - 128);

    // Short clip (< 40 ms) followed immediately by "end" bypasses the pre-buffer at once.
    const shortHarness = createWorkletHarness({ sampleRate: 24_000 });
    shortHarness.send({ type: "push", samples: new Float32Array(256).fill(0.4) });
    expect(shortHarness.renderQuantum(128).every((s) => s === 0)).toBe(true);
    shortHarness.send({ type: "end" });
    const shortQ0 = shortHarness.renderQuantum(128);
    expect(shortQ0[64]).toBeCloseTo(0.4, 5);
    shortHarness.renderQuantum(128);
    shortHarness.renderQuantum(128);
    const ended = shortHarness.messages.find((m) => m.type === "ended");
    expect(ended?.playedSamples).toBe(256);
    expect(ended?.underrunCount).toBe(0);
  });

  it("supports native pause and resume with click-free 1 ms micro-fades while preserving readPos and available", () => {
    const harness = createWorkletHarness({ sampleRate: 48_000, capacitySamples: 8_192, prebufferSamples: 0 });
    harness.send({ type: "push", samples: new Float32Array(1_024).fill(0.8) });

    const q0 = harness.renderQuantum(128);
    expect(q0[127]).toBeCloseTo(0.8, 5);
    expect(harness.processor.readPos).toBe(128);
    expect(harness.processor.available).toBe(896);

    // Pause -> 1 ms smooth fade-out, preserving exact readPos & available.
    harness.send({ type: "pause" });
    const pausedQ1 = harness.renderQuantum(128);
    expect(pausedQ1[0]).toBeCloseTo(0.8 * (47 / 48), 5);
    expect(pausedQ1[47]).toBe(0);
    expect(pausedQ1[127]).toBe(0);
    expect(harness.processor.readPos).toBe(128);
    expect(harness.processor.available).toBe(896);

    // Extra samples pushed while paused buffer into the ring without unpausing.
    harness.send({ type: "push", samples: new Float32Array(256).fill(0.8) });
    const pausedQ2 = harness.renderQuantum(128);
    expect(pausedQ2.every((s) => s === 0)).toBe(true);
    expect(harness.processor.readPos).toBe(128);
    expect(harness.processor.available).toBe(896 + 256);

    // Resume -> smooth 1 ms fade-in from exact paused readPos!
    harness.send({ type: "resume" });
    const resumedQ = harness.renderQuantum(128);
    expect(resumedQ[0]).toBeCloseTo(0.8 / 48, 5);
    expect(resumedQ[47]).toBeCloseTo(0.8, 5);
    expect(harness.processor.readPos).toBe(256);
    expect(harness.processor.available).toBe(896 + 256 - 128);

    const timeline = concatFloat32([q0, pausedQ1, pausedQ2, resumedQ]);
    expect(maxAdjacentDelta(timeline)).toBeLessThanOrEqual(0.8 / 48 + 1e-5);
  });
});
