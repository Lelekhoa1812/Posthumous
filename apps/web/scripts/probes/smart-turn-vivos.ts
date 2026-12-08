/**
 * Vietnamese end-of-turn probe of Smart Turn v3.2 on licensed read speech (C-G6, 2026-12-09).
 *
 * Data: VIVOS test split (CC BY-NC-SA 4.0, owner-approved 2026-12-02 for private, non-commercial benchmarking), in the
 * git-ignored folder scripts/voice-bench/.data/vivos. Each file is one read sentence by one speaker.
 *
 * Cases, built the way Smart Turn's own synthetic incomplete data are built:
 *   complete    the whole sentence, trimmed at its last voiced frame, then 400 ms of near-silence.
 *   incomplete  the same sentence cut at the start of its longest internal pause (at least 60 ms, between 25% and 80%
 *               of the voiced span), then 400 ms of near-silence. Sentences with no such pause give no incomplete case.
 * The 400 ms is the production decision point (`CANDIDATE_MS`; `judgeTurn` sends the last 8 s).
 *
 * Read speech is not reminiscing conversation: the numbers bound the model on Vietnamese prosody, not on a family
 * talking. They are compared with Smart Turn's own published Vietnamese row (79.38% accuracy, CPU).
 *
 * Output: AUC, and for each threshold the early-cut rate (incomplete judged complete), the missed-end rate (complete
 * judged incomplete) and accuracy, per speaker and pooled, with inference time. No audio or text is written.
 *
 * English control (`PROBE_SET=en-oral-history`): the same construction on the voice-bench oral-history candidate clips
 * (Borman and Schirra, older speakers reminiscing) whose transcript ends a sentence. It shows whether a weak Vietnamese
 * score is the model or this construction.
 *
 * Run: pnpm --filter @posthumous/web exec tsx scripts/probes/smart-turn-vivos.ts   (PROBE_LIMIT=n caps sentences)
 */
import { readdirSync, readFileSync, writeFileSync, mkdirSync, existsSync } from "node:fs";
import { join, resolve } from "node:path";
import { performance } from "node:perf_hooks";
import * as ort from "onnxruntime-web";
import { SMART_TURN_FRAMES, SMART_TURN_MELS, lastSeconds, logMelFeatures } from "../../src/lib/talk/smart-turn-core";
import { readPcm16Wav, PARITY_SR } from "./wav-io";

const WEB_ROOT = resolve(import.meta.dirname, "..", "..");
const REPO_ROOT = resolve(WEB_ROOT, "..", "..");
const MODEL = join(WEB_ROOT, "public", "smart-turn", process.env.PROBE_MODEL ?? "smart-turn-v3.2-cpu.onnx");
const WAVES = join(REPO_ROOT, "scripts", "voice-bench", ".data", "vivos", "vivos", "test", "waves");
const SET = process.env.PROBE_SET === "en-oral-history" ? "en-oral-history" : "vivos";
const CANDIDATES = join(REPO_ROOT, "scripts", "voice-bench", ".data", "candidates.json");
const OUT = join(
  REPO_ROOT,
  "docs",
  "quality",
  "probes",
  `smart-turn-${SET === "vivos" ? "vivos" : "en-oral-history"}${process.env.PROBE_TAG ?? ""}.json`,
);

