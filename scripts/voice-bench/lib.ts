import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { encodeWav, parseWav, type WavInfo } from "@posthumous/voice";
import { MemoryKeyStateStore, type VoiceDeps } from "@posthumous/voice";
import { VoiceError } from "@posthumous/voice";

export const HERE = path.dirname(fileURLToPath(import.meta.url));
export const REPO = path.resolve(HERE, "../..");
export const DATA = path.join(HERE, ".data");

export const BORMAN_URL = "https://archive.org/download/Oral-History_Borman_04-13-99/BormanFF_4-13-99.mp4";
export const SCHIRRA_URL = "https://archive.org/download/Oral-History_Schirra_12-0198/SchirraWM_12-1-98_Part-2.mp4";
/** Seconds skipped at the start of each source file. Both WAV copies use this same trim. */
export const SOURCE_START_SEC = { borman: 300, schirra: 60 } as const;

export function loadDotEnv(file = path.join(REPO, ".env")): void {
  const text = readFileSync(file, "utf8");
  for (const raw of text.split("\n")) {
    let line = raw.trim();
    if (!line || line.startsWith("#")) continue;
    if (line.startsWith("export ")) line = line.slice(7).trim();
    const eq = line.indexOf("=");
    if (eq <= 0) continue;
    const key = line.slice(0, eq).trim();
    let val = line.slice(eq + 1).trim();
    if ((val.startsWith('"') && val.endsWith('"')) || (val.startsWith("'") && val.endsWith("'"))) val = val.slice(1, -1);
    if (process.env[key] === undefined) process.env[key] = val;
  }
}

export function voiceDeps(): VoiceDeps {
  return {
    state: new MemoryKeyStateStore(),
    usage: { async record() {} },
    env: process.env,
  };
}

export function loadMonoWav(file: string): WavInfo {
  const bytes = new Uint8Array(readFileSync(file));
  const parsed = parseWav(bytes, { minMs: 500, maxMs: 60 * 60 * 1000, minRate: 8000, maxRate: 96000, maxChannels: 1 });
  if (!parsed.ok) throw new Error(`wav rejected (${parsed.reason}): ${path.basename(file)}`);
  return parsed.wav;
}

export function sliceSamples(wav: WavInfo, startMs: number, endMs: number): Float32Array {
  const a = Math.max(0, Math.min(wav.samples.length, Math.round((startMs / 1000) * wav.sampleRate)));
  const b = Math.max(a, Math.min(wav.samples.length, Math.round((endMs / 1000) * wav.sampleRate)));
  return wav.samples.subarray(a, b);
}

export function rmsDb(samples: Float32Array): number {
  if (samples.length === 0) return -120;
  let sum = 0;
  for (let i = 0; i < samples.length; i += 1) {
    const x = samples[i] ?? 0;
    sum += x * x;
  }
  const rms = Math.sqrt(sum / samples.length);
  if (rms <= 1e-9) return -120;
  return 20 * Math.log10(rms);
}

export function clipRatio(samples: Float32Array): number {
  if (samples.length === 0) return 1;
  let n = 0;
  for (let i = 0; i < samples.length; i += 1) {
    if (Math.abs(samples[i] ?? 0) >= 0.999) n += 1;
  }
  return n / samples.length;
}

export async function writeWav(file: string, samples: Float32Array, sampleRate: number): Promise<void> {
  await mkdir(path.dirname(file), { recursive: true });
  await writeFile(file, encodeWav(samples, sampleRate));
}

export function cutWav(src: string, dest: string, startMs: number, endMs: number): void {
  const start = (startMs / 1000).toFixed(3);
  const dur = Math.max(0.05, (endMs - startMs) / 1000).toFixed(3);
  execFileSync("ffmpeg", ["-y", "-hide_banner", "-loglevel", "error", "-i", src, "-ss", start, "-t", dur, "-ac", "1", "-c:a", "pcm_s16le", dest], {
    stdio: "ignore",
  });
}

export function transcode(src: string, dest: string, sampleRate: number): void {
  execFileSync(
    "ffmpeg",
    ["-y", "-hide_banner", "-loglevel", "error", "-i", src, "-ac", "1", "-ar", String(sampleRate), "-c:a", "pcm_s16le", dest],
    { stdio: "ignore" },
  );
}

/** Decode to mono PCM at the file's own sample rate. */
export function decodeWav(src: string, dest: string): void {
  execFileSync("ffmpeg", ["-y", "-hide_banner", "-loglevel", "error", "-i", src, "-ac", "1", "-c:a", "pcm_s16le", dest], { stdio: "ignore" });
}

export function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export function voiceFailure(e: unknown): { code: string; status: number | null; vendorCode: string | null; message: string } {
  if (e instanceof VoiceError) {
    return { code: e.code, status: e.status, vendorCode: e.vendorCode, message: e.message };
  }
  return { code: "error", status: null, vendorCode: null, message: e instanceof Error ? e.name : "error" };
}

export async function withVoiceRetry<T>(fn: () => Promise<T>, attempts = 4): Promise<T> {
  let last: unknown;
  for (let i = 0; i < attempts; i += 1) {
    try {
      return await fn();
    } catch (e) {
      last = e;
      if (e instanceof VoiceError && (e.code === "rate_limited" || e.code === "timeout" || e.code === "provider_error" || e.code === "exhausted")) {
        await sleep(((e.retryAfterS ?? 4) + i) * 1000);
        continue;
      }
      throw e;
    }
  }
  throw last;
}
