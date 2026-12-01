const PCM_GUID = new Uint8Array([
  0x01, 0x00, 0x00, 0x00, 0x00, 0x00, 0x10, 0x00, 0x80, 0x00, 0x00, 0xaa, 0x00, 0x38, 0x9b, 0x71,
]);

function readU16LE(bytes: Uint8Array, offset: number): number {
  const b0 = bytes[offset];
  const b1 = bytes[offset + 1];
  if (b0 === undefined || b1 === undefined) {
    return 0;
  }
  return b0 | (b1 << 8);
}

function readU32LE(bytes: Uint8Array, offset: number): number {
  const b0 = bytes[offset];
  const b1 = bytes[offset + 1];
  const b2 = bytes[offset + 2];
  const b3 = bytes[offset + 3];
  if (b0 === undefined || b1 === undefined || b2 === undefined || b3 === undefined) {
    return 0;
  }
  return (b0 | (b1 << 8) | (b2 << 16) | (b3 << 24)) >>> 0;
}

function tagEq(bytes: Uint8Array, offset: number, tag: string): boolean {
  if (offset + 4 > bytes.length) {
    return false;
  }
  for (let i = 0; i < 4; i += 1) {
    if (bytes[offset + i] !== tag.charCodeAt(i)) {
      return false;
    }
  }
  return true;
}

function guidIsPcm(bytes: Uint8Array, offset: number): boolean {
  if (offset + 16 > bytes.length) {
    return false;
  }
  for (let i = 0; i < 16; i += 1) {
    if (bytes[offset + i] !== PCM_GUID[i]) {
      return false;
    }
  }
  return true;
}

export type WavRejectReason =
  | "not_riff"
  | "not_wave"
  | "no_fmt"
  | "not_pcm"
  | "bits_unsupported"
  | "channels_unsupported"
  | "rate_unsupported"
  | "no_data"
  | "truncated"
  | "too_short"
  | "too_long"
  | "odd_alignment";

export interface WavInfo {
  sampleRate: number;
  channels: number;
  bitsPerSample: 16;
  frames: number;
  durationMs: number;
  samples: Float32Array;
}

export type WavParse =
  | { ok: true; wav: WavInfo }
  | { ok: false; reason: WavRejectReason };

export interface WavLimits {
  minMs?: number;
  maxMs?: number;
  minRate?: number;
  maxRate?: number;
  maxChannels?: number;
}

const DEFAULT_LIMITS = {
  minMs: 1000,
  maxMs: 300_000,
  minRate: 8000,
  maxRate: 96_000,
  maxChannels: 2,
};

