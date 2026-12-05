import { describe, expect, it } from "vitest";
import {
  AI_DISCLOSURE,
  IPTC_TRAINED_ALGORITHMIC_MEDIA,
  WAV_STREAM_PLACEHOLDER_SIZE,
  aiProvenanceHeaders,
  buildTestWav,
  contentCredentialsJson,
  encodeWav,
  finaliseStreamedWav,
  generatorTag,
  mp3WithAiProvenance,
  parseWav,
  readWavInfoTags,
  tagSynthesisedAudio,
  wavStreamHeaderWithAiProvenance,
  wavWithAiProvenance,
} from "../../src/index";

const AT = new Date("2026-12-03T01:02:03.000Z");
const GEN = { provider: "fish_audio" as const, model: "s2.1-pro-free" };
const NO_MIN = { minMs: 0, maxMs: 10_000_000 };

/** Walks RIFF chunks and returns them by id (first occurrence), with their body offsets. */
function riffChunks(bytes: Uint8Array): Map<string, { offset: number; size: number }> {
  const out = new Map<string, { offset: number; size: number }>();
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let pos = 12;
  while (pos + 8 <= bytes.length) {
    const id = String.fromCharCode(...bytes.subarray(pos, pos + 4));
    const size = view.getUint32(pos + 4, true);
    if (!out.has(id)) out.set(id, { offset: pos + 8, size });
    pos += 8 + size + (size % 2);
  }
  return out;
}

/** Reads the INFO sub-chunks of the first LIST chunk into a map. */
function listInfo(bytes: Uint8Array): Record<string, string> {
  const list = riffChunks(bytes).get("LIST");
  if (!list) throw new Error("no LIST chunk");
  expect(String.fromCharCode(...bytes.subarray(list.offset, list.offset + 4))).toBe("INFO");
  const out: Record<string, string> = {};
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let pos = list.offset + 4;
  const end = list.offset + list.size;
  while (pos + 8 <= end) {
    const id = String.fromCharCode(...bytes.subarray(pos, pos + 4));
    const size = view.getUint32(pos + 4, true);
    const text = new TextDecoder().decode(bytes.subarray(pos + 8, pos + 8 + size)).replace(/\0+$/, "");
    out[id] = text;
    pos += 8 + size + (size % 2);
  }
  return out;
}

/** Reads ID3v2 text frames (TXXX as "desc=value", others as value) from the leading tag. */
function id3Frames(bytes: Uint8Array): { version: number; frames: Record<string, string>; tagEnd: number } {
  expect(String.fromCharCode(bytes[0] ?? 0, bytes[1] ?? 0, bytes[2] ?? 0)).toBe("ID3");
  const size = [6, 7, 8, 9].reduce((n, i) => n * 128 + (bytes[i] ?? 0), 0);
  const frames: Record<string, string> = {};
  let pos = 10;
  while (pos < 10 + size) {
    const id = String.fromCharCode(...bytes.subarray(pos, pos + 4));
    const fsize = [4, 5, 6, 7].reduce((n, i) => n * 128 + (bytes[pos + i] ?? 0), 0);
    const body = bytes.subarray(pos + 10, pos + 10 + fsize);
    expect(body[0]).toBe(0x03);
    const text = new TextDecoder().decode(body.subarray(1));
    if (id === "TXXX") {
      const nul = text.indexOf("\0");
      frames[id] = `${text.slice(0, nul)}=${text.slice(nul + 1)}`;
    } else {
      frames[id] = text;
    }
    pos += 10 + fsize;
  }
  return { version: bytes[3] ?? 0, frames, tagEnd: 10 + size };
}

