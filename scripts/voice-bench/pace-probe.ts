/**
 * Listener speaking-pace probe (free Fish model, user approval 2026-12-10: a short audible run).
 *
 * One English and one Vietnamese probe line, each at slow (0.85), normal (1.0) and fast (1.15), on the existing bench
 * clone (never a memorial voice). Records the duration at each pace against normal and the speech-to-text round trip
 * (token and character error) so a pace that garbles words is caught. About 400 characters in all.
 * Prints numbers only: never a key, a response body or a transcript. Audio stays in scripts/voice-bench/.data.
 *
 * Run: PACE_PROBE=1 pnpm exec tsx scripts/voice-bench/pace-probe.ts
 */
import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { createTranscriber, FISH_FREE_MEMORIAL_MODEL, loadSpeechKeys, parseWav, ROUND_TRIP_PROBES, scoreRoundTrip } from "@posthumous/voice";
import { fishTts } from "../../packages/voice/src/providers/fish.ts";
import { DATA, loadDotEnv, voiceDeps } from "./lib";

const PACES = [
  ["slow", 0.85],
  ["normal", 1],
  ["fast", 1.15],
] as const;
const LINES = [
  { lang: "en" as const, text: ROUND_TRIP_PROBES.en[4]! },
  { lang: "vi" as const, text: ROUND_TRIP_PROBES.vi[0]! },
];

async function main(): Promise<void> {
  if (process.env.PACE_PROBE !== "1") throw new Error("set PACE_PROBE=1 to run live calls");
  loadDotEnv();
  const refs = JSON.parse(await readFile(path.join(DATA, "refs.json"), "utf8")) as { label: string; voiceId: string; keyFp: string }[];
  const ref = refs.find((item) => item.label === "bench-borman-fish");
  if (!ref) throw new Error("no bench-borman-fish clone in refs.json");
  const key = loadSpeechKeys("fish_audio").find((item) => item.fp === ref.keyFp);
  if (!key) throw new Error("the key that owns the bench clone is not in .env");
  const stt = createTranscriber(voiceDeps());
  const outDir = path.join(DATA, "synth", "pace");
  await mkdir(outDir, { recursive: true });
  const durations: Record<string, Record<string, number>> = {};
  let chars = 0;
  for (const line of LINES) {
    for (const [name, speed] of PACES) {
      chars += line.text.length;
      const out = await fishTts(key, ref.voiceId, line.text, { model: FISH_FREE_MEMORIAL_MODEL, format: "wav", latency: "low", normalize: false, speed });
      const parsed = parseWav(out.value.bytes);
      const durationMs = parsed.ok ? Math.round(parsed.wav.durationMs) : 0;
      const file = path.join(outDir, `${line.lang}-${name}.wav`);
      await writeFile(file, out.value.bytes);
      const heard = await stt.transcribe({ bytes: out.value.bytes, mime: "audio/wav", filename: path.basename(file), durationMs }, { language: line.lang });
      const score = scoreRoundTrip(line.text, heard.text, line.lang);
      (durations[line.lang] ??= {})[name] = durationMs;
      process.stdout.write(`${line.lang} ${name} speed=${speed} durationMs=${durationMs} tokenErr=${score.tokenErrorRate.toFixed(3)} charErr=${score.charErrorRate.toFixed(3)} pass=${score.pass}\n`);
    }
  }
  for (const [lang, d] of Object.entries(durations)) {
    process.stdout.write(`${lang} slow/normal=${(d.slow! / d.normal!).toFixed(2)} fast/normal=${(d.fast! / d.normal!).toFixed(2)} (expected about 1.18 and 0.87)\n`);
  }
  process.stdout.write(`characters sent: ${chars}\n`);
}

void main();
