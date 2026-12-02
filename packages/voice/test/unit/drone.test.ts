import { describe, expect, it } from "vitest";
import { analyseSpeech, droneBed, judgeSample } from "../../src/audio/analyse";
import { encodeWav, parseWav, type WavInfo } from "../../src/audio/wav";

const RATE = 16_000;

function asWav(samples: Float32Array): WavInfo {
  const parsed = parseWav(encodeWav(samples, RATE), { minMs: 200, maxMs: 60 * 60 * 1000, minRate: 8000, maxRate: 96000, maxChannels: 1 });
  if (!parsed.ok) throw new Error(parsed.reason);
  return parsed.wav;
}

/** Voiced syllables (harmonic complex at 180 Hz) with pauses between them. Deterministic. */
function speechWithPauses(seconds: number): Float32Array {
  const samples = new Float32Array(Math.round(RATE * seconds));
  let seed = 11;
  const hiss = () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return (seed / 4294967296 - 0.5) * 2e-4;
  };
  const period = RATE * 0.65;
  for (let i = 0; i < samples.length; i += 1) {
    const phase = i % period;
    const voiced = phase < RATE * 0.4;
    const env = voiced ? Math.sin((Math.PI * phase) / (RATE * 0.4)) : 0;
    let v = 0;
    if (voiced) {
      for (const h of [1, 2, 3, 4, 5]) v += Math.sin((2 * Math.PI * 180 * h * i) / RATE) / h;
      v *= 0.12 * env;
    }
    samples[i] = v + hiss();
  }
  return samples;
}

function addDrone(samples: Float32Array, freq: number, amplitude: number): Float32Array {
  const out = new Float32Array(samples.length);
  for (let i = 0; i < samples.length; i += 1) out[i] = (samples[i] ?? 0) + Math.sin((2 * Math.PI * freq * i) / RATE) * amplitude;
  return out;
}

describe("V3-18 drone bed rejection", () => {
  it("rejects speech with a 110 Hz drone that holds through the pauses, as noisy", () => {
    const clean = speechWithPauses(8);
    const withDrone = addDrone(clean, 110, 0.05);
    const cleanMetrics = analyseSpeech(asWav(clean));
    const droneMetrics = analyseSpeech(asWav(withDrone));
    expect(droneMetrics.snrDb).toBeLessThan(cleanMetrics.snrDb);
    expect(judgeSample(droneMetrics, "clone").reasons).toContain("noisy");
  });

  it("does not reject the same speech without the drone", () => {
    const clean = speechWithPauses(8);
    const metrics = analyseSpeech(asWav(clean));
    expect(judgeSample(metrics, "clone").reasons).not.toContain("noisy");
  });

  it("does not take a steady-pitched voice's own fundamental for a drone (Borman, 100 Hz, few pauses)", () => {
    const samples = new Float32Array(RATE * 8);
    for (let i = 0; i < samples.length; i += 1) {
      // Level swings about 5x between phrases, never silent, with a slow 100 ± 3 Hz pitch.
      const env = 0.2 + 0.8 * Math.abs(Math.sin((Math.PI * i) / (RATE * 1.3)));
      // Pitch rises with loudness and wanders, as real speech does.
      const f0 = 96 + 10 * env + 4 * Math.sin((2 * Math.PI * i) / (RATE * 0.37));
      let v = 0;
      for (const h of [1, 2, 3, 4]) v += Math.sin((2 * Math.PI * f0 * h * i) / RATE) / h;
      samples[i] = 0.1 * env * v;
    }
    expect(droneBed(samples, RATE)).toBe(false);
  });
});
