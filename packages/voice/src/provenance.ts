import type { SpeechProvider } from "./keys";

/**
 * Machine-readable provenance for synthesised (cloned-voice) audio. ADR 0007, "Provenance metadata (2026-12-03)".
 *
 * Metadata only: no in-audio watermark. Every value is fixed text or a provider and model name. No subject name,
 * spoken text, prompt, replica id, account id or key fingerprint is ever written here (AGENTS.md invariant 7).
 * Pure functions with no I/O, so they run the same in a route, a service and a test.
 */

export const AI_DISCLOSURE = "AI_REPRESENTATION" as const;
export const IPTC_TRAINED_ALGORITHMIC_MEDIA = "http://cv.iptc.org/newscodes/digitalsourcetype/trainedAlgorithmicMedia";

/** Fixed human-readable comment written into the WAV and ID3 containers. */
const AI_COMMENT = "AI_REPRESENTATION: AI-generated synthetic voice";

export interface SynthesisGenerator {
  provider: SpeechProvider;
  /** Provider model id, for example `s2.1-pro-free`. Anything that is not a plain token is written as `unknown`. */
  model: string;
}

export interface SynthesisProvenanceInput {
  generator: SynthesisGenerator;
  generatedAt: Date;
}

/** Alias for `SynthesisProvenanceInput` used by streaming WAV provenance helpers. */
export type AiProvenanceInput = SynthesisProvenanceInput;

/** RIFF/data chunk size written into a streamed WAV header before EOF is reached. */
export const WAV_STREAM_PLACEHOLDER_SIZE = 0xffff_ffff;

export type SynthesisedAudio = { bytes: Uint8Array; headers: Record<string, string> };

const MODEL_PATTERN = /^[A-Za-z0-9._-]{1,64}$/;

/** `posthumous-tts/<provider>/<model>`. ASCII only. */
export function generatorTag(generator: SynthesisGenerator): string {
  const model = MODEL_PATTERN.test(generator.model) ? generator.model : "unknown";
  return `posthumous-tts/${generator.provider}/${model}`;
}

/** The IPTC-style `content-credentials` JSON. Plain ASCII, so it is safe as an HTTP header value. */
export function contentCredentialsJson(generator: SynthesisGenerator): string {
  return JSON.stringify({
    digitalSourceType: IPTC_TRAINED_ALGORITHMIC_MEDIA,
    generator: generatorTag(generator),
    disclosure: AI_DISCLOSURE,
  });
}

/**
 * Response headers that mark one synthesised clip. The app sets no CORS headers on these routes today, so none are
 * exposed to cross-origin browsers; add `access-control-expose-headers` only if CORS is added.
 */
export function aiProvenanceHeaders(input: SynthesisProvenanceInput): Record<string, string> {
  if (Number.isNaN(input.generatedAt.getTime())) throw new Error("provenance: generatedAt is not a date");
  return {
    "x-ai-generated": "true",
    "x-ai-disclosure": AI_DISCLOSURE,
    "x-ai-generator": generatorTag(input.generator),
    "x-ai-generated-at": input.generatedAt.toISOString(),
    "content-credentials": contentCredentialsJson(input.generator),
  };
}

function ascii(text: string): Uint8Array {
  const out = new Uint8Array(text.length);
  for (let i = 0; i < text.length; i += 1) {
    const code = text.charCodeAt(i);
    if (code > 0x7f) throw new Error("provenance: non-ASCII metadata");
    out[i] = code;
  }
  return out;
}

function u16le(value: number): Uint8Array {
  const out = new Uint8Array(2);
  new DataView(out.buffer).setUint16(0, value, true);
  return out;
}

function u32le(value: number): Uint8Array {
  const out = new Uint8Array(4);
  new DataView(out.buffer).setUint32(0, value, true);
  return out;
}

function concat(parts: Uint8Array[]): Uint8Array {
  const total = parts.reduce((n, p) => n + p.length, 0);
  const out = new Uint8Array(total);
  let at = 0;
  for (const p of parts) {
    out.set(p, at);
    at += p.length;
  }
  return out;
}

/** One RIFF INFO sub-chunk: id, size (including the NUL), NUL-terminated text, pad byte when the size is odd. */
function infoSubChunk(id: string, text: string): Uint8Array {
  const body = concat([ascii(text), new Uint8Array([0])]);
  const pad = body.length % 2 === 1 ? new Uint8Array([0]) : new Uint8Array(0);
  return concat([ascii(id), u32le(body.length), body, pad]);
}

function readTag(bytes: Uint8Array, offset: number): string {
  return String.fromCharCode(bytes[offset] ?? 0, bytes[offset + 1] ?? 0, bytes[offset + 2] ?? 0, bytes[offset + 3] ?? 0);
}

function buildAiInfoListChunk(input: SynthesisProvenanceInput): Uint8Array {
  const listBody = concat([ascii("INFO"), infoSubChunk("ICMT", AI_COMMENT), infoSubChunk("ISFT", generatorTag(input.generator))]);
  const listPad = listBody.length % 2 === 1 ? new Uint8Array([0]) : new Uint8Array(0);
  return concat([ascii("LIST"), u32le(listBody.length), listBody, listPad]);
}

