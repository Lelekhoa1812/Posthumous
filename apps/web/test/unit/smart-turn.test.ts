import { afterEach, describe, expect, it } from "vitest";
import {
  SMART_TURN_FRAMES,
  SMART_TURN_MELS,
  SMART_TURN_MODEL_URL,
  SMART_TURN_SAMPLES,
  SMART_TURN_SAMPLE_RATE,
  SMART_TURN_THRESHOLD,
  disposeSmartTurn,
  framePower,
  hertzToMel,
  isTurnComplete,
  lastSeconds,
  loadSmartTurn,
  logMelFeatures,
  melFilterBank,
  melToHertz,
  normalizeWaveform,
  predictComplete,
  predictTurn,
  type SmartTurnWorkerRequest,
  type SmartTurnWorkerResponse,
} from "../../src/lib/talk/smart-turn";

/**
 * Reference values come from transformers' WhisperFeatureExtractor(chunk_length=8) with the same call as the
 * pipecat inference.py (do_normalize=True, 16 kHz, 8 s). The input is 0.3 sin(2 pi 440 n / 16000) + 0.1 sin(2 pi 2000 n
 * / 16000) for 1.5 s, then left-padded with zeros to 8 s (audio_utils.truncate_audio_to_last_n_seconds).
 */
function referenceTone(): Float32Array {
  const speech = new Float32Array(24_000);
  for (let n = 0; n < speech.length; n++) {
    speech[n] = 0.3 * Math.sin((2 * Math.PI * 440 * n) / 16_000) + 0.1 * Math.sin((2 * Math.PI * 2000 * n) / 16_000);
  }
  return lastSeconds(speech);
}

function sine(hz: number, seconds: number, amplitude = 0.5): Float32Array {
  const out = new Float32Array(Math.round(seconds * SMART_TURN_SAMPLE_RATE));
  for (let n = 0; n < out.length; n++) out[n] = amplitude * Math.sin((2 * Math.PI * hz * n) / SMART_TURN_SAMPLE_RATE);
  return out;
}

describe("smart-turn: input window", () => {
  it("keeps the last 8 s of longer audio", () => {
    const long = new Float32Array(SMART_TURN_SAMPLES + 1000);
    for (let i = 0; i < long.length; i++) long[i] = i;
    const out = lastSeconds(long);
    expect(out).toHaveLength(SMART_TURN_SAMPLES);
    expect(out[0]).toBe(1000);
    expect(out[out.length - 1]).toBe(long.length - 1);
  });

  it("pads shorter audio with zeros at the beginning, so the speech sits at the end", () => {
    const short = new Float32Array([1, 2, 3]);
    const out = lastSeconds(short);
    expect(out).toHaveLength(SMART_TURN_SAMPLES);
    expect(out[SMART_TURN_SAMPLES - 3]).toBe(1);
    expect(out[SMART_TURN_SAMPLES - 1]).toBe(3);
    expect(out[0]).toBe(0);
    expect(out[SMART_TURN_SAMPLES - 4]).toBe(0);
  });

  it("returns the same samples for exactly 8 s", () => {
    const exact = new Float32Array(SMART_TURN_SAMPLES).fill(0.25);
    expect(lastSeconds(exact)).toEqual(exact);
  });
});

describe("smart-turn: waveform normalisation", () => {
  it("gives zero mean and unit population variance", () => {
    const x = normalizeWaveform(sine(300, 1, 0.2));
    let mean = 0;
    for (const v of x) mean += v;
    mean /= x.length;
    let variance = 0;
    for (const v of x) variance += (v - mean) ** 2;
    variance /= x.length;
    expect(Math.abs(mean)).toBeLessThan(1e-5);
    expect(Math.abs(variance - 1)).toBeLessThan(1e-4);
  });
});

describe("smart-turn: mel filter bank (Slaney, 80 bands, 201 bins)", () => {
  it("has the expected shape and non-negative weights", () => {
    const filters = melFilterBank();
    expect(filters).toHaveLength(201 * SMART_TURN_MELS);
    expect(filters.every((w) => w >= 0)).toBe(true);
  });

  it("matches the transformers filter values at known nonzero entries", () => {
    const filters = melFilterBank();
    const at = (bin: number, band: number) => filters[bin * SMART_TURN_MELS + band]!;
    expect(at(2, 1)).toBeCloseTo(0.022871772096078023, 9);
    expect(at(20, 20)).toBeCloseTo(0.013890393982586886, 9);
    expect(at(193, 79)).toBeCloseTo(0.0031413131931235135, 9);
  });

  it("uses the Slaney scale: linear below 1 kHz, 15 at 1 kHz, and invertible", () => {
    expect(hertzToMel(1000)).toBeCloseTo(15, 9);
    expect(hertzToMel(500)).toBeCloseTo(7.5, 9);
    expect(melToHertz(hertzToMel(4321))).toBeCloseTo(4321, 6);
  });

  it("puts a 1 kHz tone's energy in the mel band whose centre is nearest 1 kHz", () => {
    // The 2 s tone sits at the end of the 8 s window (frames 600 to 800); frame 750 is inside it.
    const features = logMelFeatures(lastSeconds(sine(1000, 2)));
    const frame = 750;
    let best = 0;
    for (let j = 1; j < SMART_TURN_MELS; j++) {
      if (features[j * SMART_TURN_FRAMES + frame]! > features[best * SMART_TURN_FRAMES + frame]!) best = j;
    }
    // Band j's centre is the middle edge of its triangle on the mel scale.
    const centres = Array.from({ length: SMART_TURN_MELS }, (_, j) => {
      const lo = hertzToMel(0);
      const hi = hertzToMel(8000);
      return melToHertz(lo + ((hi - lo) * (j + 1)) / 81);
    });
    const nearest = centres.reduce((a, c, j) => (Math.abs(c - 1000) < Math.abs(centres[a]! - 1000) ? j : a), 0);
    expect(Math.abs(best - nearest)).toBeLessThanOrEqual(1);
  });
});