export function parseWav(bytes: Uint8Array, limits?: WavLimits): WavParse {
  const lim = { ...DEFAULT_LIMITS, ...limits };

  if (bytes.length < 12 || !tagEq(bytes, 0, "RIFF")) {
    return { ok: false, reason: "not_riff" };
  }
  if (!tagEq(bytes, 8, "WAVE")) {
    return { ok: false, reason: "not_wave" };
  }

  let sampleRate = 0;
  let channels = 0;
  let bitsPerSample = 0;
  let blockAlign = 0;
  let fmtOk = false;
  let dataOffset = -1;
  let dataSize = 0;

  let pos = 12;
  while (pos + 8 <= bytes.length) {
    const chunkId = bytes.subarray(pos, pos + 4);
    const chunkSize = readU32LE(bytes, pos + 4);
    const dataStart = pos + 8;
    if (dataStart > bytes.length) {
      return { ok: false, reason: "truncated" };
    }

    const available = bytes.length - dataStart;
    const id =
      String.fromCharCode(chunkId[0] ?? 0, chunkId[1] ?? 0, chunkId[2] ?? 0, chunkId[3] ?? 0);

    let effectiveSize = chunkSize;
    if (chunkSize > available) {
      const afterChunk = dataStart + chunkSize + (chunkSize % 2);
      const isLast = afterChunk >= bytes.length;
      if (id === "data" && isLast) {
        effectiveSize = available;
      } else {
        return { ok: false, reason: "truncated" };
      }
    }

    if (id === "fmt ") {
      if (effectiveSize < 16) {
        return { ok: false, reason: "truncated" };
      }
      const formatTag = readU16LE(bytes, dataStart);
      channels = readU16LE(bytes, dataStart + 2);
      sampleRate = readU32LE(bytes, dataStart + 4);
      blockAlign = readU16LE(bytes, dataStart + 12);
      bitsPerSample = readU16LE(bytes, dataStart + 14);

      let pcm = formatTag === 1;
      if (formatTag === 0xfffe) {
        if (effectiveSize < 40) {
          return { ok: false, reason: "truncated" };
        }
        pcm = guidIsPcm(bytes, dataStart + 24);
      }
      if (!pcm) {
        return { ok: false, reason: "not_pcm" };
      }
      fmtOk = true;
    } else if (id === "data") {
      if (dataOffset >= 0) {
        return { ok: false, reason: "truncated" };
      }
      dataOffset = dataStart;
      dataSize = effectiveSize;
    }

    pos = dataStart + effectiveSize + (effectiveSize % 2);
  }

  if (!fmtOk) {
    return { ok: false, reason: "no_fmt" };
  }
  if (dataOffset < 0) {
    return { ok: false, reason: "no_data" };
  }
  if (bitsPerSample !== 16) {
    return { ok: false, reason: "bits_unsupported" };
  }
  if (channels < 1 || channels > lim.maxChannels) {
    return { ok: false, reason: "channels_unsupported" };
  }
  if (sampleRate < lim.minRate || sampleRate > lim.maxRate) {
    return { ok: false, reason: "rate_unsupported" };
  }

  const expectedAlign = (channels * bitsPerSample) / 8;
  if (blockAlign !== expectedAlign || (dataSize % expectedAlign) !== 0) {
    return { ok: false, reason: "odd_alignment" };
  }

  const frameBytes = blockAlign;
  const frames = Math.floor(dataSize / frameBytes);
  if (frames === 0) {
    return { ok: false, reason: "no_data" };
  }

  const samples = new Float32Array(frames);
  const view = new DataView(bytes.buffer, bytes.byteOffset + dataOffset, dataSize);
  const scale = 1 / 32768;

  for (let f = 0; f < frames; f += 1) {
    const base = f * frameBytes;
    if (channels === 1) {
      samples[f] = view.getInt16(base, true) * scale;
    } else {
      let sum = 0;
      for (let c = 0; c < channels; c += 1) {
        sum += view.getInt16(base + c * 2, true);
      }
      samples[f] = (sum / channels) * scale;
    }
  }

  const durationMs = (frames / sampleRate) * 1000;
  if (durationMs < lim.minMs) {
    return { ok: false, reason: "too_short" };
  }
  if (durationMs > lim.maxMs) {
    return { ok: false, reason: "too_long" };
  }

  return {
    ok: true,
    wav: {
      sampleRate,
      channels,
      bitsPerSample: 16,
      frames,
      durationMs,
      samples,
    },
  };
}

export function encodeWav(samples: Float32Array, sampleRate: number): Uint8Array {
  const dataSize = samples.length * 2;
  const buf = new Uint8Array(44 + dataSize);
  const view = new DataView(buf.buffer);

  buf[0] = 0x52;
  buf[1] = 0x49;
  buf[2] = 0x46;
  buf[3] = 0x46;
  view.setUint32(4, 36 + dataSize, true);
  buf[8] = 0x57;
  buf[9] = 0x41;
  buf[10] = 0x56;
  buf[11] = 0x45;
  buf[12] = 0x66;
  buf[13] = 0x6d;
  buf[14] = 0x74;
  buf[15] = 0x20;
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, 1, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  buf[36] = 0x64;
  buf[37] = 0x61;
  buf[38] = 0x74;
  buf[39] = 0x61;
  view.setUint32(40, dataSize, true);

  let off = 44;
  for (let i = 0; i < samples.length; i += 1) {
    const s = samples[i] ?? 0;
    const clamped = Math.max(-1, Math.min(1, s));
    const int16 = Math.max(-32768, Math.min(32767, Math.round(clamped * 32767)));
    view.setInt16(off, int16, true);
    off += 2;
  }

  return buf;
}

