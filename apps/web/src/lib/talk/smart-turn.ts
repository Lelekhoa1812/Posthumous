/**
 * Pipecat Smart Turn v3: an audio-native end-of-turn model, run in the browser by onnxruntime-web.
 * Browser only for the model. The feature code (lastSeconds, normalizeWaveform, logMelFeatures) is pure.
 *
 * Input contract, confirmed from primary sources on 2026-12-02:
 * - Model card, BSD-2-Clause, 8M parameters, Whisper Tiny encoder with a linear head:
 *   https://huggingface.co/pipecat-ai/smart-turn-v3
 * - Repo README: "Smart Turn takes 16kHz mono PCM audio as input", "Up to 8 seconds of audio is supported", short
 *   input gets padding at the beginning; licence "BSD 2-clause": https://github.com/pipecat-ai/smart-turn
 * - inference.py (sample code): https://raw.githubusercontent.com/pipecat-ai/smart-turn/main/inference.py
 *   WhisperFeatureExtractor(chunk_length=8); called with sampling_rate=16000, padding="max_length",
 *   max_length=8*16000, truncation=True, do_normalize=True; session input "input_features" (float32);
 *   probability = outputs[0][0]; prediction = 1 if probability > 0.5.
 * - audio_utils.py truncate_audio_to_last_n_seconds: keeps the last 8 s, or pads zeros at the beginning:
 *   https://raw.githubusercontent.com/pipecat-ai/smart-turn/main/audio_utils.py
 * - transformers WhisperFeatureExtractor (Apache-2.0), feature_size=80, n_fft=400, hop_length=160, Slaney mel filters
 *   0 to 8000 Hz, power spectrum, log10, floor 1e-10, drop the last frame, clamp to max-8, (x+4)/4. With do_normalize,
 *   the waveform (not the features) gets zero mean and unit variance before the STFT:
 *   https://github.com/huggingface/transformers/blob/main/src/transformers/models/whisper/feature_extraction_whisper.py
 * - The ONNX file (smart-turn-v3.2-cpu.onnx, latest Pipecat Smart Turn v3 CPU export) was read with onnx: input "input_features"
 *   float32 [batch, 80, 800]; output "logits" float32 [batch, 1]; the graph ends in a Sigmoid node, so the output is
 *   already a probability.
 * - Feature values were checked against the transformers implementation: see test/unit/smart-turn.test.ts.
 *
 * Model file: https://huggingface.co/pipecat-ai/smart-turn-v3/resolve/main/smart-turn-v3.2-cpu.onnx
 * served from /smart-turn/ by scripts/fetch-smart-turn.mjs (sha256 pinned there).
 *
 * Nothing here logs audio.
 */

import type { InferenceSession, Tensor } from "onnxruntime-web/wasm";
import {
  SMART_TURN_FRAMES,
  SMART_TURN_MELS,
  SMART_TURN_MODEL_URL,
  SMART_TURN_SAMPLES,
  SMART_TURN_WASM_PATH,
  isTurnComplete,
  lastSeconds,
  logMelFeatures,
  type SmartTurnPrediction,
  type SmartTurnWorkerRequest,
  type SmartTurnWorkerResponse,
} from "./smart-turn-core";

export {
  SMART_TURN_FRAMES,
  SMART_TURN_MELS,
  SMART_TURN_MODEL_URL,
  SMART_TURN_SAMPLES,
  SMART_TURN_SAMPLE_RATE,
  SMART_TURN_SECONDS,
  SMART_TURN_THRESHOLD,
  SMART_TURN_WASM_PATH,
  framePower,
  hertzToMel,
  isTurnComplete,
  lastSeconds,
  logMelFeatures,
  melFilterBank,
  melToHertz,
  normalizeWaveform,
  type SmartTurnPrediction,
  type SmartTurnWorkerRequest,
  type SmartTurnWorkerResponse,
} from "./smart-turn-core";

type WorkerRequestPayload =
  | { type: "warmup"; modelUrl: string; wasmPath: string }
  | { type: "predict"; samples: Float32Array; modelUrl: string; wasmPath: string };

