/**
 * Live probe of Smart Turn v3.2 on real meeting speech with human turn labels (C-G3, mission v6).
 *
 * Data: AMI meetings, public manual word annotations (word start/end per speaker), and either the single-talker
 * headset channels (default, `PROBE_AUDIO=channels`) or the mixed headset file (`PROBE_AUDIO=mix`). All files are in
 * the git-ignored folder scripts/voice-bench/.data/ami. Meetings: `PROBE_MEETINGS` (comma list, default ES2002a).
 *
 * Labels come from who talks next, not from the model:
 *   complete    the speaker stops for at least 400 ms and another speaker starts before the same speaker resumes.
 *               That is a turn yielded.
 *   incomplete  the speaker stops for at least 400 ms and the same speaker resumes within 1.5 s with nobody else in
 *               between. That is a mid-turn pause.
 * Pauses with overlap, or with silence over 1.5 s before the same speaker resumes, are skipped.
 *
 * Each case is scored at the production decision point: the audio up to 400 ms into the silence
 * (`use-hands-free.ts` `judgeTurn` sends the last 8 s when the pause reaches CANDIDATE_MS). `PROBE_ALLOW_OTHERS=1`
 * keeps cases where another speaker talks in the 8 s before the pause; otherwise they are dropped.
 *
 * Output: pooled AUC, and precision, recall and false-complete rate at the shipped thresholds
 * (0.38 complete, 0.5 neutral, 0.78 hesitant), with per-meeting counts and inference time. Writes JSON to
 * docs/quality/probes/smart-turn-ami-turns-<audio>.json.
 *
 * Run: pnpm --filter @posthumous/web exec tsx scripts/probes/smart-turn-ami-turns.ts
 */
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { join, resolve } from "node:path";
import { performance } from "node:perf_hooks";
import * as ort from "onnxruntime-web";
import {
  SMART_TURN_FRAMES,
  SMART_TURN_MELS,
  SMART_TURN_SAMPLE_RATE,
  SMART_TURN_SAMPLES,
  lastSeconds,
  logMelFeatures,
} from "../../src/lib/talk/smart-turn-core";

const WEB_ROOT = resolve(import.meta.dirname, "..", "..");
const REPO_ROOT = resolve(WEB_ROOT, "..", "..");
const MODEL = join(WEB_ROOT, "public", "smart-turn", "smart-turn-v3.2-cpu.onnx");
const AMI = join(REPO_ROOT, "scripts", "voice-bench", ".data", "ami");
const AUDIO = process.env.PROBE_AUDIO === "mix" ? "mix" : "channels";
const MEETINGS = (process.env.PROBE_MEETINGS ?? "ES2002a").split(",").map((m) => m.trim()).filter(Boolean);
const ALLOW_OTHERS = process.env.PROBE_ALLOW_OTHERS === "1";
const TAG = process.env.PROBE_TAG ?? "";
const OUT = join(REPO_ROOT, "docs", "quality", "probes", `smart-turn-ami-turns-${AUDIO}${TAG}.json`);

// Scoring point: seconds of silence before the verdict is read. Default 0.4 is the production candidate point.
const CANDIDATE_S = Number(process.env.PROBE_SCORE_S ?? 0.4);
// Mid-turn holds: the same speaker resumes within RESUME_MAX_S. Production waits up to 3.0 s on incomplete verdicts;
// the default 1.5 s label window excludes longer holds. A pause only counts if it is still silent at CANDIDATE_S.
const MIN_GAP_S = Math.max(0.4, CANDIDATE_S);
const RESUME_MAX_S = Number(process.env.PROBE_RESUME_MAX_S ?? 1.5);
const WINDOW_S = 8;
const SPEAKERS = ["A", "B", "C", "D"];

type Word = { start: number; end: number; speaker: string; sentenceEnd: boolean };
type Case = { meeting: string; label: 0 | 1; time: number; speaker: string; gap: number; punct: boolean };

