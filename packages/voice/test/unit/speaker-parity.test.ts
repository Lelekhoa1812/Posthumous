import { readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { cosine, loadEcapaSpeakerVerifier, subjectCentroid } from "../../src/speaker-onnx";

const enabled = process.env.VOICE_BENCH_DATA === "1";
const repo = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../../..");

interface ManifestItem {
  id: string;
  path16: string;
}

interface EmbeddingRow {
  id: string;
  embedding: number[];
}

function median(values: number[]): number {
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  if (sorted.length % 2 === 1) return sorted[mid] ?? 0;
  return ((sorted[mid - 1] ?? 0) + (sorted[mid] ?? 0)) / 2;
}

describe.skipIf(!enabled)("ECAPA TypeScript parity", () => {
  it(
    "matches Python embeddings and the Borman bench medians",
    async () => {
      const manifest = JSON.parse(readFileSync(path.join(repo, "scripts/voice-bench/.data/manifest.json"), "utf8")) as {
        sets: Record<string, ManifestItem[]>;
      };
      const reference = JSON.parse(
        readFileSync(path.join(repo, "scripts/voice-bench/.data/ecapa/python-embeddings.json"), "utf8"),
      ) as { sets: Record<string, EmbeddingRow[]> };
      const modelPath = process.env.SPEAKER_ONNX_PATH ?? path.join(repo, "scripts/voice-bench/.data/ecapa/ecapa-tdnn.onnx");
      const verifier = await loadEcapaSpeakerVerifier({ path: modelPath, intraOpNumThreads: 1 });
      const pairCosine: number[] = [];
      const vectors = new Map<string, Float64Array[]>();
      const clipMs: number[] = [];
      let firstMs = 0;
      for (const [name, items] of Object.entries(manifest.sets)) {
        if (name === "scribe_floor") continue;
        const byId = new Map((reference.sets[name] ?? []).map((row) => [row.id, row.embedding]));
        const rows: Float64Array[] = [];
        for (const item of items) {
          const python = byId.get(item.id);
          if (!python) throw new Error(`missing python embedding for ${name}`);
          const bytes = new Uint8Array(readFileSync(item.path16));
          const started = performance.now();
          const embedding = await verifier.embedWav(bytes);
          const elapsed = performance.now() - started;
          if (firstMs === 0) firstMs = elapsed;
          clipMs.push(elapsed);
          pairCosine.push(cosine(embedding, python));
          rows.push(embedding);
        }
        vectors.set(name, rows);
      }
      const sortedPairs = [...pairCosine].sort((a, b) => a - b);
      const pairMedian = median(pairCosine);
      const pairMin = sortedPairs[0] ?? 0;
      const train = vectors.get("train");
      if (!train) throw new Error("missing train embeddings");
      const centre = subjectCentroid(train);
      const bench: Record<string, number> = {
        heldout: 0.827,
        interviewer: 0.056,
        schirra: 0.154,
        fish_heldout: 0.807,
        fish_probe: 0.713,
      };
      const got: Record<string, number> = {};
      for (const [name, target] of Object.entries(bench)) {
        const rows = vectors.get(name);
        if (!rows) throw new Error(`missing set ${name}`);
        const scores = rows.map((row) => cosine(row, centre));
        got[name] = median(scores);
        expect(Math.abs(got[name] - target)).toBeLessThanOrEqual(0.02);
      }
      expect(pairMedian).toBeGreaterThanOrEqual(0.995);
      expect(pairMin).toBeGreaterThanOrEqual(0.98);
      const summary = {
        loadMs: Math.round(verifier.loadMs),
        firstClipMs: Math.round(firstMs),
        medianClipMs: Math.round(median(clipMs)),
        minClipMs: Math.round(Math.min(...clipMs)),
        maxClipMs: Math.round(Math.max(...clipMs)),
        clips: clipMs.length,
        pairMedian: Number(pairMedian.toFixed(6)),
        pairMin: Number(pairMin.toFixed(6)),
        benchMedian: got,
        threads: 1,
      };
      writeFileSync(path.join(repo, "scripts/voice-bench/.data/ecapa/ts-parity.json"), JSON.stringify(summary, null, 2));
      console.log(JSON.stringify(summary));
    },
    600_000,
  );
});
