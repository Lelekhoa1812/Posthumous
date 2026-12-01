import { execFileSync } from "node:child_process";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { DATA, HERE, SCHIRRA_URL, BORMAN_URL, SOURCE_START_SEC, clipRatio, cutWav, loadMonoWav, rmsDb, sliceSamples, writeWav } from "./lib";

interface Word {
  text: string;
  startMs: number;
  endMs: number;
  speaker: string;
}

interface Candidate {
  id: string;
  source: "borman" | "schirra";
  startMs: number;
  endMs: number;
  durationMs: number;
  text: string;
  rmsDb: number;
  clipRatio: number;
  speechRatio: number;
  maxGapMs: number;
  diarSpeaker: string;
  keywordHits: number;
  question: boolean;
  path16: string;
  path48?: string;
  cluster?: number;
}

interface Level {
  name: string;
  rms: number;
  clip: number;
  speech: number;
}

const LEVELS: Level[] = [
  { name: "strict", rms: -35, clip: 0.002, speech: 0.62 },
  { name: "mid", rms: -40, clip: 0.005, speech: 0.55 },
  { name: "loose", rms: -45, clip: 0.01, speech: 0.5 },
];

const KEYWORDS = ["apollo", "gemini", "moon", "nasa", "spacecraft", "orbit", "lovell", "anders", "lunar", "rocket", "houston", "colonel", "module", "mission", "earth"];

async function main(): Promise<void> {
  const bormanWav = loadMonoWav(path.join(DATA, "borman-16k.wav"));
  const schirraWav = loadMonoWav(path.join(DATA, "schirra-16k.wav"));
  const bormanWords = await readWords("borman");
  const schirraWords = await readWords("schirra");
  const bormanCands = await materialise("borman", bormanWords, bormanWav);
  const schirraCands = await materialise("schirra", schirraWords, schirraWav);
  const candPath = path.join(DATA, "candidates.json");
  await writeFile(candPath, JSON.stringify({ borman: bormanCands, schirra: schirraCands }));
  const py = path.join(HERE, ".venv/bin/python");
  execFileSync(py, [path.join(HERE, "speakers.py"), candPath], {
    stdio: "inherit",
    env: { ...process.env, HF_HOME: path.join(DATA, "hf"), HF_HUB_DISABLE_TELEMETRY: "1", TOKENIZERS_PARALLELISM: "false" },
  });
  const clustered = JSON.parse(await readFile(candPath, "utf8")) as { borman: Candidate[]; schirra: Candidate[] };
  const selection = choose(clustered.borman, clustered.schirra, bormanWav.durationMs);
  await cut48(selection);
  const dest = path.join(DATA, "selection.json");
  await writeFile(dest, JSON.stringify(selection, null, 2));
  const preview = path.join(DATA, "speaker-preview.json");
  await writeFile(preview, JSON.stringify(selection.preview, null, 2));
  process.stdout.write(
    `selection train=${selection.train.length} ${Math.round(sum(selection.train))}ms heldout=${selection.heldout.length} interviewer=${selection.interviewer.length} schirra=${selection.schirra.length} level=${selection.level}\n`,
  );
}

async function readWords(id: string): Promise<Word[]> {
  const body = JSON.parse(await readFile(path.join(DATA, "stt", `${id}-words.json`), "utf8")) as { words: Word[] };
  return body.words;
}

async function materialise(source: "borman" | "schirra", words: Word[], wav: ReturnType<typeof loadMonoWav>): Promise<Candidate[]> {
  const loose = LEVELS[2]!;
  const groups = utterances(words);
  const scored: Candidate[] = [];
  for (const group of groups) {
    const cand = scoreGroup(source, group, words, wav);
    if (!cand) continue;
    if (cand.rmsDb < loose.rms || cand.clipRatio > loose.clip || cand.speechRatio < loose.speech) continue;
    if (cand.durationMs < 3000 || cand.durationMs > 15000 || cand.maxGapMs > 500) continue;
    scored.push(cand);
  }
  const thinned = thin(scored, 320);
  const dir = path.join(DATA, "clips", "cand");
  await mkdir(dir, { recursive: true });
  for (let i = 0; i < thinned.length; i += 1) {
    const cand = thinned[i];
    if (!cand) continue;
    cand.id = `${source}-cand-${String(i + 1).padStart(4, "0")}`;
    cand.path16 = path.join(dir, `${cand.id}.wav`);
    await writeWav(cand.path16, sliceSamples(wav, cand.startMs, cand.endMs), wav.sampleRate);
  }
  process.stdout.write(`${source} candidates=${thinned.length} of ${scored.length}\n`);
  return thinned;
}

