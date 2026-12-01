import { describe, expect, it } from "vitest";
import { encodeWav } from "../../src/audio/wav";
import { l2normalize, scoreSubjectWindows } from "../../src/speaker-onnx";

function tone(seconds: number, amplitude: number): Float32Array {
  const samples = new Float32Array(Math.round(16000 * seconds));
  samples.fill(amplitude);
  return samples;
}

describe("scoreSubjectWindows", () => {
  it("slides 2 s windows with a 1 s hop and marks windows under 0.25", async () => {
    const samples = new Float32Array(16000 * 4);
    samples.set(tone(2, 1), 0);
    const wav = encodeWav(samples, 16000);
    const centroid = l2normalize([1, 0]);
    const calls: number[] = [];
    const scores = await scoreSubjectWindows(wav, centroid, async (window) => {
      calls.push(window.length);
      let sum = 0;
      for (let i = 0; i < window.length; i += 1) sum += window[i] ?? 0;
      const mean = sum / window.length;
      return mean > 0.6 ? l2normalize([1, 0]) : l2normalize([0, 1]);
    });
    expect(calls).toEqual([32000, 32000, 32000]);
    expect(scores.map((row) => row.startSec)).toEqual([0, 1, 2]);
    expect(scores[0]?.pass).toBe(true);
    expect(scores[0]?.cosine).toBeCloseTo(1, 6);
    expect(scores[1]?.pass).toBe(false);
    expect(scores[1]?.cosine).toBeCloseTo(0, 6);
    expect(scores[2]?.pass).toBe(false);
    expect(scores.filter((row) => row.pass).map((row) => row.index)).toEqual([0]);
  });

  it("returns no windows when the file is shorter than 2 s", async () => {
    const wav = encodeWav(tone(1, 0.2), 16000);
    const scores = await scoreSubjectWindows(wav, l2normalize([1, 0]), async () => l2normalize([1, 0]));
    expect(scores).toEqual([]);
  });
});