describe("provenance headers", () => {
  it("emits the disclosure set with the generator and time", () => {
    const h = aiProvenanceHeaders({ generator: GEN, generatedAt: AT });
    expect(h["x-ai-generated"]).toBe("true");
    expect(h["x-ai-disclosure"]).toBe(AI_DISCLOSURE);
    expect(h["x-ai-generator"]).toBe("posthumous-tts/fish_audio/s2.1-pro-free");
    expect(h["x-ai-generated-at"]).toBe("2026-12-03T01:02:03.000Z");
    expect(JSON.parse(h["content-credentials"] ?? "null")).toEqual({
      digitalSourceType: "http://cv.iptc.org/newscodes/digitalsourcetype/trainedAlgorithmicMedia",
      generator: "posthumous-tts/fish_audio/s2.1-pro-free",
      disclosure: "AI_REPRESENTATION",
    });
    expect(IPTC_TRAINED_ALGORITHMIC_MEDIA).toMatch(/trainedAlgorithmicMedia$/);
  });

  it("writes no identifiers beyond provider and model", () => {
    const all = JSON.stringify(aiProvenanceHeaders({ generator: GEN, generatedAt: AT }));
    expect(all).not.toMatch(/replica|account|subject|sample|fingerprint|key/i);
  });

  it("replaces an unsafe model string with unknown and keeps values ASCII", () => {
    expect(generatorTag({ provider: "elevenlabs", model: "eleven v3\nX" })).toBe("posthumous-tts/elevenlabs/unknown");
    expect(contentCredentialsJson({ provider: "elevenlabs", model: "eleven_v3" })).toMatch(/^[\x20-\x7e]*$/);
  });

  it("rejects an invalid time", () => {
    expect(() => aiProvenanceHeaders({ generator: GEN, generatedAt: new Date("nope") })).toThrow();
  });
});

describe("WAV container tagging", () => {
  const samples = new Float32Array(16_000).map((_, i) => Math.sin((2 * Math.PI * 300 * i) / 16_000) * 0.4);
  const plain = encodeWav(samples, 16_000);

  it("round-trips: parseWav still reads the same samples", () => {
    const tagged = wavWithAiProvenance(plain, { generator: GEN, generatedAt: AT });
    const before = parseWav(plain, NO_MIN);
    const after = parseWav(tagged, NO_MIN);
    expect(before.ok && after.ok).toBe(true);
    if (!before.ok || !after.ok) return;
    expect(after.wav.sampleRate).toBe(before.wav.sampleRate);
    expect(after.wav.frames).toBe(before.wav.frames);
    expect(Array.from(after.wav.samples)).toEqual(Array.from(before.wav.samples));
  });

  it("finds a LIST/INFO chunk with ICMT and ISFT after fmt and before data", () => {
    const tagged = wavWithAiProvenance(plain, { generator: GEN, generatedAt: AT });
    const chunks = riffChunks(tagged);
    expect(chunks.get("LIST")!.offset).toBeGreaterThan(chunks.get("fmt ")!.offset);
    expect(chunks.get("LIST")!.offset).toBeLessThan(chunks.get("data")!.offset);
    expect(listInfo(tagged)).toEqual({
      ICMT: "AI_REPRESENTATION: AI-generated synthetic voice",
      ISFT: "posthumous-tts/fish_audio/s2.1-pro-free",
    });
  });

  it("keeps the RIFF size and the data chunk exact", () => {
    const tagged = wavWithAiProvenance(plain, { generator: GEN, generatedAt: AT });
    const view = new DataView(tagged.buffer, tagged.byteOffset, tagged.byteLength);
    expect(view.getUint32(4, true)).toBe(tagged.length - 8);
    const data = riffChunks(tagged).get("data")!;
    const original = riffChunks(plain).get("data")!;
    expect(data.size).toBe(original.size);
    expect(Array.from(tagged.subarray(data.offset, data.offset + data.size))).toEqual(
      Array.from(plain.subarray(original.offset, original.offset + original.size)),
    );
  });

  it("handles an odd-sized chunk before data and an extensible fmt", () => {
    const input = buildTestWav({ oddSizedChunkBeforeData: true, extensible: true, samples });
    const tagged = wavWithAiProvenance(input, { generator: GEN, generatedAt: AT });
    const before = parseWav(input, NO_MIN);
    const after = parseWav(tagged, NO_MIN);
    expect(after.ok).toBe(true);
    if (before.ok && after.ok) expect(after.wav.frames).toBe(before.wav.frames);
    expect(listInfo(tagged).ISFT).toBe("posthumous-tts/fish_audio/s2.1-pro-free");
  });

  it("refuses inputs with no fmt chunk, not RIFF, or a truncated fmt", () => {
    expect(() => wavWithAiProvenance(new Uint8Array([1, 2, 3]), { generator: GEN, generatedAt: AT })).toThrow("not a RIFF/WAVE");
    const noFmt = buildTestWav({ samples }).slice(0, 12);
    expect(() => wavWithAiProvenance(noFmt, { generator: GEN, generatedAt: AT })).toThrow();
  });

  it("tagging a tagged file again still parses", () => {
    const once = wavWithAiProvenance(plain, { generator: GEN, generatedAt: AT });
    const twice = wavWithAiProvenance(once, { generator: GEN, generatedAt: AT });
    expect(parseWav(twice, NO_MIN).ok).toBe(true);
  });
});