function isPlaceholderSize(size: number): boolean {
  return size >= 0xffff_0000;
}

/**
 * Inserts a `LIST/INFO` chunk (ICMT = disclosure comment, ISFT = generator tag) directly after the `fmt ` chunk.
 * The RIFF size is rewritten to the new length. Every other byte is copied unchanged, so `data`, the sample values and
 * any existing chunks are untouched. Throws when the input is not a RIFF/WAVE with a `fmt ` chunk before `data`.
 */
export function wavWithAiProvenance(bytes: Uint8Array, input: SynthesisProvenanceInput): Uint8Array {
  if (bytes.length < 12 || readTag(bytes, 0) !== "RIFF" || readTag(bytes, 8) !== "WAVE") {
    throw new Error("provenance: not a RIFF/WAVE file");
  }
  let pos = 12;
  let fmtEnd = -1;
  while (pos + 8 <= bytes.length) {
    const id = readTag(bytes, pos);
    const size = new DataView(bytes.buffer, bytes.byteOffset + pos + 4, 4).getUint32(0, true);
    if (id === "data") break;
    if (id === "fmt ") {
      const end = pos + 8 + size + (size % 2);
      if (end > bytes.length) throw new Error("provenance: fmt chunk truncated");
      fmtEnd = end;
      break;
    }
    pos += 8 + size + (size % 2);
  }
  if (fmtEnd < 0) throw new Error("provenance: no fmt chunk before data");

  const list = buildAiInfoListChunk(input);

  const out = concat([bytes.subarray(0, fmtEnd), list, bytes.subarray(fmtEnd)]);
  new DataView(out.buffer).setUint32(4, out.length - 8, true);
  return out;
}

/**
 * Builds a streaming RIFF/WAVE header (16-bit signed LE PCM) with `fmt `, `LIST/INFO` (`ICMT`, `ISFT` identical to
 * `wavWithAiProvenance`), and a `data` chunk header using the streaming placeholder size `0xFFFFFFFF`.
 * Call `finaliseStreamedWav` on the concatenated header + PCM payload once EOF is reached to patch exact sizes.
 */
export function wavStreamHeaderWithAiProvenance(sampleRate: number, input: AiProvenanceInput, channels = 1): Uint8Array {
  if (!Number.isInteger(sampleRate) || sampleRate < 8_000 || sampleRate > 96_000) {
    throw new Error("provenance: sampleRate out of range");
  }
  if (!Number.isInteger(channels) || channels < 1 || channels > 2) {
    throw new Error("provenance: channels must be 1 or 2");
  }
  if (Number.isNaN(input.generatedAt.getTime())) {
    throw new Error("provenance: generatedAt is not a date");
  }
  const bitsPerSample = 16;
  const blockAlign = channels * (bitsPerSample / 8);
  const byteRate = sampleRate * blockAlign;
  const riffHeader = concat([ascii("RIFF"), u32le(WAV_STREAM_PLACEHOLDER_SIZE), ascii("WAVE")]);
  const fmtChunk = concat([
    ascii("fmt "),
    u32le(16),
    u16le(1), // PCM
    u16le(channels),
    u32le(sampleRate),
    u32le(byteRate),
    u16le(blockAlign),
    u16le(bitsPerSample),
  ]);
  const listChunk = buildAiInfoListChunk(input);
  const dataHeader = concat([ascii("data"), u32le(WAV_STREAM_PLACEHOLDER_SIZE)]);
  return concat([riffHeader, fmtChunk, listChunk, dataHeader]);
}

/**
 * Patches the RIFF chunk size and `data` chunk size of a streamed WAV once EOF is reached, trimming any trailing
 * partial sample frame according to `fmt.blockAlign`. Any already-finalised WAV or non-WAV buffer is returned unchanged.
 */
export function finaliseStreamedWav(bytes: Uint8Array): Uint8Array {
  if (bytes.byteLength < 44) return bytes;
  if (readTag(bytes, 0) !== "RIFF" || readTag(bytes, 8) !== "WAVE") return bytes;
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (!isPlaceholderSize(view.getUint32(4, true))) return bytes;
  let offset = 12;
  let blockAlign = 1;
  while (offset + 8 <= bytes.byteLength) {
    const id = readTag(bytes, offset);
    const size = view.getUint32(offset + 4, true);
    if (id === "fmt " && offset + 8 + 16 <= bytes.byteLength) {
      blockAlign = Math.max(1, view.getUint16(offset + 8 + 12, true));
    }
    if (id === "data") {
      if (!isPlaceholderSize(size)) return bytes;
      const available = bytes.byteLength - (offset + 8);
      const dataSize = available - (available % blockAlign);
      const out = bytes.slice(0, offset + 8 + dataSize);
      const outView = new DataView(out.buffer, out.byteOffset, out.byteLength);
      outView.setUint32(4, out.byteLength - 8, true);
      outView.setUint32(offset + 4, dataSize, true);
      return out;
    }
    if (isPlaceholderSize(size)) return bytes;
    offset += 8 + size + (size % 2);
  }
  return bytes;
}