type PendingRequest = {
  resolve: (response: SmartTurnWorkerResponse) => void;
  reject: (error: Error) => void;
};

type Loaded = { ort: typeof import("onnxruntime-web/wasm"); session: InferenceSession };

let worker: Worker | null = null;
let workerFailed = false;
let nextRequestId = 1;
const pendingRequests = new Map<number, PendingRequest>();

let directLoading: Promise<Loaded> | null = null;
let warmupPromise: Promise<void> | null = null;
let queue: Promise<unknown> = Promise.resolve();

function resolveAssetUrl(path: string): string {
  if (typeof window !== "undefined" && window.location?.origin && window.location.origin !== "null") {
    try {
      return new URL(path, window.location.origin).href;
    } catch {
      return path;
    }
  }
  return path;
}

function failWorker(reason: string): void {
  workerFailed = true;
  const current = worker;
  worker = null;
  if (current) {
    try {
      current.terminate();
    } catch {
      // Ignore cleanup errors when shutting down a broken worker.
    }
  }
  const error = new Error(reason);
  for (const entry of pendingRequests.values()) entry.reject(error);
  pendingRequests.clear();
}

function getWorker(): Worker | null {
  if (workerFailed || typeof Worker === "undefined") return null;
  if (worker) return worker;
  try {
    const instance = new Worker(new URL("./smart-turn.worker.ts", import.meta.url), { type: "module" });
    instance.addEventListener("message", (event: MessageEvent<SmartTurnWorkerResponse>) => {
      const msg = event.data;
      if (!msg || typeof msg.id !== "number") return;
      const entry = pendingRequests.get(msg.id);
      if (!entry) return;
      pendingRequests.delete(msg.id);
      if (msg.type === "error") {
        entry.reject(new Error(msg.message));
      } else {
        entry.resolve(msg);
      }
    });
    instance.addEventListener("error", () => {
      failWorker("Smart Turn worker failed to initialise");
    });
    instance.addEventListener("messageerror", () => {
      failWorker("Smart Turn worker message decoding failed");
    });
    worker = instance;
    return instance;
  } catch {
    workerFailed = true;
    return null;
  }
}

function callWorker(payload: WorkerRequestPayload, transfer?: Transferable[]): Promise<SmartTurnWorkerResponse> {
  const instance = getWorker();
  if (!instance) return Promise.reject(new Error("Smart Turn worker unavailable"));
  const id = nextRequestId++;
  return new Promise<SmartTurnWorkerResponse>((resolve, reject) => {
    pendingRequests.set(id, { resolve, reject });
    try {
      const message: SmartTurnWorkerRequest = { ...payload, id };
      if (transfer && transfer.length > 0) {
        instance.postMessage(message, transfer);
      } else {
        instance.postMessage(message);
      }
    } catch (error) {
      pendingRequests.delete(id);
      const err = error instanceof Error ? error : new Error("Smart Turn worker postMessage failed");
      failWorker(err.message);
      reject(err);
    }
  });
}

function loadDirect(): Promise<Loaded> {
  if (typeof window === "undefined") return Promise.reject(new Error("Smart Turn runs in the browser only"));
  if (!directLoading) {
    directLoading = (async () => {
      const ort = await import("onnxruntime-web/wasm");
      ort.env.wasm.wasmPaths = SMART_TURN_WASM_PATH;
      ort.env.wasm.numThreads = 1;
      const session = await ort.InferenceSession.create(SMART_TURN_MODEL_URL, { executionProviders: ["wasm"] });
      return { ort, session };
    })();
  }
  return directLoading;
}

async function predictDirect(samples16k: Float32Array): Promise<SmartTurnPrediction> {
  const started = performance.now();
  const { ort, session } = await loadDirect();
  const features = logMelFeatures(lastSeconds(samples16k));
  const input: Tensor = new ort.Tensor("float32", features, [1, SMART_TURN_MELS, SMART_TURN_FRAMES]);
  const result = await session.run({ input_features: input });
  const output = result[session.outputNames[0]!];
  if (!output) throw new Error("Smart Turn returned no output");
  const probability = Number(output.data[0]);
  return {
    complete: isTurnComplete(probability),
    probability,
    inferenceMs: performance.now() - started,
  };
}