describe("MP3 container tagging", () => {
  const audio = new Uint8Array([0xff, 0xfb, 0x90, 0x64, 1, 2, 3, 4, 5, 6, 7, 8]);

  it("prepends an ID3v2.4 tag with TXXX:AI_GENERATED and keeps the audio byte-identical", () => {
    const tagged = mp3WithAiProvenance(audio, { generator: { provider: "elevenlabs", model: "eleven_v3" }, generatedAt: AT });
    const id3 = id3Frames(tagged);
    expect(id3.version).toBe(4);
    expect(id3.frames.TXXX).toBe("AI_GENERATED=AI_REPRESENTATION");
    expect(id3.frames.TSSE).toBe("posthumous-tts/elevenlabs/eleven_v3");
    expect(Array.from(tagged.subarray(id3.tagEnd))).toEqual(Array.from(audio));
  });

  it("replaces an existing leading ID3 tag rather than stacking a second", () => {
    const first = mp3WithAiProvenance(audio, { generator: GEN, generatedAt: AT });
    const again = mp3WithAiProvenance(first, { generator: GEN, generatedAt: AT });
    const id3 = id3Frames(again);
    expect(Array.from(again.subarray(id3.tagEnd))).toEqual(Array.from(audio));
    expect(again.length).toBe(first.length);
  });
});

describe("tagSynthesisedAudio", () => {
  it("tags WAV and MP3 and returns matching headers", () => {
    const wav = encodeWav(new Float32Array(1600), 16_000);
    const w = tagSynthesisedAudio({ bytes: wav, mime: "audio/wav", generator: GEN, generatedAt: AT });
    expect(w.headers["x-ai-generated"]).toBe("true");
    expect(listInfo(w.bytes).ISFT).toBe("posthumous-tts/fish_audio/s2.1-pro-free");

    const m = tagSynthesisedAudio({ bytes: new Uint8Array([0xff, 0xfb, 0, 0]), mime: "audio/mpeg", generator: GEN, generatedAt: AT });
    expect(id3Frames(m.bytes).frames.TXXX).toBe("AI_GENERATED=AI_REPRESENTATION");
  });

  it("refuses a container it cannot tag rather than sending it unlabelled", () => {
    expect(() => tagSynthesisedAudio({ bytes: new Uint8Array(4), mime: "audio/ogg", generator: GEN, generatedAt: AT })).toThrow(
      "no container tagging",
    );
  });
});