describe("smart-turn: log-mel features", () => {
  it("returns 80 bands by 800 frames, the model's input_features shape", () => {
    expect(logMelFeatures(lastSeconds(new Float32Array(0)))).toHaveLength(SMART_TURN_MELS * SMART_TURN_FRAMES);
  });

  it("matches the transformers reference values for the tone fixture within 1e-5", () => {
    const features = logMelFeatures(referenceTone());
    const at = (j: number, t: number) => features[j * SMART_TURN_FRAMES + t]!;
    expect(Math.abs(at(5, 700) - -0.165715)).toBeLessThanOrEqual(1e-5);
    expect(Math.abs(at(40, 760) - -0.165715)).toBeLessThanOrEqual(1e-5);
    expect(Math.abs(at(79, 799) - -0.022874)).toBeLessThanOrEqual(1e-5);
    expect(Math.abs(at(12, 660) - 1.689605)).toBeLessThanOrEqual(1e-5);
    expect(Math.abs(at(0, 799) - 0.884316)).toBeLessThanOrEqual(1e-5);
    expect(Math.abs(at(20, 300) - -0.165715)).toBeLessThanOrEqual(1e-5);
  });

  it("reuses internal scratch buffers without aliasing returned arrays across calls", () => {
    const first = logMelFeatures(referenceTone());
    const snapshot = new Float32Array(first);
    const second = logMelFeatures(lastSeconds(sine(1000, 2)));
    const third = logMelFeatures(referenceTone());
    expect(first).not.toBe(third);
    expect(first).toEqual(snapshot);
    expect(third).toEqual(snapshot);
    expect(second).not.toEqual(snapshot);
  });

  it("the tone's energy peaks in the reference band at the reference frame", () => {
    const features = logMelFeatures(referenceTone());
    let best = 0;
    for (let j = 1; j < SMART_TURN_MELS; j++) {
      if (features[j * SMART_TURN_FRAMES + 750]! > features[best * SMART_TURN_FRAMES + 750]!) best = j;
    }
    expect(best).toBe(11);
  });

  it("clamps to max - 8 before the (x + 4) / 4 scaling, so the floor is the same everywhere", () => {
    const features = logMelFeatures(referenceTone());
    let max = -Infinity;
    let min = Infinity;
    for (const v of features) {
      if (v > max) max = v;
      if (v < min) min = v;
    }
    expect(min).toBeGreaterThanOrEqual((max - 8 + 4) / 4 - 1e-6);
  });

  it("rejects input that is not exactly 8 s", () => {
    expect(() => logMelFeatures(new Float32Array(SMART_TURN_SAMPLES - 1))).toThrow();
  });
});

describe("smart-turn: verdict threshold", () => {
  it("is a probability threshold of 0.5, strictly above, as in the reference", () => {
    expect(SMART_TURN_THRESHOLD).toBe(0.5);
    expect(isTurnComplete(0.9)).toBe(true);
    expect(isTurnComplete(0.5)).toBe(false);
    expect(isTurnComplete(0.1)).toBe(false);
  });
});