/** Test helper: build a minimal RIFF WAV with optional extras. */
export function buildTestWav(opts: {
  samples?: Float32Array;
  sampleRate?: number;
  channels?: number;
  bits?: number;
  formatTag?: number;
  extensible?: boolean;
  listChunk?: boolean;
  oddSizedChunkBeforeData?: boolean;
  dataSizeOverride?: number;
  riffSizeOverride?: number;
  truncateAt?: number;
}): Uint8Array {
  const rate = opts.sampleRate ?? 16000;
  const channels = opts.channels ?? 1;
  const bits = opts.bits ?? 16;
  const formatTag = opts.formatTag ?? (opts.extensible ? 0xfffe : 1);
  const floatSamples =
    opts.samples ??
    (() => {
      const n = rate;
      const s = new Float32Array(n);
      for (let i = 0; i < n; i += 1) {
        s[i] = Math.sin((2 * Math.PI * 440 * i) / rate) * 0.5;
      }
      return s;
    })();

  const parts: Uint8Array[] = [];
  const fmtBodySize = opts.extensible ? 40 : 16;
  const fmtChunk = new Uint8Array(8 + fmtBodySize);
  const fv = new DataView(fmtChunk.buffer);
  fmtChunk.set([0x66, 0x6d, 0x74, 0x20]);
  fv.setUint32(4, fmtBodySize, true);
  fv.setUint16(8, formatTag, true);
  fv.setUint16(10, channels, true);
  fv.setUint32(12, rate, true);
  fv.setUint32(16, rate * channels * (bits / 8), true);
  fv.setUint16(20, channels * (bits / 8), true);
  fv.setUint16(22, bits, true);
  if (opts.extensible) {
    fv.setUint16(24, 22, true);
    fv.setUint16(26, bits, true);
    fv.setUint32(28, channels === 1 ? 4 : 3, true);
    fmtChunk.set(PCM_GUID, 32);
  }
  parts.push(fmtChunk);

  if (opts.listChunk) {
    const list = new Uint8Array(28);
    list.set([0x4c, 0x49, 0x53, 0x54]);
    new DataView(list.buffer).setUint32(4, 20, true);
    list.set([0x49, 0x4e, 0x46, 0x4f], 8);
    list.set([0x00, 0x01, 0x02, 0x03, 0x04, 0x05, 0x06, 0x07, 0x08, 0x09, 0x0a, 0x0b], 12);
    parts.push(list);
  }

  if (opts.oddSizedChunkBeforeData) {
    const junk = new Uint8Array(13);
    junk.set([0x4a, 0x55, 0x4e, 0x4b]);
    new DataView(junk.buffer).setUint32(4, 5, true);
    junk.set([1, 2, 3, 4, 5], 8);
    parts.push(junk);
    parts.push(new Uint8Array([0]));
  }

  const frameBytes = channels * (bits / 8);
  const frames = floatSamples.length;
  const pcmSize = frames * frameBytes;
  const declaredDataSize = opts.dataSizeOverride ?? pcmSize;
  const dataChunk = new Uint8Array(8 + pcmSize);
  const dv = new DataView(dataChunk.buffer);
  dataChunk.set([0x64, 0x61, 0x74, 0x61]);
  dv.setUint32(4, declaredDataSize, true);
  for (let f = 0; f < frames; f += 1) {
    const v = floatSamples[f] ?? 0;
    const clamped = Math.max(-1, Math.min(1, v));
    const int16 = Math.max(-32768, Math.min(32767, Math.round(clamped * 32767)));
    if (channels === 1) {
      dv.setInt16(8 + f * 2, int16, true);
    } else {
      for (let c = 0; c < channels; c += 1) {
        dv.setInt16(8 + f * frameBytes + c * 2, int16, true);
      }
    }
  }
  parts.push(dataChunk);

  const body = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let off = 0;
  for (const p of parts) {
    body.set(p, off);
    off += p.length;
  }

  const header = new Uint8Array(12);
  header.set([0x52, 0x49, 0x46, 0x46]);
  const hv = new DataView(header.buffer);
  hv.setUint32(4, opts.riffSizeOverride ?? 4 + body.length, true);
  header.set([0x57, 0x41, 0x56, 0x45], 8);

  let out = new Uint8Array(12 + body.length);
  out.set(header, 0);
  out.set(body, 12);
  if (opts.truncateAt !== undefined && opts.truncateAt < out.length) {
    out = out.subarray(0, opts.truncateAt);
  }
  return out;
}