describe("streaming WAV provenance header and finaliser", () => {
  it("writes RIFF/data 0xFFFFFFFF placeholders with LIST/INFO before data, readable before EOF", () => {
    const header = wavStreamHeaderWithAiProvenance(24_000, { generator: GEN, generatedAt: AT });
    const view = new DataView(header.buffer, header.byteOffset, header.byteLength);
    expect(String.fromCharCode(...header.subarray(0, 4))).toBe("RIFF");
    expect(view.getUint32(4, true)).toBe(WAV_STREAM_PLACEHOLDER_SIZE);
    expect(String.fromCharCode(...header.subarray(8, 12))).toBe("WAVE");
    // Data chunk header sits at the very end of the stream header with placeholder size 0xFFFFFFFF.
    expect(String.fromCharCode(...header.subarray(header.byteLength - 8, header.byteLength - 4))).toBe("data");
    expect(view.getUint32(header.byteLength - 4, true)).toBe(WAV_STREAM_PLACEHOLDER_SIZE);

    expect(readWavInfoTags(header)).toEqual({
      ICMT: "AI_REPRESENTATION: AI-generated synthetic voice",
      ISFT: "posthumous-tts/fish_audio/s2.1-pro-free",
    });
  });

  it("round-trips through finaliseStreamedWav, parseWav and readWavInfoTags with exact samples", () => {
    const sampleRate = 24_000;
    const sampleCount = 4_800; // 200 ms
    const pcm = new Uint8Array(sampleCount * 2);
    const pcmView = new DataView(pcm.buffer);
    const expected = new Float32Array(sampleCount);
    for (let i = 0; i < sampleCount; i += 1) {
      const s = Math.sin((2 * Math.PI * 440 * i) / sampleRate) * 0.4;
      const i16 = Math.round(s * 32767) || 0;
      pcmView.setInt16(i * 2, i16, true);
      expected[i] = i16 / 32768;
    }

    const header = wavStreamHeaderWithAiProvenance(sampleRate, { generator: GEN, generatedAt: AT }, 1);
    const streamed = new Uint8Array(header.byteLength + pcm.byteLength);
    streamed.set(header, 0);
    streamed.set(pcm, header.byteLength);

    const finalised = finaliseStreamedWav(streamed);
    const view = new DataView(finalised.buffer, finalised.byteOffset, finalised.byteLength);
    expect(view.getUint32(4, true)).toBe(finalised.byteLength - 8);
    expect(riffChunks(finalised).get("data")?.size).toBe(pcm.byteLength);

    const parsed = parseWav(finalised, NO_MIN);
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;
    expect(parsed.wav.sampleRate).toBe(sampleRate);
    expect(parsed.wav.channels).toBe(1);
    expect(parsed.wav.frames).toBe(sampleCount);
    expect(Array.from(parsed.wav.samples)).toEqual(Array.from(expected));

    const tags = readWavInfoTags(finalised);
    const reference = wavWithAiProvenance(encodeWav(expected, sampleRate), { generator: GEN, generatedAt: AT });
    expect(tags).toEqual(readWavInfoTags(reference));
    expect(tags).toEqual(listInfo(finalised));
  });

  it("trims trailing partial frames on stereo streamed WAVs and rejects invalid header params", () => {
    const header = wavStreamHeaderWithAiProvenance(24_000, { generator: GEN, generatedAt: AT }, 2);
    // 10 stereo 16-bit frames = 40 bytes, plus 3 dangling bytes that must be trimmed to blockAlign = 4.
    const pcm = new Uint8Array(43).fill(1);
    const raw = new Uint8Array(header.byteLength + pcm.byteLength);
    raw.set(header, 0);
    raw.set(pcm, header.byteLength);

    const finalised = finaliseStreamedWav(raw);
    expect(riffChunks(finalised).get("data")?.size).toBe(40);
    const parsed = parseWav(finalised, NO_MIN);
    expect(parsed.ok).toBe(true);
    if (parsed.ok) {
      expect(parsed.wav.channels).toBe(2);
      expect(parsed.wav.frames).toBe(10);
    }

    expect(() => wavStreamHeaderWithAiProvenance(1_000, { generator: GEN, generatedAt: AT })).toThrow("sampleRate");
    expect(() => wavStreamHeaderWithAiProvenance(24_000, { generator: GEN, generatedAt: AT }, 3)).toThrow("channels");
    expect(() => wavStreamHeaderWithAiProvenance(24_000, { generator: GEN, generatedAt: new Date("bad") })).toThrow("generatedAt");
  });
});
