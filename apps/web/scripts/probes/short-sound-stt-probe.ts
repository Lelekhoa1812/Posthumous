/**
 * One live speech-to-text call on a short sound (C-G7). Owner approved one paid probe on 2026-12-07.
 *
 * The clip is a real 0.4 to 0.5 s voiced run from the AMI headset reference window (local, git-ignored), chosen from the
 * Silero reference so it is speech, not silence. It goes through the production transcriber (createTranscriber, the
 * ElevenLabs Scribe batch path, with the same language and WAV input as use-hands-free.ts transcribeShortSound). The
 * probe makes exactly one call: no retry, and the transcript text is not written anywhere.
 *
 * Writes docs/quality/probes/short-sound-stt-probe.json (derived numbers only).
 *
 *   pnpm exec tsx scripts/probes/short-sound-stt-probe.ts
 */
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { MemoryKeyStateStore, createTranscriber } from "../../../../packages/voice/src/index";
import { readPcm16Wav, writePcm16Wav } from "./wav-io";

const WEB_ROOT = resolve(import.meta.dirname, "..", "..");
const REPO = resolve(WEB_ROOT, "..", "..");
const PARITY = join(REPO, "scripts", "voice-bench", ".data", "echo", "parity");
const SILERO_REF = join(REPO, "docs", "quality", "probes", "silero-browser-parity.json");
const OUT_JSON = join(REPO, "docs", "quality", "probes", "short-sound-stt-probe.json");
const SR = 16_000;
const FRAME = 512;
const PAD_FRAMES = 2;

/** Reads KEY=VALUE lines from the repo .env without printing any value. */
function loadEnv(path: string): Record<string, string> {
  const out: Record<string, string> = {};
  for (const raw of readFileSync(path, "utf8").split("\n")) {
    const line = raw.trim();
    if (!line || line.startsWith("#")) continue;
    const eq = line.indexOf("=");
    if (eq < 0) continue;
    const key = line.slice(0, eq).trim();
    let value = line.slice(eq + 1).trim();
    if ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'"))) value = value.slice(1, -1);
    out[key] = value;
  }
  return out;
}

/**
 * Finds the start of the first voiced run of at least 12 frames (384 ms) in the reference probabilities. The probe clip
 * is the first 14 frames (448 ms) of that run, so the clip is speech of the length of a short sound in the room.
 */
function firstSpeechStart(probs: number[]): number | null {
  let start = -1;
  for (let f = 0; f <= probs.length; f++) {
    const voiced = f < probs.length && probs[f]! > 0.5;
    if (voiced && start < 0) start = f;
    if (!voiced && start >= 0) {
      if (f - start >= 12) return start;
      start = -1;
    }
  }
  return null;
}

const CLIP_FRAMES = 14;

async function main() {
  const envPath = join(REPO, ".env");
  if (!existsSync(envPath)) throw new Error("no .env at the repo root");
  const env = loadEnv(envPath);
  if (!Object.keys(env).some((k) => k.startsWith("ELEVENLABS_API_KEY"))) throw new Error("no ElevenLabs key in .env");

  const reference = JSON.parse(readFileSync(SILERO_REF, "utf8")) as { probabilities: number[] };
  const speechStart = firstSpeechStart(reference.probabilities);
  if (speechStart === null) throw new Error("no voiced run of 12 frames or more in the reference window");
  const from = Math.max(0, speechStart - PAD_FRAMES);
  const to = Math.min(reference.probabilities.length, speechStart + CLIP_FRAMES + PAD_FRAMES);
  const pcm = readPcm16Wav(join(PARITY, "silero.wav"));
  const clip = pcm.slice(from * FRAME, to * FRAME);
  const clipPath = join(PARITY, "short-sound.wav");
  writePcm16Wav(clipPath, clip);
  const bytes = new Uint8Array(readFileSync(clipPath));
  const durationMs = Math.round((clip.length / SR) * 1000);

  const transcriber = createTranscriber({
    env,
    state: new MemoryKeyStateStore(),
    usage: { record: async () => undefined },
  });
  const started = Date.now();
  let ok = false;
  let words = 0;
  let code: string | null = null;
  try {
    const result = await transcriber.transcribe(
      { bytes, mime: "audio/wav", filename: "short-sound.wav", durationMs },
      { language: "en" },
    );
    ok = true;
    words = result.text.trim() ? result.text.trim().split(/\s+/).length : 0;
  } catch (err) {
    code = err instanceof Error && "code" in err ? String((err as { code: unknown }).code) : "error";
  }
  const latencyMs = Date.now() - started;

  const out = {
    date: "2026-12-07",
    provider: "ElevenLabs Scribe (batch), via createTranscriber stt_batch, language en",
    clip: `AMI ES2002a.Headset-0 reference window, voiced run of ${to - from} frames (${durationMs} ms incl. padding)`,
    callsIntended: 1,
    ok,
    errorCode: code,
    latencyMs,
    wordCount: words,
    nonEmpty: words > 0,
  };
  writeFileSync(OUT_JSON, JSON.stringify(out, null, 2) + "\n");
  console.log(JSON.stringify(out, null, 2));
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : String(err));
  process.exit(1);
});