/** Word timings for every speaker of one meeting. Punctuation tokens carry no timing and are skipped. */
function readWords(meeting: string): Word[] {
  const out: Word[] = [];
  for (const speaker of SPEAKERS) {
    const xml = readFileSync(join(AMI, "manual", "words", `${meeting}.${speaker}.words.xml`), "latin1");
    // Every token in document order. A punctuation token ends the sentence of the word before it, which is how
    // production's complete_punct lexical state (partial ends in . ? !) can be matched in the labels.
    const re = /<w ([^>]*)>([^<]*)<\/w>/g;
    let m: RegExpExecArray | null;
    let last: Word | null = null;
    while ((m = re.exec(xml))) {
      const attrs = m[1]!;
      if (/punc="true"/.test(attrs)) {
        if (last && (m[2] === "." || m[2] === "?" || m[2] === "!")) last.sentenceEnd = true;
        continue;
      }
      const st = /starttime="([\d.]+)"/.exec(attrs);
      const en = /endtime="([\d.]+)"/.exec(attrs);
      if (!st || !en) continue;
      const start = Number(st[1]);
      const end = Number(en[1]);
      if (end > start) {
        last = { start, end, speaker, sentenceEnd: false };
        out.push(last);
      }
    }
  }
  return out.sort((a, b) => a.start - b.start);
}

/** Labelled pause cases for one meeting, from the time-sorted words. */
function buildCases(meeting: string, words: Word[]): Case[] {
  const cases: Case[] = [];
  const bySpeaker = new Map<string, Word[]>();
  for (const w of words) {
    const list = bySpeaker.get(w.speaker) ?? [];
    list.push(w);
    bySpeaker.set(w.speaker, list);
  }
  const othersTalk = (speaker: string, from: number, to: number): boolean =>
    words.some((w) => w.speaker !== speaker && w.end > from && w.start < to);

  // Turn yielded: the next word overall is another speaker, after a silence of at least MIN_GAP_S.
  for (let i = 0; i < words.length - 1; i += 1) {
    const current = words[i]!;
    const next = words[i + 1]!;
    if (next.speaker === current.speaker) continue;
    const gap = next.start - current.end;
    if (gap < MIN_GAP_S) continue;
    if (!ALLOW_OTHERS && othersTalk(current.speaker, current.end - WINDOW_S, current.end)) continue;
    cases.push({ meeting, label: 1, time: current.end, speaker: current.speaker, gap, punct: current.sentenceEnd });
  }
  // Mid-turn pause: the same speaker resumes within RESUME_MAX_S and nobody else talks in between.
  for (const [speaker, list] of bySpeaker) {
    for (let i = 0; i < list.length - 1; i += 1) {
      const a = list[i]!;
      const b = list[i + 1]!;
      const gap = b.start - a.end;
      if (gap < MIN_GAP_S || gap > RESUME_MAX_S) continue;
      if (othersTalk(speaker, a.end, b.start)) continue;
      if (!ALLOW_OTHERS && othersTalk(speaker, a.end - WINDOW_S, a.end)) continue;
      cases.push({ meeting, label: 0, time: a.end, speaker, gap, punct: a.sentenceEnd });
    }
  }
  return cases;
}

