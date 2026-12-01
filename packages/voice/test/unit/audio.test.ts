import { describe, expect, it } from "vitest";
import {
  analyseSpeech,
  buildTestWav,
  encodeWav,
  judgeSample,
  parseWav,
  CLONE_THRESHOLDS,
  type SampleMetrics,
} from "../../src/audio/index";

const NO_LIMITS = { minMs: 0, maxMs: 10_000_000 };

function sineBurstWav(
  rate: number,
  durationSec: number,
  opts?: { snrDb?: number; clipped?: boolean; stereo?: boolean; burstPattern?: boolean },
): Uint8Array {
  const n = Math.round(rate * durationSec);
  const samples = new Float32Array(n);
  const freq = 440;
  for (let i = 0; i < n; i += 1) {
    const t = i / rate;
  let active = true;
    if (opts?.burstPattern) {
      const cycle = (t % 1.5) / 1.5;
      active = cycle < 0.6;
    }
    const amp = opts?.clipped ? 1.05 : 0.15;
    const sig = active ? Math.sin(2 * Math.PI * freq * t) * amp : 0;
    samples[i] = sig;
  }

  if (opts?.snrDb !== undefined) {
    const sigPow = samples.reduce((a, x) => a + x * x, 0) / n;
    const noisePow = sigPow / 10 ** (opts.snrDb / 10);
    const noiseAmp = Math.sqrt(noisePow);
    for (let i = 0; i < n; i += 1) {
      const r = Math.sin(i * 12.9898) * noiseAmp;
      samples[i] = (samples[i] ?? 0) + r;
    }
  }

  if (opts?.stereo) {
    return buildTestWav({ samples, sampleRate: rate, channels: 2 });
  }

  return encodeWav(samples, rate);
}

describe("parseWav", () => {
  it("parses mono PCM and round-trips encode", () => {
    const rate = 16000;
    const seconds = 2;
    const samples = new Float32Array(rate * seconds);
    for (let i = 0; i < samples.length; i += 1) {
      samples[i] = Math.sin((2 * Math.PI * 440 * i) / rate) * 0.25;
    }
    const bytes = encodeWav(samples, rate);
    const parsed = parseWav(bytes, NO_LIMITS);
    expect(parsed.ok).toBe(true);
    if (parsed.ok) {
      expect(parsed.wav.sampleRate).toBe(rate);
      expect(parsed.wav.channels).toBe(1);
      expect(parsed.wav.bitsPerSample).toBe(16);
      expect(parsed.wav.frames).toBe(samples.length);
      expect(parsed.wav.samples.length).toBe(samples.length);
    }
  });

  it("rejects bad headers and malformed layouts", () => {
    const junk = parseWav(new Uint8Array([1, 2, 3]), NO_LIMITS);
    expect(junk.ok).toBe(false);
    if (!junk.ok) {
      expect(junk.reason).toBe("not_riff");
    }
    const wave = buildTestWav({});
    const notWave = new Uint8Array(wave);
    notWave[8] = 0x58;
    const badWave = parseWav(notWave, NO_LIMITS);
    expect(badWave.ok).toBe(false);
    if (!badWave.ok) {
      expect(badWave.reason).toBe("not_wave");
    }
    const noFmt = encodeWav(new Float32Array(1600), 16000);
    const shortHeader = parseWav(noFmt.slice(0, 20), NO_LIMITS);
    expect(shortHeader.ok).toBe(false);
    const truncated = parseWav(buildTestWav({ truncateAt: 30 }), NO_LIMITS);
    expect(truncated.ok).toBe(false);
    if (!truncated.ok) {
      expect(truncated.reason).toBe("truncated");
    }
  });

  it("accepts extensible PCM, LIST, odd pad, stereo, 8kHz", () => {
    const ext = buildTestWav({ extensible: true, sampleRate: 16000 });
    expect(parseWav(ext, NO_LIMITS).ok).toBe(true);
    const list = buildTestWav({ listChunk: true });
    expect(parseWav(list, NO_LIMITS).ok).toBe(true);
    const odd = buildTestWav({ oddSizedChunkBeforeData: true });
    expect(parseWav(odd, NO_LIMITS).ok).toBe(true);
    const s8 = buildTestWav({ sampleRate: 8000 });
    expect(parseWav(s8, NO_LIMITS).ok).toBe(true);
    const stereo = buildTestWav({ channels: 2, sampleRate: 16000, samples: new Float32Array(3200) });
    expect(parseWav(stereo, NO_LIMITS).ok).toBe(true);
  });

  it("handles streamed data size and huge RIFF size safely", () => {
    const wav = buildTestWav({ dataSizeOverride: 0xffff_ffff });
    const parsed = parseWav(wav, NO_LIMITS);
    expect(parsed.ok).toBe(true);
    const huge = buildTestWav({ riffSizeOverride: 0xffff_ffff });
    expect(parseWav(huge, NO_LIMITS).ok).toBe(true);
  });

  it("enforces duration limits", () => {
    const short = encodeWav(new Float32Array(8000), 16000);
    const shortParsed = parseWav(short);
    expect(shortParsed.ok).toBe(false);
    if (!shortParsed.ok) {
      expect(shortParsed.reason).toBe("too_short");
    }
  });
});