function thin(items: Candidate[], max: number): Candidate[] {
  if (items.length <= max) return items;
  const step = items.length / max;
  const kept: Candidate[] = [];
  for (let i = 0; i < max; i += 1) {
    const item = items[Math.min(items.length - 1, Math.floor(i * step))];
    if (item) kept.push(item);
  }
  return kept;
}

function scoreGroup(source: "borman" | "schirra", group: Word[], words: Word[], wav: ReturnType<typeof loadMonoWav>): Candidate | null {
  const startMs = group[0]?.startMs ?? 0;
  const endMs = group[group.length - 1]?.endMs ?? startMs;
  const speaker = group[0]?.speaker ?? "unknown";
  if (endMs - startMs < 3000 || endMs - startMs > 15000) return null;
  if (otherSpeaker(startMs, endMs, speaker, words)) return null;
  let maxGapMs = 0;
  let speech = 0;
  for (let i = 0; i < group.length; i += 1) {
    const w = group[i];
    if (!w) continue;
    speech += Math.max(0, w.endMs - w.startMs);
    const next = group[i + 1];
    if (next) maxGapMs = Math.max(maxGapMs, next.startMs - w.endMs);
  }
  const durationMs = endMs - startMs;
  const samples = sliceSamples(wav, startMs, endMs);
  const text = group.map((w) => w.text).join(" ").replace(/\s+/g, " ").trim();
  if (!text) return null;
  return {
    id: "",
    source,
    startMs,
    endMs,
    durationMs,
    text,
    rmsDb: round(rmsDb(samples)),
    clipRatio: round(clipRatio(samples)),
    speechRatio: round(Math.min(1, speech / durationMs)),
    maxGapMs,
    diarSpeaker: speaker,
    keywordHits: keywordHits(text),
    question: text.includes("?"),
    path16: "",
  };
}

function utterances(words: Word[]): Word[][] {
  const sorted = [...words].sort((a, b) => a.startMs - b.startMs);
  const groups: Word[][] = [];
  let cur: Word[] = [];
  for (const w of sorted) {
    const prev = cur[cur.length - 1];
    if (!prev || w.speaker !== prev.speaker || w.startMs - prev.endMs > 450) {
      if (cur.length) groups.push(cur);
      cur = [w];
    } else cur.push(w);
  }
  if (cur.length) groups.push(cur);
  return groups;
}

function otherSpeaker(startMs: number, endMs: number, speaker: string, words: Word[]): boolean {
  const a = startMs - 150;
  const b = endMs + 150;
  return words.some((w) => w.speaker !== speaker && w.endMs > a && w.startMs < b);
}

function keywordHits(text: string): number {
  const t = text.toLowerCase();
  return KEYWORDS.reduce((n, k) => n + (t.includes(k) ? 1 : 0), 0);
}

