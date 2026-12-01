import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { createTranscriber, encodeWav, VoiceError } from "@posthumous/voice";
import { DATA, loadDotEnv, loadMonoWav, sleep, sliceSamples, voiceDeps, voiceFailure, withVoiceRetry } from "./lib";

interface CachedWord {
  text: string;
  startMs: number;
  endMs: number;
  speaker: string;
}

interface CacheFile {
  startMs: number;
  endMs: number;
  words: CachedWord[];
}

const CHUNK_MS = 36_000;
const OVERLAP_MS = 2_000;

async function main(): Promise<void> {
  const id = process.argv[2];
  const wavPath = process.argv[3];
  if (!id || !wavPath || !/^[a-z0-9-]+$/.test(id)) {
    process.stderr.write("usage: transcribe.ts <id> <wav16>\n");
    process.exit(2);
  }
  loadDotEnv();
  const wav = loadMonoWav(wavPath);
  const durationMs = wav.durationMs;
  const outDir = path.join(DATA, "stt", id);
  await mkdir(outDir, { recursive: true });
  const stt = createTranscriber(voiceDeps());
  const ranges = planRanges(durationMs);
  process.stdout.write(`transcribe ${id} chunks=${ranges.length} durationMs=${Math.round(durationMs)}\n`);
  for (let i = 0; i < ranges.length; i += 1) {
    const range = ranges[i];
    if (!range) continue;
    const cache = path.join(outDir, `${String(i).padStart(3, "0")}-${range.startMs}-${range.endMs}.json`);
    try {
      await readFile(cache, "utf8");
      process.stdout.write(`chunk ${i + 1}/${ranges.length} cached\n`);
      continue;
    } catch {
      // not cached yet
    }
    const words = await transcribeRange(stt, wav, range.startMs, range.endMs, cache);
    process.stdout.write(`chunk ${i + 1}/${ranges.length} words=${words.length}\n`);
  }
  const words = await loadAll(outDir);
  const stitched = stitch(words);
  const dest = path.join(DATA, "stt", `${id}-words.json`);
  await writeFile(dest, JSON.stringify({ id, durationMs, words: stitched }, null, 2));
  process.stdout.write(`wrote ${stitched.length} words\n`);
}

function planRanges(durationMs: number): { startMs: number; endMs: number }[] {
  const out: { startMs: number; endMs: number }[] = [];
  let start = 0;
  while (start < durationMs - 500) {
    const end = Math.min(durationMs, start + CHUNK_MS);
    out.push({ startMs: start, endMs: end });
    if (end >= durationMs) break;
    start = end - OVERLAP_MS;
  }
  return out;
}

async function transcribeRange(
  stt: ReturnType<typeof createTranscriber>,
  wav: ReturnType<typeof loadMonoWav>,
  startMs: number,
  endMs: number,
  cache: string,
): Promise<CachedWord[]> {
  try {
    const cached = JSON.parse(await readFile(cache, "utf8")) as CacheFile & { skip?: boolean };
    if (!cached.skip && cached.words) return cached.words;
  } catch {
    // cache miss
  }
  try {
    const samples = sliceSamples(wav, startMs, endMs);
    const bytes = encodeWav(samples, wav.sampleRate);
    const heard = await withVoiceRetry(() =>
      stt.transcribe(
        { bytes, mime: "audio/wav", filename: "chunk.wav", durationMs: Math.max(100, endMs - startMs) },
        { language: "en", diarize: true },
      ),
    );
    const words: CachedWord[] = heard.words
      .filter((w) => w.endMs > w.startMs && w.text.trim())
      .map((w) => ({
        text: w.text.trim(),
        startMs: startMs + w.startMs,
        endMs: startMs + w.endMs,
        speaker: w.speaker ?? "unknown",
      }));
    const body: CacheFile = { startMs, endMs, words };
    await writeFile(cache, JSON.stringify(body));
    return words;
  } catch (e) {
    const fail = voiceFailure(e);
    const dur = endMs - startMs;
    if ((fail.code === "timeout" || fail.code === "provider_error") && dur > 16_000) {
      const mid = startMs + Math.floor(dur / 2);
      process.stdout.write(`split ${Math.round(dur)} ms after ${fail.code}\n`);
      const leftCache = cache.replace(/\.json$/, "-a.json");
      const rightCache = cache.replace(/\.json$/, "-b.json");
      await transcribeRange(stt, wav, startMs, mid + 500, leftCache);
      await transcribeRange(stt, wav, mid, endMs, rightCache);
      await writeFile(cache, JSON.stringify({ startMs, endMs, skip: true, words: [] } satisfies CacheFile & { skip: boolean }));
      return [];
    }
    if (e instanceof VoiceError && fail.code === "rate_limited") {
      await sleep((e.retryAfterS ?? 10) * 1000);
    }
    throw e;
  }
}

