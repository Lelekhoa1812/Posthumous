/**
 * Silero VAD v5 browser parity (C-G5 support). The echo probe runs Silero in Node. This script writes the reference the
 * browser must match: 200 frames (6.4 s) of real AMI meeting audio (ES2002a headset channel 0, local and git-ignored) as a
 * 16-bit WAV, and the per-frame speech probabilities that the same model gives in Node (512-sample frames, 64-sample
 * context, state [2,1,128], sr 16000, as vad-web's Silero wrapper does, state reset at the start of the window).
 *
 * The window is chosen from the first 240 s of the recording: the one with the most frames clearly speech (>0.5) and
 * clearly silence (<0.1), so the parity check covers both ends of the probability range rather than one flat region.
 *
 * Writes scripts/voice-bench/.data/echo/parity/silero.wav (git-ignored) and docs/quality/probes/silero-browser-parity.json.
 * The E2E check silero-browser-parity loads the same model in Chromium and compares every frame.
 *
 *   pnpm exec tsx scripts/probes/silero-browser-parity.ts
 */
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import * as ort from "onnxruntime-web/wasm";
import { readPcm16Wav, writePcm16Wav } from "./wav-io";

const WEB_ROOT = resolve(import.meta.dirname, "..", "..");
const REPO = resolve(WEB_ROOT, "..", "..");
const SOURCE = join(REPO, "scripts", "voice-bench", ".data", "ami", "ES2002a.Headset-0.wav");
const OUT_DIR = join(REPO, "scripts", "voice-bench", ".data", "echo", "parity");
const OUT_JSON = join(REPO, "docs", "quality", "probes", "silero-browser-parity.json");
const MODEL = join(WEB_ROOT, "public", "vad", "silero_vad_v5.onnx");

const SR = 16_000;
const FRAME = 512;
const CONTEXT = 64;
const FRAMES = 200;
const SCAN_FRAMES = Math.floor((240 * SR) / FRAME);
export const SILERO_TOLERANCE = 1e-3;

type Session = Awaited<ReturnType<typeof ort.InferenceSession.create>>;

/** Runs Silero over consecutive frames of `pcm` starting from a fresh state; returns one probability per frame. */
async function runFrames(session: Session, pcm: Int16Array, frames: number): Promise<number[]> {
  let state: ort.TypedTensor<"float32"> = new ort.Tensor("float32", new Float32Array(2 * 128), [2, 1, 128]);
  const sr = new ort.Tensor("int64", [BigInt(SR)], []);
  let context = new Float32Array(CONTEXT);
  const probs: number[] = [];
  for (let f = 0; f < frames; f++) {
    const frame = Float32Array.from(pcm.subarray(f * FRAME, (f + 1) * FRAME), (v) => v / 32768);
    const x = new Float32Array(CONTEXT + FRAME);
    x.set(context, 0);
    x.set(frame, CONTEXT);
    context = frame.slice(-CONTEXT);
    const out = await session.run({ input: new ort.Tensor("float32", x, [1, x.length]), state, sr });
    state = out["stateN"] as ort.TypedTensor<"float32">;
    probs.push(Number(out["output"]!.data[0]));
  }
  return probs;
}

async function main() {
  const source = readPcm16Wav(SOURCE);
  mkdirSync(OUT_DIR, { recursive: true });

  ort.env.wasm.numThreads = 1;
  const session = await ort.InferenceSession.create(readFileSync(MODEL), { executionProviders: ["wasm"] });

  // Scan a continuous pass to find the most informative 200-frame window.
  const scan = await runFrames(session, source.subarray(0, SCAN_FRAMES * FRAME), SCAN_FRAMES);
  let bestStart = 0;
  let bestScore = -1;
  for (let s = 0; s + FRAMES <= scan.length; s++) {
    let hi = 0;
    let lo = 0;
    for (let f = s; f < s + FRAMES; f++) {
      if (scan[f]! > 0.5) hi++;
      else if (scan[f]! < 0.1) lo++;
    }
    const score = Math.min(hi, lo);
    if (score > bestScore) {
      bestScore = score;
      bestStart = s;
    }
  }
  const startSample = bestStart * FRAME;
  const pcm = source.slice(startSample, startSample + FRAMES * FRAME);
  writePcm16Wav(join(OUT_DIR, "silero.wav"), pcm);

  const probs = await runFrames(session, pcm, FRAMES);
  const hi = probs.filter((p) => p > 0.5).length;
  const lo = probs.filter((p) => p < 0.1).length;
  const mean = probs.reduce((a, b) => a + b, 0) / FRAMES;
  const rounded = probs.map((p) => Math.round(p * 1e7) / 1e7);
  writeFileSync(
    OUT_JSON,
    JSON.stringify(
      {
        date: "2026-12-07",
        model: "silero_vad_v5.onnx (vad-web v5 model, onnxruntime-web/wasm)",
        source: `AMI ES2002a.Headset-0 (local, git-ignored), ${FRAMES} frames of 512 samples from ${(startSample / SR).toFixed(3)} s`,
        tolerance: SILERO_TOLERANCE,
        frames: FRAMES,
        framesAbove05: hi,
        framesBelow01: lo,
        meanProbability: Math.round(mean * 1e4) / 1e4,
        probabilities: rounded,
      },
      null,
      2,
    ) + "\n",
  );
  console.log(
    `wrote ${OUT_JSON}: ${FRAMES} frames from ${(startSample / SR).toFixed(2)} s, ${hi} above 0.5, ${lo} below 0.1, mean ${mean.toFixed(4)}`,
  );
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