function choose(borman: Candidate[], schirra: Candidate[], durationMs: number) {
  const { trainEnd, holdStart } = windows(durationMs);
  let chosenLevel = LEVELS[2]!;
  let subject = 0;
  let interviewer = 1;
  let train: Candidate[] = [];
  let held: Candidate[] = [];
  let asker: Candidate[] = [];
  for (const level of LEVELS) {
    const pool = borman.filter((c) => pass(c, level));
    const stats = clusterStats(pool);
    if (stats.length < 2) continue;
    subject = pickSubject(stats);
    interviewer = pickInterviewer(stats, subject);
    const subjectClips = pool.filter((c) => c.cluster === subject);
    train = pickSpread(subjectClips.filter((c) => c.endMs <= trainEnd), null, 110_000, 3_000, 60_000, 150_000);
    held = pickSpread(subjectClips.filter((c) => c.startMs >= holdStart), 18, null, 2_000, null, null);
    asker = pickSpread(pool.filter((c) => c.cluster === interviewer), 10, null, 2_000, null, null);
    chosenLevel = level;
    if (sum(train) >= 60_000 && held.length >= 15 && asker.length >= 10) break;
  }
  const schirraLevel = LEVELS.find((level) => schirra.filter((c) => pass(c, level) && c.cluster === dominantCluster(schirra.filter((c) => pass(c, level)))).length >= 10) ?? LEVELS[2]!;
  const schirraPool = schirra.filter((c) => pass(c, schirraLevel));
  const schirraCluster = dominantCluster(schirraPool);
  const impostors = pickSpread(schirraPool.filter((c) => c.cluster === schirraCluster), 10, null, 2_000, null, null);
  assertGap(train, held);
  if (sum(train) < 60_000 || held.length < 15 || asker.length < 10 || impostors.length < 10) {
    throw new Error(`short selection trainMs=${Math.round(sum(train))} held=${held.length} interviewer=${asker.length} schirra=${impostors.length}`);
  }
  const preview = {
    bormanClusters: clusterStats(borman.filter((c) => pass(c, chosenLevel))).map((s) => ({ ...s, samples: samplesOf(borman, s.cluster) })),
    schirraClusters: clusterStats(schirraPool).map((s) => ({ ...s, samples: samplesOf(schirraPool, s.cluster) })),
    chosenSubject: subject,
    chosenInterviewer: interviewer,
    chosenSchirra: schirraCluster,
  };
  return {
    source: {
      borman: { url: BORMAN_URL, sourceStartSec: SOURCE_START_SEC.borman, extractDurationMs: Math.round(durationMs) },
      schirra: { url: SCHIRRA_URL, sourceStartSec: SOURCE_START_SEC.schirra },
    },
    windows: { trainEndMs: trainEnd, holdStartMs: holdStart, gapMs: holdStart - trainEnd },
    level: chosenLevel.name,
    schirraLevel: schirraLevel.name,
    subjectCluster: subject,
    interviewerCluster: interviewer,
    preview,
    train: stamp(train, "train"),
    heldout: stamp(held, "heldout"),
    interviewer: stamp(asker, "interviewer"),
    schirra: stamp(impostors, "schirra"),
  };
}

function windows(durationMs: number): { trainEnd: number; holdStart: number } {
  const holdStart = Math.min(14 * 60 * 1000, Math.max(durationMs * 0.55, durationMs - 8 * 60 * 1000));
  return { trainEnd: Math.max(0, holdStart - 120_000), holdStart };
}

function pass(c: Candidate, level: Level): boolean {
  return c.rmsDb >= level.rms && c.clipRatio <= level.clip && c.speechRatio >= level.speech && c.durationMs >= 3000 && c.durationMs <= 15000 && c.maxGapMs <= 500;
}

interface Stat {
  cluster: number;
  n: number;
  speechMs: number;
  keywordHits: number;
  questionRate: number;
}

function clusterStats(clips: Candidate[]): Stat[] {
  const map = new Map<number, Candidate[]>();
  for (const c of clips) {
    const id = c.cluster ?? -1;
    const list = map.get(id) ?? [];
    list.push(c);
    map.set(id, list);
  }
  return [...map.entries()].map(([cluster, list]) => ({
    cluster,
    n: list.length,
    speechMs: Math.round(sum(list)),
    keywordHits: list.reduce((n, c) => n + c.keywordHits, 0),
    questionRate: round(list.filter((c) => c.question).length / Math.max(1, list.length)),
  }));
}

function pickSubject(stats: Stat[]): number {
  const bySpeech = [...stats].sort((a, b) => b.speechMs - a.speechMs);
  const top = bySpeech[0];
  const byWords = [...stats].sort((a, b) => b.keywordHits - a.keywordHits);
  const wordy = byWords[0];
  if (!top || !wordy) return 0;
  if (wordy.cluster !== top.cluster && wordy.keywordHits > top.keywordHits + 2 && wordy.speechMs > top.speechMs * 0.45) return wordy.cluster;
  return top.cluster;
}

