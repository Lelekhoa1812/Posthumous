import { spawnSync } from "node:child_process";
import { VoiceError } from "../errors";

function isWav(bytes: Uint8Array): boolean {
  return (
    bytes.length > 12 &&
    bytes[0] === 0x52 &&
    bytes[1] === 0x49 &&
    bytes[2] === 0x46 &&
    bytes[3] === 0x46 &&
    bytes[8] === 0x57 &&
    bytes[9] === 0x41 &&
    bytes[10] === 0x56 &&
    bytes[11] === 0x45
  );
}

/** Fish MP3 starts with a frame sync or an ID3 tag. A text test double does not. */
function isMp3(bytes: Uint8Array): boolean {
  if (bytes.length < 4) return false;
  if (bytes[0] === 0x49 && bytes[1] === 0x44 && bytes[2] === 0x33) return true;
  return bytes[0] === 0xff && ((bytes[1] ?? 0) & 0xe0) === 0xe0;
}

/**
 * Non-content reason codes for a probe that could not be decoded for the speaker check.
 * They never carry audio bytes, stderr text or transcripts.
 */
export type ProbeDecodeReason = "ffmpeg_failed" | "ffmpeg_timeout" | "output_not_wav";

/** Set by tests or an operator to see decode reasons. Receives the reason code and the byte length only. */
export type ProbeDecodeLogger = (reason: ProbeDecodeReason, byteLength: number, status: number | null) => void;

let logger: ProbeDecodeLogger = (reason, byteLength, status) => {
  console.warn(`speaker probe decode failed: reason=${reason} bytes=${byteLength} status=${status ?? "none"}`);
};

export function setProbeDecodeLogger(next: ProbeDecodeLogger | null): void {
  logger = next ?? (() => undefined);
}

/**
 * Decodes an MP3 probe to 16-bit mono WAV with ffmpeg.
 * A missing ffmpeg binary throws `VoiceError("not_configured")`: the speaker check cannot run, and the build must say so.
 * Any other failure returns null and logs a reason code.
 */
function decodeMp3(bytes: Uint8Array): Uint8Array | null {
  const result = spawnSync(
    "ffmpeg",
    ["-hide_banner", "-loglevel", "error", "-f", "mp3", "-i", "pipe:0", "-ac", "1", "-c:a", "pcm_s16le", "-f", "wav", "pipe:1"],
    { input: Buffer.from(bytes), maxBuffer: 32 * 1024 * 1024, timeout: 20_000 },
  );
  if (result.error) {
    const code = (result.error as NodeJS.ErrnoException).code;
    if (code === "ENOENT") {
      throw new VoiceError("not_configured", "ffmpeg is not installed, so MP3 probes cannot be decoded for the speaker check");
    }
    logger(code === "ETIMEDOUT" ? "ffmpeg_timeout" : "ffmpeg_failed", bytes.byteLength, null);
    return null;
  }
  if (result.status !== 0) {
    logger("ffmpeg_failed", bytes.byteLength, result.status);
    return null;
  }
  if (!result.stdout || result.stdout.length < 44) {
    logger("output_not_wav", bytes.byteLength, result.status);
    return null;
  }
  const wav = new Uint8Array(result.stdout);
  if (!isWav(wav)) {
    logger("output_not_wav", bytes.byteLength, result.status);
    return null;
  }
  return wav;
}

/**
 * Bytes for the speaker check.
 * A WAV passes through. An MP3 is decoded to WAV. Anything else passes through so a test double still reaches the verifier.
 * Returns null when an MP3 cannot be decoded, and logs the reason code. Throws `not_configured` when ffmpeg is missing.
 * Callers must not throw `not_riff` for that body.
 */
export function speakerWavFromProbe(bytes: Uint8Array): Uint8Array | null {
  if (isWav(bytes) || !isMp3(bytes)) return bytes;
  return decodeMp3(bytes);
}
