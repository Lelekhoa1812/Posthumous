export const TALK_AUDIO_MAX_BYTES = 2 * 1024 * 1024;
export const TALK_AUDIO_MAX_MS = 60_000;
export const TALK_AUDIO_MIN_MS = 100;

/** Types the duration reader can measure. Ogg is not here: no reader exists for it, so it is refused as a type. */
const ALLOWED = new Set([
  "audio/webm",
  "audio/wav",
  "audio/wave",
  "audio/x-wav",
  "audio/mp4",
  "audio/m4a",
  "audio/x-m4a",
  "audio/mpeg",
  "audio/mp3",
]);

export type TalkAudio =
  | { ok: true; mime: string; durationMs: number }
  | { ok: false; code: "audio_type" | "audio_too_large" | "audio_too_long" | "audio_too_short" | "audio_duration_unknown" };

export function talkAudioMime(contentType: string): string | null {
  const base = contentType.split(";")[0]?.trim().toLowerCase() ?? "";
  return ALLOWED.has(base) ? base : null;
}

function wavDurationMs(bytes: Uint8Array): number | null {
  if (bytes.length < 44) return null;
  if (ascii(bytes, 0, 4) !== "RIFF" || ascii(bytes, 8, 12) !== "WAVE") return null;
  let offset = 12;
  let sampleRate = 0;
  let blockAlign = 0;
  let dataBytes = 0;
  while (offset + 8 <= bytes.length) {
    const id = ascii(bytes, offset, offset + 4);
    const size = u32(bytes, offset + 4);
    const start = offset + 8;
    if (id === "fmt " && size >= 16 && start + 16 <= bytes.length) {
      sampleRate = u32(bytes, start + 4);
      blockAlign = u16(bytes, start + 12);
    }
    if (id === "data") {
      dataBytes = size;
      break;
    }
    offset = start + size + (size % 2);
  }
  if (sampleRate < 1 || blockAlign < 1 || dataBytes < 1) return null;
  const present = Math.max(0, bytes.length - (offset + 8));
  const used = Math.max(dataBytes, present);
  return (used / blockAlign / sampleRate) * 1000;
}

function webmDurationMs(bytes: Uint8Array): number | null {
  let scale = 1_000_000;
  const scaleAt = indexOf(bytes, [0x2a, 0xd7, 0xb1]);
  if (scaleAt >= 0) {
    const read = readVint(bytes, scaleAt + 3);
    if (read && read.size <= 8) {
      const value = uint(bytes, read.start, read.size);
      if (value > 0) scale = value;
    }
  }
  const at = indexOf(bytes, [0x44, 0x89]);
  if (at < 0) return clusterMs(bytes, scale);
  const size = readVint(bytes, at + 2);
  if (!size || (size.size !== 4 && size.size !== 8)) return clusterMs(bytes, scale);
  if (size.start + size.size > bytes.length) return null;
  const raw = size.size === 4 ? f32(bytes, size.start) : f64(bytes, size.start);
  if (!Number.isFinite(raw) || raw <= 0) return clusterMs(bytes, scale);
  return (raw * scale) / 1_000_000;
}

function clusterMs(bytes: Uint8Array, scale: number): number | null {
  let max = 0;
  let found = false;
  let offset = 0;
  const mark = [0x1f, 0x43, 0xb6, 0x75];
  while (offset < bytes.length) {
    const at = indexOf(bytes, mark, offset);
    if (at < 0) break;
    const timeAt = indexOf(bytes, [0xe7], at + 4);
    if (timeAt >= 0 && timeAt < at + 64) {
      const read = readVint(bytes, timeAt + 1);
      if (read) {
        found = true;
        max = Math.max(max, uint(bytes, read.start, read.size));
      }
    }
    offset = at + 4;
  }
  if (!found || max <= 0) return null;
  return (max * scale) / 1_000_000;
}

function mp4DurationMs(bytes: Uint8Array): number | null {
  const mvhd = findBox(bytes, 0, bytes.length, ["moov", "mvhd"]);
  if (!mvhd || mvhd.end - mvhd.start < 20) return null;
  const version = bytes[mvhd.start] ?? 0;
  if (version === 0 && mvhd.start + 20 <= mvhd.end) {
    const scale = u32(bytes, mvhd.start + 12);
    const duration = u32(bytes, mvhd.start + 16);
    if (scale < 1) return null;
    return (duration / scale) * 1000;
  }
  if (version === 1 && mvhd.start + 32 <= mvhd.end) {
    const scale = u32(bytes, mvhd.start + 20);
    const duration = u32(bytes, mvhd.start + 28);
    if (scale < 1) return null;
    return (duration / scale) * 1000;
  }
  return null;
}

function durationMs(bytes: Uint8Array, mime: string): number | null {
  if (mime === "audio/wav" || mime === "audio/wave" || mime === "audio/x-wav") return wavDurationMs(bytes);
  if (mime === "audio/webm") return webmDurationMs(bytes);
  if (mime === "audio/mp4" || mime === "audio/m4a" || mime === "audio/x-m4a") return mp4DurationMs(bytes);
  if (mime === "audio/mpeg" || mime === "audio/mp3") return mp3DurationMs(bytes);
  return null;
}