describe("smart-turn: model loading and worker offload", () => {
  const originalWindow = globalThis.window;
  const originalWorker = globalThis.Worker;

  afterEach(() => {
    disposeSmartTurn();
    Object.defineProperty(globalThis, "window", { value: originalWindow, configurable: true, writable: true });
    Object.defineProperty(globalThis, "Worker", { value: originalWorker, configurable: true, writable: true });
  });

  it("pins SMART_TURN_MODEL_URL to smart-turn-v3.2-cpu.onnx", () => {
    expect(SMART_TURN_MODEL_URL).toBe("/smart-turn/smart-turn-v3.2-cpu.onnx");
  });

  it("rejects outside the browser, so the server never loads the model", async () => {
    await expect(predictComplete(new Float32Array(16_000))).rejects.toThrow(/browser/);
    await expect(loadSmartTurn()).rejects.toThrow(/browser/);
  });

  it("offloads prediction to the Web Worker with a copied transferable buffer", async () => {
    const sent: Array<{ data: SmartTurnWorkerRequest; transfer: Transferable[] | undefined }> = [];
    let terminated = false;

    class MockSmartTurnWorker {
      private listeners = new Map<string, Set<(event: MessageEvent<SmartTurnWorkerResponse>) => void>>();

      addEventListener(type: string, listener: (event: MessageEvent<SmartTurnWorkerResponse>) => void) {
        const set = this.listeners.get(type) ?? new Set();
        set.add(listener);
        this.listeners.set(type, set);
      }

      postMessage(data: SmartTurnWorkerRequest, transfer?: Transferable[]) {
        sent.push({ data, transfer });
        const emit = (response: SmartTurnWorkerResponse) => {
          const event = { data: response } as MessageEvent<SmartTurnWorkerResponse>;
          for (const fn of this.listeners.get("message") ?? []) fn(event);
        };
        if (data.type === "warmup") {
          queueMicrotask(() => emit({ type: "ready", id: data.id }));
        } else {
          queueMicrotask(() =>
            emit({
              type: "result",
              id: data.id,
              complete: true,
              probability: 0.88,
              inferenceMs: 12.5,
            }),
          );
        }
      }

      terminate() {
        terminated = true;
      }
    }

    Object.defineProperty(globalThis, "window", {
      value: { location: { origin: "https://posthumous.example" } },
      configurable: true,
      writable: true,
    });
    Object.defineProperty(globalThis, "Worker", {
      value: MockSmartTurnWorker,
      configurable: true,
      writable: true,
    });

    await loadSmartTurn();
    const callerSamples = new Float32Array([0.1, -0.2, 0.3, -0.4]);
    const prediction = await predictTurn(callerSamples);

    expect(prediction).toEqual({ complete: true, probability: 0.88, inferenceMs: 12.5 });
    expect(await predictComplete(callerSamples)).toBe(0.88);
    expect(sent).toHaveLength(3);
    expect(sent[0]!.data.type).toBe("warmup");
    expect(sent[0]!.data.modelUrl).toBe("https://posthumous.example/smart-turn/smart-turn-v3.2-cpu.onnx");

    const predictReq = sent[1]!;
    expect(predictReq.data.type).toBe("predict");
    if (predictReq.data.type !== "predict") throw new Error("expected predict message");
    // The transferred buffer must be a copy so the caller's audio buffer is never detached.
    expect(predictReq.data.samples.buffer).not.toBe(callerSamples.buffer);
    expect(predictReq.transfer).toEqual([predictReq.data.samples.buffer]);
    expect(Array.from(predictReq.data.samples)).toEqual(Array.from(callerSamples));
    expect(Array.from(callerSamples)).toEqual([
      Math.fround(0.1),
      Math.fround(-0.2),
      Math.fround(0.3),
      Math.fround(-0.4),
    ]);

    disposeSmartTurn();
    expect(terminated).toBe(true);
  });

  it("falls back cleanly past a failing Worker constructor instead of hanging", async () => {
    let workerAttempts = 0;

    class MockFailingWorker {
      constructor() {
        workerAttempts += 1;
        throw new Error("Worker blocked by CSP");
      }
    }

    Object.defineProperty(globalThis, "window", {
      value: { location: { origin: "https://posthumous.example" } },
      configurable: true,
      writable: true,
    });
    Object.defineProperty(globalThis, "Worker", {
      value: MockFailingWorker,
      configurable: true,
      writable: true,
    });

    // Worker construction fails immediately, so smart-turn falls back to the direct ONNX path (which rejects in Node
    // because /smart-turn/ is not fetchable here), and subsequent calls do not re-attempt Worker construction.
    await expect(predictComplete(new Float32Array(1600))).rejects.toThrow();
    await expect(predictComplete(new Float32Array(1600))).rejects.toThrow();
    expect(workerAttempts).toBe(1);
  });
});

describe("smart-turn: FFT", () => {
  it("matches the direct DFT power spectrum on a random frame within 1e-10", () => {
    const frame = new Float64Array(400);
    let seed = 7;
    for (let n = 0; n < 400; n++) {
      seed = (seed * 1103515245 + 12345) % 2147483648;
      frame[n] = seed / 2147483648 - 0.5;
    }
    const fast = framePower(frame);
    for (let k = 0; k <= 200; k++) {
      let re = 0;
      let im = 0;
      for (let n = 0; n < 400; n++) {
        re += frame[n]! * Math.cos((2 * Math.PI * k * n) / 400);
        im -= frame[n]! * Math.sin((2 * Math.PI * k * n) / 400);
      }
      expect(Math.abs(fast[k]! - (re * re + im * im))).toBeLessThan(1e-10);
    }
  });

  it("computes 8 s of features quickly enough for a 400 ms pause", () => {
    const started = performance.now();
    logMelFeatures(lastSeconds(new Float32Array(SMART_TURN_SAMPLES).map((_, i) => Math.sin(i / 7))));
    expect(performance.now() - started).toBeLessThan(400);
  });
});
