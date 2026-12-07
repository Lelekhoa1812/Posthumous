/**
 * Live probe of the shipped Smart Turn v3.2 ONNX model on real recorded speech (C-G3, mission v6).
 *
 * Local only: no network, no paid provider. It runs the same feature path as `smart-turn.worker.ts`
 * (`logMelFeatures(lastSeconds(samples))`, input `input_features`, first output = probability) with
 * onnxruntime-web on the Node wasm backend.
 *
 * Cases, built from each 16 kHz mono clip without any hand labels:
 *   complete   the whole clip followed by 1.0 s of digital silence. The clip is a recorded segment that ends,
 *              so the speaker has finished. This is a weak label: a recording can end mid-sentence.
 *   incomplete the clip cut at an energy valley inside its middle half, followed by 1.0 s of silence. The
 *              original recording continues after the cut, so the speaker had not finished. This label is strong.
 *
 * Output: per-case probability and inference time, AUC of complete against incomplete, and accuracy at the
 * shipped threshold (0.5). Writes JSON to docs/quality/probes/smart-turn-real-audio.json.
 *
 * Run: pnpm --filter @posthumous/web exec tsx scripts/probes/smart-turn-real-audio.ts
 */
import { readFileSync, readdirSync, writeFileSync, mkdirSync } from "node:fs";
import { join, resolve } from "node:path";
import { performance } from "node:perf_hooks";
import * as ort from "onnxruntime-web";
import {
  SMART_TURN_SAMPLE_RATE,
  SMART_TURN_THRESHOLD,
  lastSeconds,
  logMelFeatures,
  SMART_TURN_FRAMES,
  SMART_TURN_MELS,
} from "../../src/lib/talk/smart-turn-core";

const WEB_ROOT = resolve(import.meta.dirname, "..", "..");
const REPO_ROOT = resolve(WEB_ROOT, "..", "..");
const MODEL = join(WEB_ROOT, "public", "smart-turn", "smart-turn-v3.2-cpu.onnx");
const CLIP_DIR = join(REPO_ROOT, "scripts", "voice-bench", ".data", "clips", "heldout");
const OUT = join(REPO_ROOT, "docs", "quality", "probes", `smart-turn-real-audio-silence-${process.env.PROBE_SILENCE_S ?? "1.0"}.json`);
const SILENCE_S = Number(process.env.PROBE_SILENCE_S ?? "1.0");
const FRAME = 320; // 20 ms at 16 kHz

/** Reads a 16-bit PCM mono WAV at 16 kHz into Float32 in [-1, 1]. Rejects anything else. */
function readWav16k(path: string): Float32Array {
  const buf = readFileSync(path);
  if (buf.toString("ascii", 0, 4) !== "RIFF" || buf.toString("ascii", 8, 12) !== "WAVE") throw new Error(`${path}: not RIFF/WAVE`);
  let offset = 12;
  let fmt: { channels: number; rate: number; bits: number } | null = null;
  let data: Buffer | null = null;
  while (offset + 8 <= buf.length) {
    const id = buf.toString("ascii", offset, offset + 4);
    const size = buf.readUInt32LE(offset + 4);
    const body = offset + 8;
    if (id === "fmt ") {
      fmt = { channels: buf.readUInt16LE(body + 2), rate: buf.readUInt32LE(body + 4), bits: buf.readUInt16LE(body + 14) };
    } else if (id === "data") {
      data = buf.subarray(body, body + size);
    }
    offset = body + size + (size % 2);
  }
  if (!fmt || !data) throw new Error(`${path}: missing fmt or data chunk`);
  if (fmt.channels !== 1 || fmt.rate !== SMART_TURN_SAMPLE_RATE || fmt.bits !== 16) {
    throw new Error(`${path}: expected mono 16-bit 16 kHz, got ${fmt.channels}ch ${fmt.rate} Hz ${fmt.bits}-bit`);
  }
  const n = data.length / 2;
  const out = new Float32Array(n);
  for (let i = 0; i < n; i += 1) out[i] = data.readInt16LE(i * 2) / 32768;
  return out;
}

/** RMS per 20 ms frame. */
function frameRms(x: Float32Array): Float32Array {
  const frames = Math.floor(x.length / FRAME);
  const out = new Float32Array(frames);
  for (let f = 0; f < frames; f += 1) {
    let s = 0;
    for (let i = f * FRAME; i < (f + 1) * FRAME; i += 1) s += x[i]! * x[i]!;
    out[f] = Math.sqrt(s / FRAME);
  }
  return out;
}

/** The sample index of the quietest 20 ms frame within ±150 ms of `target`, inside the clip's middle half. */
function valleyNear(rms: Float32Array, targetFrame: number): number {
  const radius = 8; // 8 frames = 160 ms
  let best = targetFrame;
  for (let f = Math.max(0, targetFrame - radius); f <= Math.min(rms.length - 1, targetFrame + radius); f += 1) {
    if (rms[f]! < rms[best]!) best = f;
  }
  return best * FRAME;
}