function pickInterviewer(stats: Stat[], subject: number): number {
  const rest = stats.filter((s) => s.cluster !== subject).sort((a, b) => b.questionRate - a.questionRate || b.speechMs - a.speechMs);
  return rest[0]?.cluster ?? -1;
}

function dominantCluster(clips: Candidate[]): number {
  const stats = clusterStats(clips).sort((a, b) => b.speechMs - a.speechMs);
  return stats[0]?.cluster ?? 0;
}

function samplesOf(clips: Candidate[], cluster: number): string[] {
  return clips
    .filter((c) => c.cluster === cluster)
    .slice(0, 6)
    .map((c) => c.text.slice(0, 160));
}

function pickSpread(items: Candidate[], wantN: number | null, targetMs: number | null, minGap: number, floorMs: number | null, capMs: number | null): Candidate[] {
  const sorted = [...items].sort((a, b) => a.startMs - b.startMs);
  if (!sorted.length) return [];
  const t0 = sorted[0]?.startMs ?? 0;
  const t1 = sorted[sorted.length - 1]?.endMs ?? t0 + 1;
  const buckets = [0, 1, 2].map((i) =>
    sorted.filter((c) => {
      const u = (c.startMs - t0) / Math.max(1, t1 - t0);
      return u >= i / 3 && (i === 2 || u < (i + 1) / 3);
    }),
  );
  const chosen: Candidate[] = [];
  const total = () => sum(chosen);
  let guard = 0;
  while (guard < 600) {
    guard += 1;
    if (wantN !== null && chosen.length >= wantN) break;
    if (targetMs !== null && total() >= targetMs) break;
    let added = false;
    for (const bucket of buckets) {
      const next = bucket.find((c) => !chosen.includes(c) && apart(c, chosen, minGap));
      if (!next) continue;
      if (capMs !== null && floorMs !== null && total() >= floorMs && total() + next.durationMs > capMs) continue;
      chosen.push(next);
      added = true;
      if (wantN !== null && chosen.length >= wantN) break;
      if (targetMs !== null && total() >= targetMs) break;
    }
    if (!added) break;
  }
  return chosen.sort((a, b) => a.startMs - b.startMs);
}

function apart(c: Candidate, chosen: Candidate[], minGap: number): boolean {
  return chosen.every((k) => c.endMs + minGap <= k.startMs || k.endMs + minGap <= c.startMs);
}

function assertGap(train: Candidate[], held: Candidate[]): void {
  for (const h of held) {
    for (const t of train) {
      const sep = Math.max(h.startMs - t.endMs, t.startMs - h.endMs);
      if (sep < 120_000) throw new Error(`held-out ${h.id} is only ${Math.round(sep)} ms from train ${t.id}`);
    }
  }
}

function stamp(clips: Candidate[], set: string): Candidate[] {
  return clips.map((c, i) => ({ ...c, id: `${set}-${String(i + 1).padStart(2, "0")}` }));
}

async function cut48(selection: { train: Candidate[]; heldout: Candidate[]; interviewer: Candidate[]; schirra: Candidate[] }): Promise<void> {
  const masters = {
    borman: path.join(DATA, "borman-48k.wav"),
    schirra: path.join(DATA, "schirra-48k.wav"),
  };
  const sets = [selection.train, selection.heldout, selection.interviewer, selection.schirra];
  for (const set of sets) {
    for (const clip of set) {
      const dir = path.join(DATA, "clips", clip.id.split("-")[0] ?? "set");
      await mkdir(dir, { recursive: true });
      const wav16 = path.join(dir, `${clip.id}.wav`);
      const wav48 = path.join(dir, `${clip.id}-48k.wav`);
      await writeWav(wav16, loadMonoWav(clip.path16).samples, 16000);
      cutWav(masters[clip.source], wav48, clip.startMs, clip.endMs);
      clip.path16 = wav16;
      clip.path48 = wav48;
    }
  }
}

function sum(clips: { durationMs: number }[]): number {
  return clips.reduce((s, c) => s + c.durationMs, 0);
}

function round(n: number): number {
  return Math.round(n * 1000) / 1000;
}

main().catch((e: unknown) => {
  process.stderr.write(`select failed ${e instanceof Error ? e.message : "error"}\n`);
  process.exit(1);
});
