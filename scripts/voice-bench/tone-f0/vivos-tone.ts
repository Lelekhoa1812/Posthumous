/**
 * Fit the F0 tone classifier on VIVOS train speakers, evaluate on speaker-disjoint test speakers.
 *
 * Usage: node <tsx> scripts/voice-bench/tone-f0/vivos-tone.ts <VIVOS_ROOT> [--write-params]
 * VIVOS_ROOT is the directory that holds train/ and test/ (prompts.txt, waves/, genders.txt).
 * Writes packages/voice/src/metrics/tone-f0-params.json only with --write-params. Prints aggregate numbers only.
 * No corpus audio, text or speaker IDs are written into the repo.
 */
import { readFile, readdir, writeFile } from "node:fs/promises";
import path from "node:path";

import { wavTo16kPcm } from "../../../packages/voice/src/fbank";
import { viToneOfSyllable, type ViTone } from "../../../packages/voice/src/metrics/text";
import {
  DEFAULT_TONE_F0_PARAMS,
  F0_CONFIDENCE_FLOOR,
  TONE_CLASSES,
  analyseUtterance,
  classifySyllable,
  fitToneClassifier,
  southernClass,
  syllablesOf,
  toneErrorRate,
  trackF0,
  type ToneF0Params,
} from "../../../packages/voice/src/metrics/tone-f0";

interface Utt {
  id: string;
  speaker: string;
  text: string;
  wav: string;
}

const root = process.argv[2];
const writeParams = process.argv.includes("--write-params");
if (!root) throw new Error("usage: vivos-tone.ts <VIVOS_ROOT> [--write-params]");
const PARAMS_PATH = path.resolve("packages/voice/src/metrics/tone-f0-params.json");

async function readUtts(split: "train" | "test"): Promise<Utt[]> {
  const dir = path.join(root, split);
  const prompts = await readFile(path.join(dir, "prompts.txt"), "utf8");
  const out: Utt[] = [];
  for (const line of prompts.split(/\r?\n/)) {
    const m = /^(\S+)\s+(.+)$/.exec(line.trim());
    if (!m) continue;
    const id = m[1] ?? "";
    const speaker = id.split("_")[0] ?? "";
    out.push({ id, speaker, text: (m[2] ?? "").normalize("NFC"), wav: path.join(dir, "waves", speaker, `${id}.wav`) });
  }
  return out;
}

function pct(sorted: number[], p: number): number {
  if (sorted.length === 0) return NaN;
  const i = Math.min(sorted.length - 1, Math.max(0, Math.ceil((p / 100) * sorted.length) - 1));
  return sorted[i] ?? NaN;
}

async function main(): Promise<void> {
  const train = await readUtts("train");
  const test = await readUtts("test");
  const trainSpk = new Set(train.map((u) => u.speaker));
  const testSpk = new Set(test.map((u) => u.speaker));
  const overlap = [...testSpk].filter((s) => trainSpk.has(s)).length;
  if (overlap > 0) throw new Error("speaker overlap between train and test");

  // Training: trusted utterances only (valley segmentation, confidence at or above the floor). Labels from diacritics.
  const rows: Array<{ x: number[]; y: ViTone }> = [];
  let trainUttTrusted = 0;
  let trainUttTotal = 0;
  for (const u of train) {
    trainUttTotal += 1;
    const toks = syllablesOf(u.text);
    if (toks.length === 0) continue;
    const pcm = wavTo16kPcm(new Uint8Array(await readFile(u.wav)));
    const a = analyseUtterance(trackF0(pcm, 16_000), toks.length);
    if (a.segmentation !== "valley" || a.confidence < F0_CONFIDENCE_FLOOR) continue;
    trainUttTrusted += 1;
    for (const s of a.syllables) {
      if (!s.usable) continue;
      rows.push({ x: s.x, y: viToneOfSyllable(toks[s.index] ?? "") });
    }
  }
  const params: ToneF0Params = fitToneClassifier(rows, { epochs: 400, l2: 1e-3, trainSpeakers: trainSpk.size });
  if (writeParams) await writeFile(PARAMS_PATH, `${JSON.stringify(params, null, 2)}\n`);

  // Test: speaker-disjoint. Syllable-level accuracy, 6-class and 5-class (hoi and nga merged), per tone.
  const conf: Record<ViTone, Record<ViTone, number>> = {} as Record<ViTone, Record<ViTone, number>>;
  for (const t of TONE_CLASSES) conf[t] = Object.fromEntries(TONE_CLASSES.map((k) => [k, 0])) as Record<ViTone, number>;
  let scored = 0;
  let correct = 0;
  let c5Scored = 0;
  let c5Correct = 0;
  const rates: number[] = [];
  let notMeasured = 0;
  let valleyUtts = 0;
  let equalUtts = 0;
  const testSpeakerCount = testSpk.size;
  for (const u of test) {
    const bytes = new Uint8Array(await readFile(u.wav));
    const toks = syllablesOf(u.text);
    if (toks.length === 0) continue;
    const pcm = wavTo16kPcm(bytes);
    const a = analyseUtterance(trackF0(pcm, 16_000), toks.length);
    if (a.segmentation === "valley") valleyUtts += 1;
    else equalUtts += 1;
    const trusted = a.confidence >= F0_CONFIDENCE_FLOOR;
    if (trusted) {
      for (const s of a.syllables) {
        if (!s.usable) continue;
        const ref = viToneOfSyllable(toks[s.index] ?? "");
        const pred = classifySyllable(s.x, params);
        conf[ref][pred] += 1;
        scored += 1;
        if (pred === ref) correct += 1;
        if (southernClass(pred) === southernClass(ref)) c5Correct += 1;
        c5Scored += 1;
      }
    }
    const r = toneErrorRate(bytes, u.text, params);
    if (r.rate === null) notMeasured += 1;
    else rates.push(r.rate);
  }
  const perTone = Object.fromEntries(
    TONE_CLASSES.map((t) => {
      const total = Object.values(conf[t]).reduce((x, y) => x + y, 0);
      return [t, { syllables: total, accuracy: total ? round(conf[t][t] / total) : null }];
    }),
  );
  rates.sort((p, q) => p - q);
  const summary = {
    trainSpeakers: trainSpk.size,
    trainUtterances: trainUttTotal,
    trainTrustedUtterances: trainUttTrusted,
    trainSyllables: rows.length,
    testSpeakers: testSpeakerCount,
    testUtterances: test.length,
    testValleyUtterances: valleyUtts,
    testEqualFallbackUtterances: equalUtts,
    testSyllablesScored: scored,
    accuracy6Class: round(correct / Math.max(1, scored)),
    accuracy5ClassSouthern: round(c5Correct / Math.max(1, c5Scored)),
    perTone,
    genuineToneErrorRate: {
      measuredUtterances: rates.length,
      notMeasuredUtterances: notMeasured,
      median: round(pct(rates, 50)),
      p90: round(pct(rates, 90)),
    },
    confusion6: conf,
    paramsWritten: writeParams,
    defaultParamsIsFitted: DEFAULT_TONE_F0_PARAMS.fit.trainSyllables > 0,
  };
  console.log(JSON.stringify(summary, null, 2));
}

function round(v: number): number {
  return Math.round(v * 10_000) / 10_000;
}

void main();