/** Reads a 16-bit PCM mono 16 kHz WAV into Float32 samples in [-1, 1]. Rejects other formats. */
function readWav(path: string): Float32Array {
  const buf = readFileSync(path);
  if (buf.toString("ascii", 0, 4) !== "RIFF") throw new Error(`${path}: not RIFF`);
  let offset = 12;
  let fmt: { channels: number; rate: number; bits: number } | null = null;
  let data: Buffer | null = null;
  while (offset + 8 <= buf.length) {
    const id = buf.toString("ascii", offset, offset + 4);
    const size = buf.readUInt32LE(offset + 4);
    if (id === "fmt ") fmt = { channels: buf.readUInt16LE(offset + 10), rate: buf.readUInt32LE(offset + 12), bits: buf.readUInt16LE(offset + 22) };
    if (id === "data") data = buf.subarray(offset + 8, offset + 8 + size);
    offset += 8 + size + (size % 2);
  }
  if (!fmt || !data) throw new Error(`${path}: missing fmt or data`);
  if (fmt.channels !== 1 || fmt.rate !== SMART_TURN_SAMPLE_RATE || fmt.bits !== 16) {
    throw new Error(`${path}: expected mono 16-bit 16 kHz, got ${fmt.channels}ch ${fmt.rate} Hz ${fmt.bits}-bit`);
  }
  const n = data.length / 2;
  const out = new Float32Array(n);
  for (let i = 0; i < n; i += 1) out[i] = data.readInt16LE(i * 2) / 32768;
  return out;
}

/**
 * Maps speakers to distinct headset channels. Energy is measured during each speaker's words; the one-to-one
 * assignment with the largest total log energy wins (exhaustive over 4! permutations).
 */
function mapSpeakerToChannel(channels: Float32Array[], words: Word[]): Record<string, number> {
  const energy = SPEAKERS.map((speaker) => {
    const spans = words.filter((w) => w.speaker === speaker);
    return channels.map((ch) => {
      let sum = 0;
      let n = 0;
      for (const w of spans) {
        const from = Math.max(0, Math.floor(w.start * SMART_TURN_SAMPLE_RATE));
        const to = Math.min(ch.length, Math.floor(w.end * SMART_TURN_SAMPLE_RATE));
        for (let i = from; i < to; i += 1) {
          sum += ch[i]! * ch[i]!;
          n += 1;
        }
      }
      return Math.log(n ? sum / n + 1e-12 : 1e-12);
    });
  });
  let best: number[] = [0, 1, 2, 3];
  let bestScore = -Infinity;
  const permute = (prefix: number[], rest: number[]): void => {
    if (rest.length === 0) {
      const score = prefix.reduce((acc, ch, row) => acc + energy[row]![ch]!, 0);
      if (score > bestScore) {
        bestScore = score;
        best = [...prefix];
      }
      return;
    }
    rest.forEach((ch, i) => permute([...prefix, ch], rest.filter((_, j) => j !== i)));
  };
  permute([], [0, 1, 2, 3]);
  const map: Record<string, number> = {};
  SPEAKERS.forEach((speaker, row) => {
    map[speaker] = best[row]!;
  });
  return map;
}

function auc(positives: number[], negatives: number[]): number {
  let wins = 0;
  for (const p of positives) for (const n of negatives) wins += p > n ? 1 : p === n ? 0.5 : 0;
  return wins / (positives.length * negatives.length);
}

function percentile(values: number[], p: number): number {
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.min(sorted.length - 1, Math.ceil((p / 100) * sorted.length) - 1)] ?? NaN;
}

type Result = { meeting: string; time: number; speaker: string; label: 0 | 1; punct: boolean; gap: number; probability: number; inferenceMs: number };

