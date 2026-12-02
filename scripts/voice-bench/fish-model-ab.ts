/**
 * Paid A/B of Fish TTS models on the existing Borman bench clone (user approval 2026-12-02: under 3,000 characters).
 *
 * For each model: four English probe lines and three Vietnamese probe lines, plus two latency repeats of one line.
 * Records time to first byte, total time, and the Scribe round trip (token, character and tone error). Speaker
 * similarity is measured afterwards by fish-model-ab.py on the saved WAVs.
 *
 * Prints model names, counts and numbers only: never a key, a response body or a transcript.
 * Audio stays in scripts/voice-bench/.data (gitignored). Numbers go to research_notes/voice-bench/fish-model-ab.json.
 *
 * Run: FISH_AB=1 pnpm exec tsx scripts/voice-bench/fish-model-ab.ts
 */
import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { createTranscriber, loadSpeechKeys, parseWav, ROUND_TRIP_PROBES, scoreRoundTrip } from "@posthumous/voice";
import { fishTts } from "../../packages/voice/src/providers/fish.ts";
import { DATA, REPO, loadDotEnv, voiceDeps } from "./lib";

const MODELS = ["s2.1-pro", "s3-pro"] as const;
const CHAR_BUDGET = 3_000;
const EN = ROUND_TRIP_PROBES.en.slice(0, 4);
const VI = ROUND_TRIP_PROBES.vi.slice(0, 3);
const LATENCY_REPEATS = 2;

type Row = {
  model: string;
  lang: "en" | "vi";
  probe: number;
  chars: number;
  ttfbMs: number | null;
  totalMs: number;
  durationMs: number;
  tokenErrorRate: number | null;
  charErrorRate: number | null;
  toneErrorRate: number | null;
  pass: boolean | null;
  file: string;
};

function planned(): number {
  const perModel = [...EN, ...VI].reduce((sum, line) => sum + line.length, 0) + (EN[0]?.length ?? 0) * LATENCY_REPEATS;
  return perModel * MODELS.length;
}

async function main(): Promise<void> {
  if (process.env.FISH_AB !== "1") throw new Error("set FISH_AB=1 to run paid calls");
  const total = planned();
  if (total > CHAR_BUDGET) throw new Error(`planned ${total} characters is over the ${CHAR_BUDGET} budget`);
  process.stdout.write(`planned characters: ${total}\n`);
  loadDotEnv();
  const refs = JSON.parse(await readFile(path.join(DATA, "refs.json"), "utf8")) as { label: string; provider: string; voiceId: string; keyFp: string }[];
  const ref = refs.find((item) => item.label === "bench-borman-fish");
  if (!ref) throw new Error("no bench-borman-fish clone in refs.json");
  const key = loadSpeechKeys("fish_audio").find((item) => item.fp === ref.keyFp);
  if (!key) throw new Error("the key that owns the bench clone is not in .env");
  const stt = createTranscriber(voiceDeps());
  const outDir = path.join(DATA, "synth", "ab");
  await mkdir(outDir, { recursive: true });
  const rows: Row[] = [];
  let spent = 0;

  for (const model of MODELS) {
    const lines: { lang: "en" | "vi"; probe: number; text: string; repeat: boolean }[] = [
      ...EN.map((text, probe) => ({ lang: "en" as const, probe, text, repeat: false })),
      ...VI.map((text, probe) => ({ lang: "vi" as const, probe, text, repeat: false })),
      ...Array.from({ length: LATENCY_REPEATS }, () => ({ lang: "en" as const, probe: 0, text: EN[0]!, repeat: true })),
    ];
    for (const [index, line] of lines.entries()) {
      if (spent + line.text.length > CHAR_BUDGET) throw new Error("character budget reached");
      const started = Date.now();
      let out: Awaited<ReturnType<typeof fishTts>>;
      try {
        out = await fishTts(key, ref.voiceId, line.text, { model, format: "wav", latency: "low", normalize: false });
      } catch (error) {
        const code = error instanceof Error && "code" in error ? String((error as { code: unknown }).code) : "error";
        process.stdout.write(`${model} line ${index}: failed ${code}\n`);
        spent += line.text.length;
        continue;
      }
      spent += line.text.length;
      const totalMs = Date.now() - started;
      const parsed = parseWav(out.value.bytes);
      const durationMs = parsed.ok ? parsed.wav.durationMs : 0;
      const file = path.join(outDir, `${model}-${line.lang}-${line.probe}${line.repeat ? `-r${index}` : ""}.wav`);
      await writeFile(file, out.value.bytes);
      let score: ReturnType<typeof scoreRoundTrip> | null = null;
      if (!line.repeat && durationMs > 0) {
        const heard = await stt.transcribe({ bytes: out.value.bytes, mime: "audio/wav", filename: path.basename(file), durationMs }, { language: line.lang });
        score = scoreRoundTrip(line.text, heard.text, line.lang);
      }
      rows.push({
        model,
        lang: line.lang,
        probe: line.probe,
        chars: line.text.length,
        ttfbMs: out.value.ttfbMs ?? null,
        totalMs,
        durationMs,
        tokenErrorRate: score ? score.tokenErrorRate : null,
        charErrorRate: score ? score.charErrorRate : null,
        toneErrorRate: score ? score.toneErrorRate : null,
        pass: score ? score.pass : null,
        file: path.relative(REPO, file),
      });
      process.stdout.write(`${model} ${line.lang}#${line.probe}${line.repeat ? " repeat" : ""}: ttfb ${out.value.ttfbMs ?? "?"} ms, total ${totalMs} ms\n`);
    }
  }
  const summary = MODELS.map((model) => {
    const mine = rows.filter((row) => row.model === model);
    const median = (values: number[]) => {
      const sorted = [...values].sort((a, b) => a - b);
      return sorted.length ? sorted[Math.floor((sorted.length - 1) / 2)]! : null;
    };
    const scored = mine.filter((row) => row.pass !== null);
    return {
      model,
      lines: mine.length,
      ttfbMsMedian: median(mine.flatMap((row) => (row.ttfbMs === null ? [] : [row.ttfbMs]))),
      totalMsMedian: median(mine.map((row) => row.totalMs)),
      roundTripPass: `${scored.filter((row) => row.pass).length}/${scored.length}`,
      tokenErrorMedian: median(scored.flatMap((row) => (row.tokenErrorRate === null ? [] : [row.tokenErrorRate]))),
      toneErrorMedianVi: median(scored.filter((row) => row.lang === "vi").flatMap((row) => (row.toneErrorRate === null ? [] : [row.toneErrorRate]))),
    };
  });
  const out = { generatedAt: new Date().toISOString(), voice: "bench-borman-fish", charactersSpent: spent, latency: "low", summary, rows };
  await mkdir(path.join(REPO, "research_notes/voice-bench"), { recursive: true });
  await writeFile(path.join(REPO, "research_notes/voice-bench/fish-model-ab.json"), `${JSON.stringify(out, null, 2)}\n`);
  process.stdout.write(`characters spent: ${spent}\n${JSON.stringify(summary, null, 2)}\n`);
}

main().catch((error) => {
  process.stdout.write(`stopped: ${error instanceof Error ? error.message : "error"}\n`);
  process.exit(1);
});
