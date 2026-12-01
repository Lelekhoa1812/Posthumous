import { spawnSync } from "node:child_process";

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

function decodeMp3(bytes: Uint8Array): Uint8Array | null {
  const result = spawnSync(
    "ffmpeg",
    ["-hide_banner", "-loglevel", "error", "-f", "mp3", "-i", "pipe:0", "-ac", "1", "-c:a", "pcm_s16le", "-f", "wav", "pipe:1"],
    { input: Buffer.from(bytes), maxBuffer: 32 * 1024 * 1024, timeout: 20_000 },
  );
  if (result.status !== 0 || !result.stdout || result.stdout.length < 44) return null;
  const wav = new Uint8Array(result.stdout);
  return isWav(wav) ? wav : null;
}

/**
 * Bytes for the speaker check.
 * A WAV passes through. An MP3 is decoded to WAV. Anything else passes through so a test double still reaches the verifier.
 * Returns null when an MP3 cannot be decoded. Callers must not throw `not_riff` for that body.
 */
export function speakerWavFromProbe(bytes: Uint8Array): Uint8Array | null {
  if (isWav(bytes) || !isMp3(bytes)) return bytes;
  return decodeMp3(bytes);
}
