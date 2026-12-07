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

/** Reads a 16-bit mono 16 kHz PCM WAV and returns the raw samples. Rejects anything else. */
export function readPcm16Wav(path: string): Int16Array {
  const b = readFileSync(path);
  if (b.toString("ascii", 0, 4) !== "RIFF" || b.toString("ascii", 8, 12) !== "WAVE") throw new Error(`not a WAV: ${path}`);
  let off = 12;
  let fmtOk = false;
  while (off + 8 <= b.length) {
    const id = b.toString("ascii", off, off + 4);
    const size = b.readUInt32LE(off + 4);
    if (id === "fmt ") {
      const format = b.readUInt16LE(off + 8);
      const channels = b.readUInt16LE(off + 10);
      const rate = b.readUInt32LE(off + 12);
      const bits = b.readUInt16LE(off + 22);
      if (!((format === 1 || format === 0xfffe) && channels === 1 && rate === SR && bits === 16)) {
        throw new Error(`need 16-bit mono 16 kHz PCM, got format ${format} ch ${channels} rate ${rate} bits ${bits}`);
      }
      fmtOk = true;
    }
    if (id === "data") {
      if (!fmtOk) throw new Error("data before fmt");
      const n = Math.floor(size / 2);
      const out = new Int16Array(n);
      for (let i = 0; i < n; i++) out[i] = b.readInt16LE(off + 8 + 2 * i);
      return out;
    }
    off += 8 + size + (size & 1);
  }
  throw new Error(`no data chunk in ${path}`);
}

/** Writes 16-bit mono 16 kHz PCM WAV. */
export function writePcm16Wav(path: string, pcm: Int16Array): void {
  const data = Buffer.alloc(pcm.length * 2);
  for (let i = 0; i < pcm.length; i++) data.writeInt16LE(pcm[i]!, 2 * i);
  const header = Buffer.alloc(44);
  header.write("RIFF", 0, "ascii");
  header.writeUInt32LE(36 + data.length, 4);
  header.write("WAVE", 8, "ascii");
  header.write("fmt ", 12, "ascii");
  header.writeUInt32LE(16, 16);
  header.writeUInt16LE(1, 20);
  header.writeUInt16LE(1, 22);
  header.writeUInt32LE(SR, 24);
  header.writeUInt32LE(SR * 2, 28);
  header.writeUInt16LE(2, 32);
  header.writeUInt16LE(16, 34);
  header.write("data", 36, "ascii");
  header.writeUInt32LE(data.length, 40);
  writeFileSync(path, Buffer.concat([header, data]));
}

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