/**
 * Loads the model once per page, preferring a dedicated Web Worker when available so FFT and ONNX WASM stay off the
 * main thread. Falls back cleanly to the direct main-thread runtime if Worker is unavailable or fails to initialise.
 * A failed load stays failed for the page: the caller falls back to the fixed silence windows. Rejects outside the
 * browser.
 */
export function loadSmartTurn(): Promise<void> {
  if (typeof window === "undefined") return Promise.reject(new Error("Smart Turn runs in the browser only"));
  if (!warmupPromise) {
    warmupPromise = (async () => {
      if (!workerFailed && typeof Worker !== "undefined") {
        try {
          const res = await callWorker({
            type: "warmup",
            modelUrl: resolveAssetUrl(SMART_TURN_MODEL_URL),
            wasmPath: resolveAssetUrl(SMART_TURN_WASM_PATH),
          });
          if (res.type === "ready") return;
        } catch {
          // Worker unavailable or failed to initialise; fall back to the direct main-thread path.
          failWorker("Smart Turn worker warmup failed");
        }
      }
      await loadDirect();
    })();
  }
  return warmupPromise;
}

/**
 * Runs Smart Turn on the last 8 s of 16 kHz mono audio and returns the verdict, probability and inference duration.
 * Uses the dedicated Web Worker automatically in the browser, transferring a copied buffer so the caller's slice is
 * never detached and the main thread performs no FFT or WASM work. Falls back cleanly to the direct path when Worker
 * is unavailable or fails to initialise. Runs are serialised.
 */
export function predictTurn(samples16k: Float32Array): Promise<SmartTurnPrediction> {
  if (typeof window === "undefined") return Promise.reject(new Error("Smart Turn runs in the browser only"));
  const run = queue.then(async (): Promise<SmartTurnPrediction> => {
    if (!workerFailed && typeof Worker !== "undefined") {
      const tail =
        samples16k.length > SMART_TURN_SAMPLES
          ? samples16k.subarray(samples16k.length - SMART_TURN_SAMPLES)
          : samples16k;
      const copy = new Float32Array(tail);
      try {
        const res = await callWorker(
          {
            type: "predict",
            samples: copy,
            modelUrl: resolveAssetUrl(SMART_TURN_MODEL_URL),
            wasmPath: resolveAssetUrl(SMART_TURN_WASM_PATH),
          },
          [copy.buffer],
        );
        if (res.type !== "result") throw new Error("Unexpected Smart Turn worker response");
        return {
          complete: res.complete,
          probability: res.probability,
          inferenceMs: res.inferenceMs,
        };
      } catch {
        // Worker failed: disable it for this page and retry via the direct main-thread path.
        failWorker("Smart Turn worker prediction failed");
      }
    }
    return predictDirect(samples16k);
  });
  queue = run.catch(() => undefined);
  return run;
}

/**
 * Probability (0 to 1) that the speaker has finished, from the last 8 s of 16 kHz mono audio. Runs are serialised.
 * Rejects if the model is unavailable; the caller then keeps the fixed windows.
 */
export function predictComplete(samples16k: Float32Array): Promise<number> {
  return predictTurn(samples16k).then((prediction) => prediction.probability);
}

/** Terminates any active Smart Turn worker and resets cached handles so the next call re-initialises cleanly. */
export function disposeSmartTurn(): void {
  const current = worker;
  worker = null;
  workerFailed = false;
  warmupPromise = null;
  directLoading = null;
  nextRequestId = 1;
  const error = new Error("Smart Turn disposed");
  for (const entry of pendingRequests.values()) entry.reject(error);
  pendingRequests.clear();
  if (current) {
    try {
      current.terminate();
    } catch {
      // Ignore terminate errors during teardown.
    }
  }
}
