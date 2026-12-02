import { describe, expect, it } from "vitest";

import {
  F0_CONFIDENCE_FLOOR,
  analyseUtterance,
  classifySyllable,
  correctOctaves,
  fitToneClassifier,
  segmentSyllables,
  southernClass,
  syllableFeatures,
  syllablesOf,
  toneErrorRate,
  trackF0,
} from "../../src/metrics/tone-f0";
import type { ViTone } from "../../src/metrics/text";

const SR = 16_000;

/** Generated speech-like syllable: harmonic stack following a semitone contour (no corpus audio). */
function synthSyllable(baseHz: number, contourSt: (u: number) => number, durMs: number, opts: { gapAt?: number; gapMs?: number } = {}): Float32Array {
  const n = Math.round((durMs / 1000) * SR);
  const out = new Float32Array(n);
  let phase = 0;
  for (let i = 0; i < n; i += 1) {
    const u = i / Math.max(1, n - 1);
    const hz = baseHz * 2 ** (contourSt(u) / 12);
    phase += (2 * Math.PI * hz) / SR;
    let v = 0;
    for (let h = 1; h <= 4; h += 1) v += Math.sin(h * phase) / h;
    const edge = Math.min(1, i / 400, (n - i) / 400);
    let amp = 0.3 * edge;
    if (opts.gapAt !== undefined && opts.gapMs) {
      const g0 = opts.gapAt * n;
      const g1 = g0 + (opts.gapMs / 1000) * SR;
      if (i >= g0 && i < g1) amp = 0;
    }
    out[i] = v * amp;
  }
  return out;
}

function concat(parts: Float32Array[], gapMs: number): Float32Array {
  const gap = new Float32Array(Math.round((gapMs / 1000) * SR));
  const total = parts.reduce((s, p) => s + p.length, 0) + gap.length * (parts.length - 1);
  const out = new Float32Array(total + gap.length * 2);
  let at = gap.length;
  parts.forEach((p, k) => {
    out.set(p, at);
    at += p.length;
    if (k < parts.length - 1) at += gap.length;
  });
  return out;
}

/** 16-bit mono PCM WAV bytes from float samples. */
function encodeWav(samples: Float32Array): Uint8Array {
  const dataBytes = samples.length * 2;
  const buf = new ArrayBuffer(44 + dataBytes);
  const v = new DataView(buf);
  const write = (off: number, s: string) => [...s].forEach((c, i) => v.setUint8(off + i, c.charCodeAt(0)));
  write(0, "RIFF");
  v.setUint32(4, 36 + dataBytes, true);
  write(8, "WAVE");
  write(12, "fmt ");
  v.setUint32(16, 16, true);
  v.setUint16(20, 1, true);
  v.setUint16(22, 1, true);
  v.setUint32(24, SR, true);
  v.setUint32(28, SR * 2, true);
  v.setUint16(32, 2, true);
  v.setUint16(34, 16, true);
  write(36, "data");
  v.setUint32(40, dataBytes, true);
  for (let i = 0; i < samples.length; i += 1) {
    const s = Math.max(-1, Math.min(1, samples[i] ?? 0));
    v.setInt16(44 + i * 2, Math.round(s * 32767), true);
  }
  return new Uint8Array(buf);
}

const CONTOURS: Record<ViTone, { st: (u: number) => number; gap?: { at: number; ms: number } }> = {
  ngang: { st: () => 0 },
  huyen: { st: (u) => -4 * u },
  sac: { st: (u) => 5 * u },
  hoi: { st: (u) => -3 * Math.sin(Math.PI * u) + 1 * u },
  nga: { st: (u) => 4 * u, gap: { at: 0.5, ms: 40 } },
  nang: { st: (u) => -3 * u, gap: { at: 0.8, ms: 60 } },
};

function speakerSyllable(tone: ViTone, baseHz: number, durMs = 300): Float32Array {
  const c = CONTOURS[tone];
  return synthSyllable(baseHz, c.st, durMs, c.gap ? { gapAt: c.gap.at, gapMs: c.gap.ms } : {});
}