describe("analyseSpeech and judgeSample", () => {
  it("estimates SNR within tolerance", () => {
    for (const target of [10, 20, 30]) {
      const bytes = sineBurstWav(16000, 5, { snrDb: target, burstPattern: true });
      const parsed = parseWav(bytes, NO_LIMITS);
      expect(parsed.ok).toBe(true);
      if (!parsed.ok) {
        return;
      }
      const m = analyseSpeech(parsed.wav);
      expect(m.snrDb).toBeGreaterThanOrEqual(target - 8);
      expect(m.snrDb).toBeLessThanOrEqual(target + 8);
    }
  });

  it("detects clipping and quiet speech verdicts", () => {
    const clipped = sineBurstWav(16000, 3, { clipped: true, burstPattern: true });
    const p1 = parseWav(clipped, NO_LIMITS);
    expect(p1.ok).toBe(true);
    if (!p1.ok) {
      return;
    }
    const mc = analyseSpeech(p1.wav);
    expect(mc.clipRatio).toBeGreaterThan(0.01);
    expect(judgeSample(mc, "clone").verdict).toBe("reject");

    const longSpeech = sineBurstWav(22050, 20, { snrDb: 30 });
    const p2 = parseWav(longSpeech, NO_LIMITS);
    expect(p2.ok).toBe(true);
    if (!p2.ok) {
      return;
    }
    const mg = analyseSpeech(p2.wav);
    expect(mg.activeSpeechMs).toBeGreaterThan(CLONE_THRESHOLDS.minActiveSpeechMsAccept);
    expect(judgeSample(mg, "clone").verdict).toBe("accept");
  });

  it("accepts phone-band audio with a band-limited flag and still rejects a lower rate", () => {
    const base: SampleMetrics = {
      durationMs: 20000,
      activeSpeechMs: 15000,
      speechRatio: 0.8,
      rmsDbfs: -20,
      peakDbfs: -6,
      clipRatio: 0,
      dcOffset: 0,
      snrDb: 30,
      longestSilenceMs: 200,
      sampleRate: 8000,
    };
    expect(judgeSample(base, "clone")).toEqual({ verdict: "warn", reasons: ["band_limited"] });
    expect(judgeSample({ ...base, sampleRate: 7000 }, "clone").verdict).toBe("reject");
    expect(judgeSample({ ...base, sampleRate: 7000 }, "clone").reasons).toContain("low_sample_rate");
    expect(judgeSample({ ...base, sampleRate: 16000 }, "clone").reasons).toEqual(["low_sample_rate"]);
    expect(judgeSample({ ...base, sampleRate: 24000 }, "clone")).toEqual({ verdict: "accept", reasons: [] });
  });

  it("STT path stays lenient on short clips", () => {
    const bytes = sineBurstWav(16000, 1, { snrDb: 20 });
    const parsed = parseWav(bytes, NO_LIMITS);
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) {
      return;
    }
    const m = analyseSpeech(parsed.wav);
    expect(judgeSample(m, "stt").verdict).toBe("accept");
  });
});