function withSilence(x: Float32Array): Float32Array {
  const out = new Float32Array(x.length + Math.round(SILENCE_S * SMART_TURN_SAMPLE_RATE));
  out.set(x, 0);
  return out;
}

type Case = { clip: string; kind: "complete" | "incomplete"; cutAtS: number; samples: Float32Array };

function buildCases(clipPath: string, x: Float32Array): Case[] {
  const name = clipPath.split("/").pop()!;
  const cases: Case[] = [];
  cases.push({ clip: name, kind: "complete", cutAtS: x.length / SMART_TURN_SAMPLE_RATE, samples: withSilence(x) });
  const rms = frameRms(x);
  // Two interior cuts per clip, at 35 % and 65 % of its length, each snapped to a quiet frame.
  for (const fraction of [0.35, 0.65]) {
    const at = valleyNear(rms, Math.floor((rms.length * fraction)));
    if (at < x.length * 0.25 || at > x.length * 0.75) continue; // stay inside the middle half
    cases.push({ clip: name, kind: "incomplete", cutAtS: at / SMART_TURN_SAMPLE_RATE, samples: withSilence(x.subarray(0, at)) });
  }
  return cases;
}

/** AUC by the Mann-Whitney rank formulation (ties count half). */
function auc(positives: number[], negatives: number[]): number {
  let wins = 0;
  for (const p of positives) for (const n of negatives) wins += p > n ? 1 : p === n ? 0.5 : 0;
  return wins / (positives.length * negatives.length);
}

function percentile(values: number[], p: number): number {
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.min(sorted.length - 1, Math.ceil((p / 100) * sorted.length) - 1)] ?? NaN;
}

async function main(): Promise<void> {
  ort.env.wasm.numThreads = 1;
  const session = await ort.InferenceSession.create(MODEL, { executionProviders: ["wasm"] });
  const clips = readdirSync(CLIP_DIR).filter((f) => /^heldout-\d+\.wav$/.test(f)).sort();
  const cases: Case[] = [];
  for (const f of clips) cases.push(...buildCases(join(CLIP_DIR, f), readWav16k(join(CLIP_DIR, f))));

  const results: { clip: string; kind: string; cutAtS: number; probability: number; complete: boolean; inferenceMs: number }[] = [];
  // One warm-up run so the first measured inference is not a cold start.
  {
    const warm = new ort.Tensor("float32", logMelFeatures(lastSeconds(cases[0]!.samples)), [1, SMART_TURN_MELS, SMART_TURN_FRAMES]);
    await session.run({ input_features: warm });
  }
  for (const c of cases) {
    const started = performance.now();
    const features = logMelFeatures(lastSeconds(c.samples));
    const input = new ort.Tensor("float32", features, [1, SMART_TURN_MELS, SMART_TURN_FRAMES]);
    const out = await session.run({ input_features: input });
    const probability = Number(out[session.outputNames[0]!]!.data[0]);
    results.push({
      clip: c.clip,
      kind: c.kind,
      cutAtS: Number(c.cutAtS.toFixed(3)),
      probability: Number(probability.toFixed(4)),
      complete: probability > SMART_TURN_THRESHOLD,
      inferenceMs: Number((performance.now() - started).toFixed(1)),
    });
  }

  const complete = results.filter((r) => r.kind === "complete").map((r) => r.probability);
  const incomplete = results.filter((r) => r.kind === "incomplete").map((r) => r.probability);
  const correct = results.filter((r) => (r.kind === "complete") === r.complete).length;
  const summary = {
    model: "smart-turn-v3.2-cpu.onnx",
    trailingSilenceS: SILENCE_S,
    threshold: SMART_TURN_THRESHOLD,
    clips: clips.length,
    cases: results.length,
    completeCases: complete.length,
    incompleteCases: incomplete.length,
    aucCompleteVsIncomplete: Number(auc(complete, incomplete).toFixed(4)),
    accuracyAtThreshold: Number((correct / results.length).toFixed(4)),
    completeProbability: { median: percentile(complete, 50), p10: percentile(complete, 10) },
    incompleteProbability: { median: percentile(incomplete, 50), p90: percentile(incomplete, 90) },
    inferenceMs: { p50: percentile(results.map((r) => r.inferenceMs), 50), p95: percentile(results.map((r) => r.inferenceMs), 95), max: Math.max(...results.map((r) => r.inferenceMs)) },
    note: "complete labels are weak (a recording may end mid-sentence); incomplete labels are strong (speech continues in the source).",
  };
  mkdirSync(join(REPO_ROOT, "docs", "quality", "probes"), { recursive: true });
  writeFileSync(OUT, JSON.stringify({ summary, results }, null, 2) + "\n");
  console.log(JSON.stringify(summary, null, 2));
}

main().catch((error: unknown) => {
  console.error(error);
  process.exitCode = 1;
});