/** MPEG frame duration is a lower bound from the first header and the byte length. */
function mp3DurationMs(bytes: Uint8Array): number | null {
  let offset = 0;
  if (ascii(bytes, 0, 3) === "ID3" && bytes.length >= 10) {
    const size = ((bytes[6]! & 0x7f) << 21) | ((bytes[7]! & 0x7f) << 14) | ((bytes[8]! & 0x7f) << 7) | (bytes[9]! & 0x7f);
    offset = 10 + size;
  }
  if (offset + 4 > bytes.length) return null;
  if (bytes[offset] !== 0xff || (bytes[offset + 1]! & 0xe0) !== 0xe0) return null;
  const version = (bytes[offset + 1]! >> 3) & 0x03;
  const layer = (bytes[offset + 1]! >> 1) & 0x03;
  const bitrateIndex = (bytes[offset + 2]! >> 4) & 0x0f;
  const sampleIndex = (bytes[offset + 2]! >> 2) & 0x03;
  const rates = version === 3 ? [44100, 48000, 32000] : [22050, 24000, 16000];
  const sampleRate = rates[sampleIndex] ?? 0;
  const bitrates = [0, 32, 40, 48, 56, 64, 80, 96, 112, 128, 160, 192, 224, 256, 320];
  const kbps = bitrates[bitrateIndex] ?? 0;
  if (sampleRate < 1 || kbps < 1 || layer === 0) return null;
  const payload = Math.max(0, bytes.length - offset);
  return (payload * 8) / kbps;
}

export function inspectTalkAudio(bytes: Uint8Array, contentType: string): TalkAudio {
  if (bytes.byteLength > TALK_AUDIO_MAX_BYTES) return { ok: false, code: "audio_too_large" };
  const mime = talkAudioMime(contentType);
  if (!mime) return { ok: false, code: "audio_type" };
  const duration = durationMs(bytes, mime);
  if (duration == null || !Number.isFinite(duration)) return { ok: false, code: "audio_duration_unknown" };
  if (duration > TALK_AUDIO_MAX_MS) return { ok: false, code: "audio_too_long" };
  if (duration < TALK_AUDIO_MIN_MS) return { ok: false, code: "audio_too_short" };
  return { ok: true, mime, durationMs: Math.round(duration) };
}

function ascii(bytes: Uint8Array, from: number, to: number): string {
  let out = "";
  for (let i = from; i < to; i += 1) out += String.fromCharCode(bytes[i] ?? 0);
  return out;
}

function u16(bytes: Uint8Array, offset: number): number {
  return (bytes[offset] ?? 0) | ((bytes[offset + 1] ?? 0) << 8);
}

function u32(bytes: Uint8Array, offset: number): number {
  return (bytes[offset] ?? 0) | ((bytes[offset + 1] ?? 0) << 8) | ((bytes[offset + 2] ?? 0) << 16) | ((bytes[offset + 3] ?? 0) << 24);
}

function f32(bytes: Uint8Array, offset: number): number {
  return new DataView(bytes.buffer, bytes.byteOffset + offset, 4).getFloat32(0, false);
}

function f64(bytes: Uint8Array, offset: number): number {
  return new DataView(bytes.buffer, bytes.byteOffset + offset, 8).getFloat64(0, false);
}

function indexOf(bytes: Uint8Array, needle: number[], from = 0): number {
  outer: for (let i = from; i <= bytes.length - needle.length; i += 1) {
    for (let j = 0; j < needle.length; j += 1) {
      if (bytes[i + j] !== needle[j]) continue outer;
    }
    return i;
  }
  return -1;
}

function readVint(bytes: Uint8Array, offset: number): { start: number; size: number } | null {
  const lead = bytes[offset];
  if (lead == null) return null;
  let width = 1;
  let mask = 0x80;
  while (width <= 8 && (lead & mask) === 0) {
    width += 1;
    mask >>= 1;
  }
  if (width > 8 || offset + width > bytes.length) return null;
  return { start: offset + width, size: width === 1 ? lead & 0x7f : uint(bytes, offset, width) & ((1 << (7 * width)) - 1) };
}

function uint(bytes: Uint8Array, offset: number, size: number): number {
  let value = 0;
  for (let i = 0; i < size; i += 1) value = value * 256 + (bytes[offset + i] ?? 0);
  return value;
}

function findBox(bytes: Uint8Array, start: number, end: number, path: string[]): { start: number; end: number } | null {
  const want = path[0];
  if (!want) return null;
  let offset = start;
  while (offset + 8 <= end) {
    let size = u32(bytes, offset);
    const type = ascii(bytes, offset + 4, offset + 8);
    let header = 8;
    if (size === 1 && offset + 16 <= end) {
      size = u32(bytes, offset + 12);
      header = 16;
    }
    if (size < header) return null;
    const next = offset + size;
    if (next > end) return null;
    if (type === want) {
      if (path.length === 1) return { start: offset + header, end: next };
      return findBox(bytes, offset + header, next, path.slice(1));
    }
    offset = next;
  }
  return null;
}
