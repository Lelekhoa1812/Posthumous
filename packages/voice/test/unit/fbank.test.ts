import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { dftPower, resampleSinc, sentenceMeanNorm, SPEECHBRAIN_FBANK, speechBrainFbank, speechBrainLogMel } from "../../src/fbank";

function sineFixture(): Float32Array {
  const n = 3200;
  const samples = new Float32Array(n);
  for (let i = 0; i < n; i += 1) {
    samples[i] = 0.2 * Math.sin((2 * Math.PI * 220 * i) / 16000) + 0.05 * Math.sin((2 * Math.PI * 660 * i) / 16000);
  }
  return samples;
}

function decodeF32(b64: string): Float32Array {
  const bytes = Buffer.from(b64, "base64");
  return new Float32Array(bytes.buffer, bytes.byteOffset, bytes.byteLength / 4);
}

function maxAbs(a: Float32Array, b: Float32Array): number {
  let max = 0;
  const n = Math.min(a.length, b.length);
  for (let i = 0; i < n; i += 1) max = Math.max(max, Math.abs((a[i] ?? 0) - (b[i] ?? 0)));
  return max;
}

describe("speechBrain fbank", () => {
  const fixture = JSON.parse(readFileSync(new URL("../fixtures/fbank-sine.json", import.meta.url), "utf8")) as {
    frames: number;
    mels: number;
    featsF32LeB64: string;
    meanNormF32LeB64: string;
    points: { frame: number; mel: number; db?: number; meanNorm?: number }[];
  };

  it("uses the SpeechBrain ECAPA front end with no pre-emphasis and no dither", () => {
    expect(SPEECHBRAIN_FBANK.nMels).toBe(80);
    expect(SPEECHBRAIN_FBANK.nFft).toBe(400);
    expect(SPEECHBRAIN_FBANK.winLengthMs).toBe(25);
    expect(SPEECHBRAIN_FBANK.hopLengthMs).toBe(10);
    expect(SPEECHBRAIN_FBANK.preEmphasis).toBe(0);
    expect(SPEECHBRAIN_FBANK.dither).toBe(0);
    expect(SPEECHBRAIN_FBANK.stdNorm).toBe(false);
    expect(SPEECHBRAIN_FBANK.meanNorm).toBe("sentence");
  });

  it("matches SpeechBrain log-mel values on the sine fixture", () => {
    const mel = speechBrainLogMel(sineFixture(), 16000);
    const expected = decodeF32(fixture.featsF32LeB64);
    expect(mel.frames).toBe(fixture.frames);
    expect(mel.mels).toBe(fixture.mels);
    expect(maxAbs(mel.data, expected)).toBeLessThan(1e-3);
    for (const point of fixture.points) {
      if (point.db === undefined) continue;
      const got = mel.data[point.frame * mel.mels + point.mel] ?? 0;
      expect(got).toBeCloseTo(point.db, 2);
    }
  });

  it("matches SpeechBrain sentence mean subtraction", () => {
    const normed = speechBrainFbank(sineFixture(), 16000);
    const expected = decodeF32(fixture.meanNormF32LeB64);
    expect(maxAbs(normed.data, expected)).toBeLessThan(1e-3);
    let sum = 0;
    for (let m = 0; m < normed.mels; m += 1) {
      for (let t = 0; t < normed.frames; t += 1) sum += normed.data[t * normed.mels + m] ?? 0;
    }
    expect(Math.abs(sum)).toBeLessThan(1e-2);
  });

  it("subtracts the per-bin mean and leaves the scale unchanged", () => {
    const db = Float32Array.from([1, 2, 3, 4, 5, 6]);
    const out = sentenceMeanNorm(db, 3, 2);
    expect(Array.from(out)).toEqual([-2, -2, 0, 0, 2, 2]);
  });

  it("keeps a 16 kHz buffer and doubles an 8 kHz buffer", () => {
    const pcm = new Float32Array(8000);
    expect(resampleSinc(pcm, 16000, 16000)).toBe(pcm);
    expect(resampleSinc(pcm, 8000, 16000).length).toBe(16000);
  });
});

describe("dftPower", () => {
  it("gives a flat spectrum for an impulse", () => {
    const frame = new Float64Array(400);
    frame[0] = 1;
    const power = dftPower(frame);
    expect(power.length).toBe(201);
    for (let k = 0; k < power.length; k += 1) {
      expect(power[k] ?? 0).toBeCloseTo(1, 6);
    }
  });
});