async function main(): Promise<void> {
  ort.env.wasm.numThreads = 1;
  const session = await ort.InferenceSession.create(MODEL, { executionProviders: ["wasm"] });
  const results: Result[] = [];
  const channelOfByMeeting: Record<string, Record<string, number>> = {};

  for (const meeting of MEETINGS) {
    const words = readWords(meeting);
    const audioSources: Float32Array[] =
      AUDIO === "mix"
        ? [readWav(join(AMI, `${meeting}.Mix-Headset.wav`))]
        : [0, 1, 2, 3].map((i) => readWav(join(AMI, `${meeting}.Headset-${i}.wav`)));
    const channelOf: Record<string, number> = AUDIO === "mix" ? { A: 0, B: 0, C: 0, D: 0 } : mapSpeakerToChannel(audioSources, words);
    channelOfByMeeting[meeting] = channelOf;

    for (const c of buildCases(meeting, words)) {
      const endSample = Math.round((c.time + CANDIDATE_S) * SMART_TURN_SAMPLE_RATE);
      const startSample = Math.max(0, endSample - SMART_TURN_SAMPLES);
      const source = audioSources[AUDIO === "mix" ? 0 : channelOf[c.speaker]!]!;
      const window = source.subarray(startSample, Math.min(endSample, source.length));
      const started = performance.now();
      const features = logMelFeatures(lastSeconds(window));
      const input = new ort.Tensor("float32", features, [1, SMART_TURN_MELS, SMART_TURN_FRAMES]);
      const out = await session.run({ input_features: input });
      const probability = Number(out[session.outputNames[0]!]!.data[0]);
      results.push({
        meeting,
        time: Number(c.time.toFixed(2)),
        speaker: c.speaker,
        label: c.label,
        punct: c.punct,
        gap: Number(c.gap.toFixed(3)),
        probability: Number(probability.toFixed(4)),
        inferenceMs: Number((performance.now() - started).toFixed(1)),
      });
    }
  }

  const pos = results.filter((r) => r.label === 1).map((r) => r.probability);
  const neg = results.filter((r) => r.label === 0).map((r) => r.probability);
  const atThreshold = (t: number) => {
    const tp = results.filter((r) => r.label === 1 && r.probability > t).length;
    const fp = results.filter((r) => r.label === 0 && r.probability > t).length;
    const fn = results.filter((r) => r.label === 1 && r.probability <= t).length;
    const tn = results.filter((r) => r.label === 0 && r.probability <= t).length;
    return {
      threshold: t,
      precisionComplete: tp + fp ? Number((tp / (tp + fp)).toFixed(4)) : null,
      recallComplete: tp + fn ? Number((tp / (tp + fn)).toFixed(4)) : null,
      accuracy: Number(((tp + tn) / results.length).toFixed(4)),
      falseCompleteRate: fp + tn ? Number((fp / (fp + tn)).toFixed(4)) : null,
    };
  };
  const perMeeting = MEETINGS.map((m) => ({
    meeting: m,
    complete: results.filter((r) => r.meeting === m && r.label === 1).length,
    incomplete: results.filter((r) => r.meeting === m && r.label === 0).length,
  }));
  const summary = {
    model: "smart-turn-v3.2-cpu.onnx",
    audio: AUDIO === "mix" ? "mixed headset file" : "per-speaker headset channel (one-to-one mapping by energy)",
    allowOthersInWindow: ALLOW_OTHERS,
    candidateS: CANDIDATE_S,
    meetings: perMeeting,
    cases: results.length,
    completeCases: pos.length,
    incompleteCases: neg.length,
    aucCompleteVsIncomplete: Number(auc(pos, neg).toFixed(4)),
    completeProbability: { median: percentile(pos, 50), p10: percentile(pos, 10), p90: percentile(pos, 90) },
    incompleteProbability: { median: percentile(neg, 50), p10: percentile(neg, 10), p90: percentile(neg, 90) },
    thresholds: [0.38, 0.5, 0.78].map(atThreshold),
    inferenceMs: { p50: percentile(results.map((r) => r.inferenceMs), 50), p95: percentile(results.map((r) => r.inferenceMs), 95) },
    channelOf: channelOfByMeeting,
    licence: "AMI annotations: CC BY 4.0 per the Edinburgh page; OpenSLR lists CC BY-NC-SA 2.0. Local probe, nothing published.",
  };
  mkdirSync(join(REPO_ROOT, "docs", "quality", "probes"), { recursive: true });
  writeFileSync(OUT, JSON.stringify({ summary, results }, null, 2) + "\n");
  console.log(JSON.stringify(summary, null, 2));
}

main().catch((error: unknown) => {
  console.error(error);
  process.exitCode = 1;
});