/**
 * Reads `LIST/INFO` text sub-chunks (such as `ICMT` and `ISFT`) from a RIFF/WAVE buffer, working on both finalised
 * WAV files and unfinalised streaming WAV headers whose `RIFF`/`data` sizes are `0xFFFFFFFF`.
 */
export function readWavInfoTags(bytes: Uint8Array): Record<string, string> {
  if (bytes.length < 12 || readTag(bytes, 0) !== "RIFF" || readTag(bytes, 8) !== "WAVE") {
    throw new Error("provenance: not a RIFF/WAVE file");
  }
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const decoder = new TextDecoder();
  const tags: Record<string, string> = {};
  let pos = 12;
  while (pos + 8 <= bytes.length) {
    const id = readTag(bytes, pos);
    const size = view.getUint32(pos + 4, true);
    if (id === "data" || isPlaceholderSize(size)) break;
    const chunkStart = pos + 8;
    const chunkEnd = chunkStart + size;
    if (chunkEnd > bytes.length) break;
    if (id === "LIST" && size >= 4 && readTag(bytes, chunkStart) === "INFO") {
      let subPos = chunkStart + 4;
      while (subPos + 8 <= chunkEnd) {
        const subId = readTag(bytes, subPos);
        const subSize = view.getUint32(subPos + 4, true);
        const subStart = subPos + 8;
        const subEnd = subStart + subSize;
        if (subEnd > chunkEnd) break;
        tags[subId] = decoder.decode(bytes.subarray(subStart, subEnd)).replace(/\0+$/, "");
        subPos = subEnd + (subSize % 2);
      }
      break;
    }
    pos = chunkEnd + (size % 2);
  }
  return tags;
}

function syncsafe(value: number): Uint8Array {
  if (value < 0 || value > 0x0fffffff) throw new Error("provenance: ID3 size out of range");
  return new Uint8Array([(value >>> 21) & 0x7f, (value >>> 14) & 0x7f, (value >>> 7) & 0x7f, value & 0x7f]);
}

/** One ID3v2.4 text frame in UTF-8 (encoding byte 0x03). `description` is set for TXXX frames only. */
function id3Frame(id: string, value: string, description?: string): Uint8Array {
  const parts: Uint8Array[] = [new Uint8Array([0x03])];
  if (description !== undefined) parts.push(new TextEncoder().encode(description), new Uint8Array([0x00]));
  parts.push(new TextEncoder().encode(value));
  const body = concat(parts);
  return concat([ascii(id), syncsafe(body.length), new Uint8Array([0x00, 0x00]), body]);
}

/**
 * Prepends an ID3v2.4 tag with a `TXXX:AI_GENERATED` frame (value `AI_REPRESENTATION`) and a `TSSE` encoder frame
 * (the generator tag). An ID3v2 tag already at the start is replaced, so there is never more than one leading tag.
 * MP3 frames are not re-encoded, so the audio is byte-identical after the tag.
 */
export function mp3WithAiProvenance(bytes: Uint8Array, input: SynthesisProvenanceInput): Uint8Array {
  let audio = bytes;
  if (bytes.length >= 10 && readTag(bytes, 0).slice(0, 3) === "ID3") {
    const size = (bytes[6] ?? 0) * 0x200000 + (bytes[7] ?? 0) * 0x4000 + (bytes[8] ?? 0) * 0x80 + (bytes[9] ?? 0);
    audio = bytes.subarray(Math.min(bytes.length, 10 + size));
  }
  const frames = concat([
    id3Frame("TXXX", AI_DISCLOSURE, "AI_GENERATED"),
    id3Frame("TSSE", generatorTag(input.generator)),
  ]);
  const header = concat([ascii("ID3"), new Uint8Array([0x04, 0x00, 0x00]), syncsafe(frames.length)]);
  return concat([header, frames, audio]);
}

const WAV_TYPES = new Set(["audio/wav", "audio/wave", "audio/x-wav"]);
const MP3_TYPES = new Set(["audio/mpeg", "audio/mp3"]);

/**
 * The one call a route or service makes for synthesised audio: the headers, and the bytes with the disclosure written
 * into the container. Throws for any container it cannot tag, so unlabelled synthetic audio cannot leave by accident.
 */
export function tagSynthesisedAudio(input: { bytes: Uint8Array; mime: string } & SynthesisProvenanceInput): SynthesisedAudio {
  const mime = input.mime.toLowerCase();
  const provenance = { generator: input.generator, generatedAt: input.generatedAt };
  if (WAV_TYPES.has(mime)) {
    return { bytes: wavWithAiProvenance(input.bytes, provenance), headers: aiProvenanceHeaders(provenance) };
  }
  if (MP3_TYPES.has(mime)) {
    return { bytes: mp3WithAiProvenance(input.bytes, provenance), headers: aiProvenanceHeaders(provenance) };
  }
  throw new Error(`provenance: no container tagging for ${mime}`);
}
