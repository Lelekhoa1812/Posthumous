/**
 * Dedicated Web Worker for Pipecat Smart Turn v3 feature extraction and ONNX WASM inference.
 * Keeps the 800-frame STFT/mel pipeline and WASM execution off the browser main thread.
 *
 * Nothing here logs audio.
 */

import type { InferenceSession, Tensor } from "onnxruntime-web/wasm";
import {
  SMART_TURN_FRAMES,
  SMART_TURN_MELS,
  SMART_TURN_MODEL_URL,
  SMART_TURN_WASM_PATH,
  isTurnComplete,
  lastSeconds,
  logMelFeatures,
  type SmartTurnWorkerRequest,
  type SmartTurnWorkerResponse,
} from "./smart-turn-core";

type WorkerScope = {
  addEventListener: (type: "message", listener: (event: MessageEvent<SmartTurnWorkerRequest>) => void) => void;
  postMessage: (message: SmartTurnWorkerResponse, transfer?: Transferable[]) => void;
};

type Loaded = { ort: typeof import("onnxruntime-web/wasm"); session: InferenceSession };

let loading: Promise<Loaded> | null = null;
let queue: Promise<unknown> = Promise.resolve();

function loadSession(modelUrl: string, wasmPath: string): Promise<Loaded> {
  if (!loading) {
    loading = (async () => {
      const ort = await import("onnxruntime-web/wasm");
      ort.env.wasm.wasmPaths = wasmPath || SMART_TURN_WASM_PATH;
      ort.env.wasm.numThreads = 1;
      const session = await ort.InferenceSession.create(modelUrl || SMART_TURN_MODEL_URL, {
        executionProviders: ["wasm"],
      });
      return { ort, session };
    })();
  }
  return loading;
}

async function handleRequest(request: SmartTurnWorkerRequest): Promise<SmartTurnWorkerResponse> {
  try {
    if (request.type === "warmup") {
      await loadSession(request.modelUrl, request.wasmPath);
      return { type: "ready", id: request.id };
    }
    const started = performance.now();
    const { ort, session } = await loadSession(request.modelUrl, request.wasmPath);
    const features = logMelFeatures(lastSeconds(request.samples));
    const input: Tensor = new ort.Tensor("float32", features, [1, SMART_TURN_MELS, SMART_TURN_FRAMES]);
    const result = await session.run({ input_features: input });
    const output = result[session.outputNames[0]!];
    if (!output) {
      return { type: "error", id: request.id, message: "Smart Turn returned no output" };
    }
    const probability = Number(output.data[0]);
    return {
      type: "result",
      id: request.id,
      complete: isTurnComplete(probability),
      probability,
      inferenceMs: performance.now() - started,
    };
  } catch (error) {
    return {
      type: "error",
      id: request.id,
      message: error instanceof Error ? error.message : "Smart Turn worker failed",
    };
  }
}

const scope = globalThis as unknown as Partial<WorkerScope>;
if (typeof window === "undefined" && typeof scope.addEventListener === "function" && typeof scope.postMessage === "function") {
  const post = scope.postMessage.bind(scope);
  scope.addEventListener("message", (event) => {
    const request = event.data;
    if (!request || typeof request.id !== "number") return;
    const job = queue.then(async () => {
      const response = await handleRequest(request);
      post(response);
    });
    queue = job.catch(() => undefined);
  });
}