async function loadAll(dir: string): Promise<(CachedWord & { chunk: string })[]> {
  const { readdir } = await import("node:fs/promises");
  const names = (await readdir(dir)).filter((n) => n.endsWith(".json")).sort();
  const bodies: { name: string; body: CacheFile }[] = [];
  for (const name of names) {
    const body = JSON.parse(await readFile(path.join(dir, name), "utf8")) as CacheFile & { skip?: boolean };
    if (body.skip || !body.words) continue;
    bodies.push({ name, body });
  }
  const leaves = bodies.filter(({ body }) => {
    const span = body.endMs - body.startMs;
    return !bodies.some(({ body: other }) => {
      const wider = other.endMs - other.startMs;
      return wider > span + 50 && other.startMs <= body.startMs + 20 && other.endMs >= body.endMs - 20;
    });
  });
  const out: (CachedWord & { chunk: string })[] = [];
  for (const { name, body } of leaves) {
    for (const w of body.words) out.push({ ...w, chunk: name });
  }
  return out;
}

function stitch(words: (CachedWord & { chunk: string })[]): CachedWord[] {
  const union = new UnionFind();
  const byChunk = new Map<string, (CachedWord & { chunk: string })[]>();
  for (const w of words) {
    const id = `${w.chunk}:${w.speaker}`;
    union.add(id);
    const list = byChunk.get(w.chunk) ?? [];
    list.push(w);
    byChunk.set(w.chunk, list);
  }
  const chunks = [...byChunk.keys()].sort((a, b) => {
    const aStart = Math.min(...(byChunk.get(a) ?? []).map((w) => w.startMs));
    const bStart = Math.min(...(byChunk.get(b) ?? []).map((w) => w.startMs));
    return aStart - bStart;
  });
  for (let i = 0; i < chunks.length - 1; i += 1) {
    const aName = chunks[i];
    const bName = chunks[i + 1];
    if (!aName || !bName) continue;
    const a = byChunk.get(aName) ?? [];
    const b = byChunk.get(bName) ?? [];
    linkOverlap(union, a, b);
  }
  const sorted = [...words].sort((a, b) => a.startMs - b.startMs || a.chunk.localeCompare(b.chunk));
  const kept: (CachedWord & { chunk: string })[] = [];
  for (const w of sorted) {
    if (overlapsOtherChunk(w, kept)) continue;
    kept.push({
      text: w.text,
      startMs: w.startMs,
      endMs: w.endMs,
      speaker: union.find(`${w.chunk}:${w.speaker}`),
      chunk: w.chunk,
    });
  }
  return kept.map(({ chunk: _chunk, ...w }) => w);
}

function linkOverlap(union: UnionFind, a: (CachedWord & { chunk: string })[], b: (CachedWord & { chunk: string })[]): void {
  const scores = new Map<string, number>();
  for (const wa of a) {
    for (const wb of b) {
      const ov = Math.min(wa.endMs, wb.endMs) - Math.max(wa.startMs, wb.startMs);
      if (ov < 40) continue;
      const key = `${wa.chunk}:${wa.speaker}\t${wb.chunk}:${wb.speaker}`;
      scores.set(key, (scores.get(key) ?? 0) + ov);
    }
  }
  const pairs = [...scores.entries()].sort((x, y) => y[1] - x[1]);
  const usedA = new Set<string>();
  const usedB = new Set<string>();
  for (const [key, score] of pairs) {
    if (score < 400) break;
    const [left, right] = key.split("\t");
    if (!left || !right || usedA.has(left) || usedB.has(right)) continue;
    union.union(left, right);
    usedA.add(left);
    usedB.add(right);
  }
}

function overlapsOtherChunk(w: CachedWord & { chunk: string }, kept: (CachedWord & { chunk: string })[]): boolean {
  for (let i = kept.length - 1; i >= 0; i -= 1) {
    const prev = kept[i];
    if (!prev) continue;
    if (prev.endMs < w.startMs - 30) break;
    if (prev.chunk === w.chunk) continue;
    const ov = Math.min(prev.endMs, w.endMs) - Math.max(prev.startMs, w.startMs);
    if (ov > 0) return true;
  }
  return false;
}

class UnionFind {
  private parent = new Map<string, string>();
  add(id: string): void {
    if (!this.parent.has(id)) this.parent.set(id, id);
  }
  find(id: string): string {
    this.add(id);
    const p = this.parent.get(id);
    if (!p || p === id) return id;
    const root = this.find(p);
    this.parent.set(id, root);
    return root;
  }
  union(a: string, b: string): void {
    const pa = this.find(a);
    const pb = this.find(b);
    if (pa !== pb) this.parent.set(pb, pa);
  }
}

main().catch((e: unknown) => {
  const fail = voiceFailure(e);
  process.stderr.write(`transcribe failed ${fail.code} ${fail.message}\n`);
  process.exit(1);
});
