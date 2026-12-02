/**
 * Vietnamese speaker floor: ECAPA cosine on VIVOS test speakers at probe-line lengths (2-5 s).
 *
 * Usage: node <tsx> scripts/voice-bench/tone-f0/vivos-ecapa.ts <VIVOS_ROOT> <ECAPA_ONNX_PATH>
 * The loader refuses a file whose sha256 differs from the pinned ECAPA_ONNX_SHA256.
 * Genuine: same speaker, different utterance (first L seconds of each). Impostor: different speakers.
 * Prints aggregate numbers only (EER, percentiles, counts).
 */
import { readFile } from "node:fs/promises";
import path from "node:path";

import { wavTo16kPcm } from "../../../packages/voice/src/fbank";
import { cosine, loadEcapaSpeakerVerifier } from "../../../packages/voice/src/speaker-onnx";
import { SPEAKER_SIMILARITY_FLOOR } from "../../../packages/voice/src/speaker";

const root = process.argv[2];
const modelPath = process.argv[3];
if (!root || !modelPath) throw new Error("usage: vivos-ecapa.ts <VIVOS_ROOT> <ECAPA_ONNX_PATH>");

const WINDOWS_PER_SPEAKER = 12;
const IMPOSTOR_WINDOWS = 4;
const LENGTHS = [2, 3, 4, 5];

interface Win {
  speaker: string;
  emb: Float64Array;
}

async function testUtts(): Promise<Array<{ speaker: string; wav: string }>> {
  const dir = path.join(root, "test");
  const prompts = await readFile(path.join(dir, "prompts.txt"), "utf8");
  const out: Array<{ speaker: string; wav: string }> = [];
  for (const line of prompts.split(/\r?\n/)) {
    const id = line.trim().split(/\s+/)[0];
    if (!id) continue;
    const speaker = id.split("_")[0] ?? "";
    out.push({ speaker, wav: path.join(dir, "waves", speaker, `${id}.wav`) });
  }
  return out;
}

function eer(genuine: number[], impostor: number[]): { eer: number; threshold: number } {
  const ts = [...new Set([...genuine, ...impostor])].sort((a, b) => a - b);
  let best = { gap: Infinity, eer: 1, threshold: 0 };
  for (const t of ts) {
    const far = impostor.filter((s) => s >= t).length / impostor.length;
    const frr = genuine.filter((s) => s < t).length / genuine.length;
    const gap = Math.abs(far - frr);
    if (gap < best.gap) best = { gap, eer: (far + frr) / 2, threshold: t };
  }
  return { eer: Math.round(best.eer * 10_000) / 10_000, threshold: Math.round(best.threshold * 10_000) / 10_000 };
}

function pct(xs: number[], p: number): number {
  const s = [...xs].sort((a, b) => a - b);
  return s[Math.min(s.length - 1, Math.max(0, Math.ceil((p / 100) * s.length) - 1))] ?? NaN;
}

async function main(): Promise<void> {
  const verifier = await loadEcapaSpeakerVerifier({ path: modelPath });
  const utts = await testUtts();
  const bySpeaker = new Map<string, Array<{ wav: string }>>();
  for (const u of utts) {
    const list = bySpeaker.get(u.speaker) ?? [];
    list.push({ wav: u.wav });
    bySpeaker.set(u.speaker, list);
  }
  const speakers = [...bySpeaker.keys()].sort();
  const report: Record<string, unknown> = {
    testSpeakers: speakers.length,
    loadMs: Math.round(verifier.loadMs),
    speakerFloor: SPEAKER_SIMILARITY_FLOOR,
    lengths: {} as Record<string, unknown>,
  };

  for (const L of LENGTHS) {
    const wins: Win[] = [];
    for (const spk of speakers) {
      const list = bySpeaker.get(spk) ?? [];
      let taken = 0;
      for (const u of list) {
        if (taken >= WINDOWS_PER_SPEAKER) break;
        const pcm = wavTo16kPcm(new Uint8Array(await readFile(u.wav)));
        const n = L * 16_000;
        if (pcm.length < n) continue;
        const emb = await verifier.embedPcm(pcm.slice(0, n), 16_000);
        wins.push({ speaker: spk, emb });
        taken += 1;
      }
    }
    const genuine: number[] = [];
    for (let i = 0; i < wins.length; i += 1) {
      for (let j = i + 1; j < wins.length; j += 1) {
        const a = wins[i];
        const b = wins[j];
        if (a && b && a.speaker === b.speaker) genuine.push(cosine(a.emb, b.emb));
      }
    }
    const firstK = new Map<string, Win[]>();
    for (const w of wins) {
      const list = firstK.get(w.speaker) ?? [];
      if (list.length < IMPOSTOR_WINDOWS) {
        list.push(w);
        firstK.set(w.speaker, list);
      }
    }
    const pool = [...firstK.values()].flat();
    const impostor: number[] = [];
    for (let i = 0; i < pool.length; i += 1) {
      for (let j = i + 1; j < pool.length; j += 1) {
        const a = pool[i];
        const b = pool[j];
        if (a && b && a.speaker !== b.speaker) impostor.push(cosine(a.emb, b.emb));
      }
    }
    const e = eer(genuine, impostor);
    report.lengths = {
      ...(report.lengths as Record<string, unknown>),
      [`${L}s`]: {
        windows: wins.length,
        genuinePairs: genuine.length,
        impostorPairs: impostor.length,
        eer: e.eer,
        eerThreshold: e.threshold,
        genuineMedian: round(pct(genuine, 50)),
        genuineP5: round(pct(genuine, 5)),
        impostorMedian: round(pct(impostor, 50)),
        impostorP95: round(pct(impostor, 95)),
        genuineBelowFloor: round(genuine.filter((s) => s < SPEAKER_SIMILARITY_FLOOR).length / genuine.length),
      },
    };
  }
  console.log(JSON.stringify(report, null, 2));
}

function round(v: number): number {
  return Math.round(v * 10_000) / 10_000;
}

void main();