describe("tone F0 tracking", () => {
  it("tracks a steady tone within 2 percent on voiced frames", () => {
    const track = trackF0(synthSyllable(200, () => 0, 600));
    const hz = Array.from(track.f0).filter((_, i) => track.voiced[i]);
    expect(hz.length).toBeGreaterThan(40);
    const med = hz.sort((a, b) => a - b)[Math.floor(hz.length / 2)] ?? 0;
    expect(Math.abs(med - 200) / 200).toBeLessThan(0.02);
  });

  it("follows a rising contour (about 5 semitones) in the right direction", () => {
    const track = trackF0(synthSyllable(150, (u) => 5 * u, 600));
    const idx = Array.from(track.voiced.keys()).filter((i) => track.voiced[i]);
    const first = track.f0[idx[2] ?? 0] ?? 0;
    const last = track.f0[idx[idx.length - 3] ?? 0] ?? 0;
    expect(12 * Math.log2(last / first)).toBeGreaterThan(3.5);
  });

  it("corrects a single octave-doubled frame back to the local median", () => {
    const f0 = Float64Array.from([200, 201, 199, 400, 200, 202, 198, 201]);
    const voiced = new Uint8Array(f0.length).fill(1);
    correctOctaves(f0, voiced);
    expect(f0[3]).toBeCloseTo(200, 0);
    const half = Float64Array.from([200, 201, 199, 100, 200, 202, 198, 201]);
    correctOctaves(half, new Uint8Array(half.length).fill(1));
    expect(half[3]).toBeCloseTo(200, 0);
  });
});

describe("segmentation", () => {
  it("finds the energy valleys between three syllables separated by silence", () => {
    const parts = [speakerSyllable("ngang", 180), speakerSyllable("sac", 180), speakerSyllable("huyen", 180)];
    const track = trackF0(concat(parts, 150));
    const seg = segmentSyllables(track.db, track.voiced, 3);
    expect(seg.method).toBe("valley");
    expect(seg.bounds).toHaveLength(3);
    expect(seg.cutConfidence).toBeGreaterThan(0.5);
  });

  it("falls back to equal durations with low confidence when no valleys exist", () => {
    const track = trackF0(speakerSyllable("ngang", 180, 900));
    const analysis = analyseUtterance(track, 3);
    expect(analysis.segmentation).toBe("equal");
    expect(analysis.confidence).toBeLessThan(F0_CONFIDENCE_FLOOR);
  });
});

describe("classifier", () => {
  it("fits on synthetic train speakers and classifies held-out speakers above chance", () => {
    const tones = Object.keys(CONTOURS) as ViTone[];
    const rows = (bases: number[]) => {
      const out: Array<{ x: number[]; y: ViTone }> = [];
      for (const base of bases) {
        for (const tone of tones) {
          const track = trackF0(speakerSyllable(tone, base, 300));
          const f = syllableFeatures(track, 0, track.f0.length, base);
          if (f.usable) out.push({ x: f.x, y: tone });
        }
      }
      return out;
    };
    const train = rows([110, 125, 140, 155, 170]);
    const test = rows([118, 190]);
    const params = fitToneClassifier(train, { epochs: 300, trainSpeakers: 3 });
    let correct = 0;
    for (const r of test) {
      if (classifySyllable(r.x, params) === r.y) correct += 1;
    }
    expect(params.classes).toHaveLength(6);
    expect(correct / test.length).toBeGreaterThan(0.6);
  });

  it("refuses to fit on too few rows", () => {
    expect(() => fitToneClassifier([{ x: new Array(15).fill(0), y: "ngang" }])).toThrow();
  });

  it("merges hoi and nga for the Southern view", () => {
    expect(southernClass("hoi")).toBe("hoi_nga");
    expect(southernClass("nga")).toBe("hoi_nga");
    expect(southernClass("sac")).toBe("sac");
  });
});

describe("toneErrorRate", () => {
  it("counts syllables from the reference text, not from punctuation", () => {
    expect(syllablesOf("Ba nói, ma cho con.")).toEqual(["Ba", "nói", "ma", "cho", "con"]);
  });

  it("rejects bytes that are not WAV PCM", () => {
    expect(() => toneErrorRate(new Uint8Array([1, 2, 3, 4]), "ba nói")).toThrow();
  });

  it("reports not measured (rate null) when the audio has no speech-like structure", () => {
    const silence = new Float32Array(SR * 2);
    const result = toneErrorRate(encodeWav(silence), "ba nói ma");
    expect(result.rate).toBeNull();
    expect(result.syllablesScored).toBe(0);
    expect(result.confidence).toBeLessThan(F0_CONFIDENCE_FLOOR);
  });
});
