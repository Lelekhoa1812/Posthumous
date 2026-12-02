/**
 * Browser voice activity detection: Silero VAD (model "v5") run by onnxruntime-web through
 * @ricky0123/vad-web. Browser only: load it with a dynamic import from an effect, never at module scope.
 *
 * The model, the AudioWorklet and the ONNX Runtime WASM are served from /vad/, copied from node_modules
 * by scripts/copy-vad-assets.mjs before dev and build.
 */

export const VAD_SAMPLE_RATE = 16_000;
export const VAD_FRAME_SAMPLES = 512;
export const VAD_FRAME_MS = (VAD_FRAME_SAMPLES / VAD_SAMPLE_RATE) * 1000;

const ASSET_PATH = "/vad/";

export type VoiceFrame = {
  /** Silero speech probability for this frame, 0 to 1. */
  speechProb: number;
  /** The frame's 16 kHz mono samples. Copied; safe to keep. */
  samples: Float32Array;
};

export type VoiceDetector = {
  start(): Promise<void>;
  destroy(): Promise<void>;
};

/**
 * Wraps the microphone stream the caller already opened. The detector never stops that stream's
 * tracks; the caller owns them.
 */
export async function createVoiceDetector(stream: MediaStream, onFrame: (frame: VoiceFrame) => void): Promise<VoiceDetector> {
  const { MicVAD } = await import("@ricky0123/vad-web");
  const vad = await MicVAD.new({
    model: "v5",
    baseAssetPath: ASSET_PATH,
    onnxWASMBasePath: ASSET_PATH,
    startOnLoad: false,
    processorType: "auto",
    // One WASM thread. Multi-threaded WASM needs cross-origin isolation, which this app does not set.
    ortConfig: (ort) => {
      ort.env.wasm.numThreads = 1;
    },
    getStream: async () => stream,
    // The caller owns the stream. The detector must not stop its tracks when it pauses.
    pauseStream: async () => undefined,
    resumeStream: async () => stream,
    onFrameProcessed: (probabilities, frame) => {
      onFrame({ speechProb: probabilities.isSpeech, samples: frame.slice() });
    },
    onVADMisfire: () => undefined,
    onSpeechStart: () => undefined,
    onSpeechRealStart: () => undefined,
    onSpeechEnd: () => undefined,
  });
  return {
    start: () => vad.start(),
    destroy: () => vad.destroy(),
  };
}
