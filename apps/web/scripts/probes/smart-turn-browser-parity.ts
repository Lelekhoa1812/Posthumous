/**
 * Smart Turn browser parity (C-G3, conversation gap inventory).
 *
 * The real-audio probes run Smart Turn v3.2 in Node. This script produces the reference the browser must match:
 * six 8 s windows of real AMI meeting audio (ES2002a headset channel 0, local and git-ignored), each scored by the
 * same model with the same feature code as `smart-turn.worker.ts` (logMelFeatures over the last 8 s, input
 * "input_features" [1, 80, 800], output[0]).
 *
 * It writes:
 *   scripts/voice-bench/.data/echo/parity/w{i}.wav   the exact 16-bit windows the browser decodes (git-ignored)
 *   docs/quality/probes/smart-turn-browser-parity.json  the reference probabilities (derived numbers only)
 *
 * The E2E harness (scripts/ui/talk-e2e.mjs, check smart-turn-browser-parity) then runs predictTurn in Chromium on the
 * same windows and requires each probability to agree within the tolerance written here.
 *
 *   pnpm exec tsx scripts/probes/smart-turn-browser-parity.ts
 */
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import * as ort from "onnxruntime-web";
import { SMART_TURN_FRAMES, SMART_TURN_MELS, lastSeconds, logMelFeatures } from "../../src/lib/talk/smart-turn-core";
import { readPcm16Wav, writePcm16Wav } from "./wav-io";

const WEB_ROOT = resolve(import.meta.dirname, "..", "..");
const REPO = resolve(WEB_ROOT, "..", "..");
const SOURCE = join(REPO, "scripts", "voice-bench", ".data", "ami", "ES2002a.Headset-0.wav");
const OUT_DIR = join(REPO, "scripts", "voice-bench", ".data", "echo", "parity");
const OUT_JSON = join(REPO, "docs", "quality", "probes", "smart-turn-browser-parity.json");
const MODEL = join(WEB_ROOT, "public", "smart-turn", "smart-turn-v3.2-cpu.onnx");

const SR = 16_000;
const WINDOW = 8 * SR;
const OFFSETS_S = [20, 60, 100, 140, 180, 220];
export const PARITY_TOLERANCE = 0.01;


async function main() {
  const source = readPcm16Wav(SOURCE);
  mkdirSync(OUT_DIR, { recursive: true });

  ort.env.wasm.numThreads = 1;
  const session = await ort.InferenceSession.create(readFileSync(MODEL), { executionProviders: ["wasm"] });

  const windows: { name: string; file: string; offsetS: number; probability: number }[] = [];
  for (let i = 0; i < OFFSETS_S.length; i++) {
    const offsetS = OFFSETS_S[i]!;
    const start = offsetS * SR;
    if (start + WINDOW > source.length) throw new Error(`source too short for offset ${offsetS} s`);
    const pcm = source.slice(start, start + WINDOW);
    const name = `w${i}`;
    const file = `${name}.wav`;
    writePcm16Wav(join(OUT_DIR, file), pcm);

    // The browser decodes the same int16 values as int16 / 32768, the same as this.
    const float = Float32Array.from(pcm, (v) => v / 32768);
    const features = logMelFeatures(lastSeconds(float));
    const input = new ort.Tensor("float32", features, [1, SMART_TURN_MELS, SMART_TURN_FRAMES]);
    const result = await session.run({ input_features: input });
    const output = result[session.outputNames[0]!];
    if (!output) throw new Error("Smart Turn returned no output");
    windows.push({ name, file, offsetS, probability: Number(output.data[0]) });
  }

  const out = {
    date: "2026-12-07",
    model: "smart-turn-v3.2-cpu.onnx (Pipecat Smart Turn v3.2, CPU)",
    source: "AMI ES2002a.Headset-0 (local, git-ignored); 8 s windows at the offsets listed",
    tolerance: PARITY_TOLERANCE,
    windows: windows.map(({ name, offsetS, probability }) => ({ name, offsetS, probability: Math.round(probability * 1e6) / 1e6 })),
  };
  writeFileSync(OUT_JSON, JSON.stringify(out, null, 2) + "\n");
  console.log(JSON.stringify(out, null, 2));
  console.log(`wrote ${OUT_JSON} and ${windows.length} windows to ${OUT_DIR}`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