/** The sentences to score: [speaker, wav path] pairs. */
function sources(): [string, string][] {
  if (SET === "vivos") {
    if (!existsSync(WAVES)) throw new Error(`VIVOS test waves not found at ${WAVES}`);
    return readdirSync(WAVES)
      .sort()
      .flatMap((speaker) =>
        readdirSync(join(WAVES, speaker))
          .filter((f) => f.endsWith(".wav"))
          .sort()
          .map((f): [string, string] => [speaker, join(WAVES, speaker, f)]),
      );
  }
  const all = JSON.parse(readFileSync(CANDIDATES, "utf8")) as Record<string, { text: string; path16?: string }[]>;
  return Object.entries(all).flatMap(([speaker, items]) =>
    items
      .filter((item) => item.path16 && existsSync(item.path16) && /[.!?]["”’']?\s*$/u.test(item.text))
      .map((item): [string, string] => [speaker, item.path16!]),
  );
}
const LIMIT = Number(process.env.PROBE_LIMIT ?? 0);

const FRAME = 320; // 20 ms at 16 kHz
const SILENCE_S = 0.4;
const MIN_PAUSE_FRAMES = 3; // 60 ms
const THRESHOLDS = [0.5, 0.78];
/** Deterministic low-level noise for the appended silence, as a room is never digital zero. */
const DITHER = 2e-4;

function frameRms(x: Float32Array): number[] {
  const out: number[] = [];
  for (let i = 0; i + FRAME <= x.length; i += FRAME) {
    let s = 0;
    for (let j = i; j < i + FRAME; j++) s += x[j]! * x[j]!;
    out.push(Math.sqrt(s / FRAME));
  }
  return out;
}

function percentile(values: number[], p: number): number {
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.min(sorted.length - 1, Math.floor(p * sorted.length))] ?? 0;
}

/** Voiced frames: RMS above 10% of the sentence's 95th-percentile frame RMS. */
function voicedMask(rms: number[]): boolean[] {
  const floor = 0.1 * percentile(rms, 0.95);
  return rms.map((value) => value > floor);
}

function withSilence(speech: Float32Array, seed: number): Float32Array {
  const pad = Math.round(SILENCE_S * PARITY_SR);
  const out = new Float32Array(speech.length + pad);
  out.set(speech);
  let s = seed >>> 0 || 1;
  for (let i = speech.length; i < out.length; i++) {
    s = (s * 1664525 + 1013904223) >>> 0;
    out[i] = ((s / 0xffffffff) * 2 - 1) * DITHER;
  }
  return out;
}

type Case = { speaker: string; label: 0 | 1; probability: number };

function auc(cases: Case[]): number {
  const pos = cases.filter((c) => c.label === 1).map((c) => c.probability);
  const neg = cases.filter((c) => c.label === 0).map((c) => c.probability);
  if (!pos.length || !neg.length) return Number.NaN;
  let wins = 0;
  for (const p of pos) for (const n of neg) wins += p > n ? 1 : p === n ? 0.5 : 0;
  return wins / (pos.length * neg.length);
}

function rates(cases: Case[], threshold: number) {
  const complete = cases.filter((c) => c.label === 1);
  const incomplete = cases.filter((c) => c.label === 0);
  const earlyCuts = incomplete.filter((c) => c.probability >= threshold).length;
  const missedEnds = complete.filter((c) => c.probability < threshold).length;
  const correct = complete.length - missedEnds + (incomplete.length - earlyCuts);
  return {
    threshold,
    earlyCutRate: round(earlyCuts / Math.max(1, incomplete.length)),
    missedEndRate: round(missedEnds / Math.max(1, complete.length)),
    accuracy: round(correct / Math.max(1, cases.length)),
  };
}

function quantiles(values: number[]) {
  return { p10: round(percentile(values, 0.1)), median: round(percentile(values, 0.5)), p90: round(percentile(values, 0.9)) };
}

function round(value: number): number {
  return Math.round(value * 10_000) / 10_000;
}

async function main(): Promise<void> {
  ort.env.wasm.numThreads = 1;
  const session = await ort.InferenceSession.create(MODEL, { executionProviders: ["wasm"] });
  const score = async (audio: Float32Array): Promise<{ p: number; ms: number }> => {
    const t0 = performance.now();
    const features = logMelFeatures(lastSeconds(audio));
    const input = new ort.Tensor("float32", features, [1, SMART_TURN_MELS, SMART_TURN_FRAMES]);
    const out = await session.run({ input_features: input });
    return { p: Number(out[session.outputNames[0]!]!.data[0]), ms: performance.now() - t0 };
  };

  const cases: Case[] = [];
  const inferenceMs: number[] = [];
  let sentences = 0;
  let noPause = 0;
  {
    for (const [speaker, path] of sources()) {
      if (LIMIT && sentences >= LIMIT) break;
      const pcm = readPcm16Wav(path);
      const x = Float32Array.from(pcm, (v) => v / 32768);
      const rms = frameRms(x);
      const voiced = voicedMask(rms);
      const first = voiced.indexOf(true);
      const last = voiced.lastIndexOf(true);
      if (first < 0 || last - first < 25) continue; // under 0.5 s of speech
      sentences += 1;
      const seed = sentences * 7919;

      const complete = await score(withSilence(x.subarray(0, (last + 1) * FRAME), seed));
      cases.push({ speaker, label: 1, probability: complete.p });
      inferenceMs.push(complete.ms);

      // Longest internal pause inside 25%..80% of the voiced span.
      const lo = first + Math.floor(0.25 * (last - first));
      const hi = first + Math.floor(0.8 * (last - first));
      let best: { start: number; len: number } | null = null;
      for (let i = lo; i <= hi; i++) {
        if (voiced[i] || !voiced[i - 1]) continue;
        let j = i;
        while (j <= last && !voiced[j]) j++;
        const len = j - i;
        if (len >= MIN_PAUSE_FRAMES && (!best || len > best.len)) best = { start: i, len };
      }
      if (!best) {
        noPause += 1;
        continue;
      }
      const incomplete = await score(withSilence(x.subarray(0, best.start * FRAME), seed + 1));
      cases.push({ speaker, label: 0, probability: incomplete.p });
      inferenceMs.push(incomplete.ms);
    }
  }

  const speakers = [...new Set(cases.map((c) => c.speaker))];
  const result = {
    date: new Date().toISOString().slice(0, 10),
    model: MODEL.split("/").at(-1),
    data:
      SET === "vivos"
        ? "VIVOS test split (read Vietnamese, 19 speakers), CC BY-NC-SA 4.0, private benchmark only"
        : "Oral-history candidate clips ending a sentence (Borman, Schirra; English, older speakers), voice-bench",
    probabilities: {
      complete: quantiles(cases.filter((c) => c.label === 1).map((c) => c.probability)),
      incomplete: quantiles(cases.filter((c) => c.label === 0).map((c) => c.probability)),
    },
    decisionPointS: SILENCE_S,
    sentences,
    sentencesWithoutInternalPause: noPause,
    completeCases: cases.filter((c) => c.label === 1).length,
    incompleteCases: cases.filter((c) => c.label === 0).length,
    auc: round(auc(cases)),
    pooled: THRESHOLDS.map((t) => rates(cases, t)),
    perSpeaker: speakers.map((speaker) => {
      const mine = cases.filter((c) => c.speaker === speaker);
      return { speaker, cases: mine.length, auc: round(auc(mine)), at: THRESHOLDS.map((t) => rates(mine, t)) };
    }),
    inferenceMs: { p50: round(percentile(inferenceMs, 0.5)), p95: round(percentile(inferenceMs, 0.95)) },
    publishedReference: "Smart Turn v3.2 CPU, Vietnamese: accuracy 79.38%, premature cut-offs 8.86%, missed ends 11.75%",
  };
  mkdirSync(join(REPO_ROOT, "docs", "quality", "probes"), { recursive: true });
  writeFileSync(OUT, `${JSON.stringify(result, null, 2)}\n`);
  console.log(JSON.stringify({ ...result, perSpeaker: undefined }, null, 2));
}

void main();
