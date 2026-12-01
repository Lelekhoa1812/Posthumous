import { existsSync, readFileSync, readdirSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { beforeAll, describe, expect, it } from "vitest";
import { analyseSpeech, encodeWav, judgeSample, parseWav, type WavInfo } from "../../src/audio/index";
import { speakerWavFromProbe } from "../../src/audio/probe-wav";
import { HELD_OUT_MIN_MS, MIN_SAMPLE_SPEECH_MS, referenceClean, selectCleanCut, type CutCandidate } from "../../src/cut";
import { measureLoudness } from "../../src/loudness";
import { renderPlaybackWav } from "../../src/playback-level";
import { evaluateClone } from "../../src/quality";
import { decideSpeakerCriterion, GENUINE_FLOOR_MIN_WINDOWS } from "../../src/speaker";
import { heldOutWindowWavs, scoreGenuineHeldOutCloud } from "../../src/speaker-cloud";
import { loadEcapaSpeakerVerifier, type EcapaSpeakerVerifier } from "../../src/speaker-onnx";
import type { Transcriber } from "../../src/stt";
import type { Synthesiser } from "../../src/tts";

const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../../..");
const DATA = path.join(REPO, "scripts/voice-bench/.data");
const CACHE = process.env.VOICE_CRITIC_CACHE ?? "/tmp/posthumous-voice-critic";
const ONNX = path.join(DATA, "ecapa/ecapa-tdnn.onnx");
// Local bench audio and the critic cache are gitignored. Without them this file skips.
const HAS_BENCH =
  existsSync(path.join(DATA, "clips/train")) && existsSync(path.join(DATA, "clips/heldout")) && existsSync(ONNX) && existsSync(CACHE);
const benchDescribe = HAS_BENCH ? describe : describe.skip;
const LIMITS = { minMs: 200, maxMs: 60 * 60 * 1000, minRate: 8000, maxRate: 96000, maxChannels: 1 as const };

const FLOOR_KS = [3, 4, 5, 6, 8, 10, 12, 14, 16];

function floorSpreads(scores: number[]): Record<number, number> {
  const draws = 2000;
  const out: Record<number, number> = {};
  for (const k of FLOOR_KS) {
    if (k > scores.length) continue;
    let state = 0x9e3779b9;
    const next = () => {
      state = Math.imul(state ^ (state >>> 16), 0x7feb352d);
      state = Math.imul(state ^ (state >>> 15), 0x846ca68b);
      state ^= state >>> 16;
      return (state >>> 0) / 4294967296;
    };
    const floors: number[] = [];
    for (let draw = 0; draw < draws; draw += 1) {
      const bag = scores.slice();
      for (let index = 0; index < k; index += 1) {
        const swap = index + Math.floor(next() * (bag.length - index));
        const held = bag[index] ?? 0;
        bag[index] = bag[swap] ?? 0;
        bag[swap] = held;
      }
      floors.push(Math.min(...bag.slice(0, k)));
    }
    floors.sort((left, right) => left - right);
    const at = (q: number) => {
      const index = (floors.length - 1) * q;
      const lo = Math.floor(index);
      const hi = Math.ceil(index);
      const low = floors[lo] ?? 0;
      const high = floors[hi] ?? 0;
      return low + (high - low) * (index - lo);
    };
    out[k] = at(0.95) - at(0.05);
  }
  return out;
}

function wavFiles(dir: string): string[] {
  return readdirSync(dir)
    .filter((name) => name.endsWith(".wav") && !name.includes("48k") && !name.includes("16k"))
    .sort()
    .map((name) => path.join(dir, name));
}

function loadWav(file: string): WavInfo {
  const parsed = parseWav(new Uint8Array(readFileSync(file)), LIMITS);
  if (!parsed.ok) throw new Error(`${path.basename(file)} ${parsed.reason}`);
  return parsed.wav;
}

function asWav(samples: Float32Array, sampleRate: number): WavInfo {
  return {
    samples,
    sampleRate,
    channels: 1,
    bitsPerSample: 16,
    frames: samples.length,
    durationMs: (samples.length / sampleRate) * 1000,
  };
}

function sliceWav(wav: WavInfo, startMs: number, durMs: number): WavInfo {
  const a = Math.max(0, Math.round((startMs / 1000) * wav.sampleRate));
  const b = Math.min(wav.samples.length, a + Math.round((durMs / 1000) * wav.sampleRate));
  return asWav(wav.samples.slice(a, b), wav.sampleRate);
}

function concat(wavs: readonly WavInfo[]): WavInfo {
  const rate = wavs[0]?.sampleRate ?? 0;
  const n = wavs.reduce((sum, wav) => sum + wav.samples.length, 0);
  const samples = new Float32Array(n);
  let offset = 0;
  for (const wav of wavs) {
    if (wav.sampleRate !== rate) throw new Error("sample rate mismatch");
    samples.set(wav.samples, offset);
    offset += wav.samples.length;
  }
  return asWav(samples, rate);
}

function resampleLinear(input: Float32Array, fromRate: number, toRate: number): Float32Array {
  if (fromRate === toRate) return input;
  const n = Math.max(1, Math.round((input.length * toRate) / fromRate));
  const out = new Float32Array(n);
  const last = input.length - 1;
  for (let i = 0; i < n; i += 1) {
    const x = (i * fromRate) / toRate;
    const i0 = Math.min(last, Math.floor(x));
    const i1 = Math.min(last, i0 + 1);
    const t = x - i0;
    out[i] = (input[i0] ?? 0) + ((input[i1] ?? 0) - (input[i0] ?? 0)) * t;
  }
  return out;
}

/** The critic's four-note bed. Gain 0.20 is the acceptance mix. */
function addMusic(samples: Float32Array, rate: number, gain: number): Float32Array {
  const freqs = [196, 247, 294, 392];
  const out = new Float32Array(samples.length);
  for (let i = 0; i < samples.length; i += 1) {
    let chord = 0;
    for (const freq of freqs) chord += Math.sin((2 * Math.PI * freq * i) / rate);
    chord /= freqs.length;
    const y = (samples[i] ?? 0) + chord * gain;
    out[i] = Math.max(-1, Math.min(1, y));
  }
  return out;
}

function durationMs(bytes: Uint8Array): number {
  const parsed = parseWav(bytes, { minMs: 50, maxMs: 180_000, minRate: 8000, maxRate: 96000 });
  if (!parsed.ok) throw new Error(parsed.reason);
  return parsed.wav.durationMs;
}

function overlaps(startMs: number, endMs: number, from: number, to: number): boolean {
  return startMs < to && endMs > from;
}

function loadClean48k(): WavInfo {
  const dir = path.join(DATA, "clips/train");
  const files = readdirSync(dir)
    .filter((name) => name.endsWith("-48k.wav"))
    .sort();
  const wavs: WavInfo[] = [];
  let ms = 0;
  for (const name of files) {
    wavs.push(loadWav(path.join(dir, name)));
    ms += wavs[wavs.length - 1]?.durationMs ?? 0;
    if (ms >= 20_000) break;
  }
  return sliceWav(concat(wavs), 0, 20_000);
}

const train = HAS_BENCH ? wavFiles(path.join(DATA, "clips/train")).map(loadWav) : [];
const joined = HAS_BENCH ? concat(train) : asWav(new Float32Array(0), 16_000);
const heldoutFiles = HAS_BENCH
  ? wavFiles(path.join(DATA, "clips/heldout")).filter((file) => path.basename(file).startsWith("heldout-"))
  : [];

benchDescribe("music bed and 16 kHz reference", () => {
  it("rejects the 48 kHz gain-0.20 mix and still accepts a clean 48 kHz clip", () => {
    const speech12 = sliceWav(joined, 0, 12_000);
    const mixed = asWav(resampleLinear(addMusic(speech12.samples, speech12.sampleRate, 0.2), speech12.sampleRate, 48_000), 48_000);
    const musicMetrics = analyseSpeech(mixed);
    const music = judgeSample(musicMetrics, "clone");
    expect(music.verdict, JSON.stringify(music)).toBe("reject");
    expect(music.reasons).toContain("noisy");
    expect(musicMetrics.snrDb).toBeLessThan(12);

    const clean20 = resampleLinear(sliceWav(joined, 0, 20_000).samples, joined.sampleRate, 48_000);
    const cleanMetrics = analyseSpeech(asWav(clean20, 48_000));
    const clean = judgeSample(cleanMetrics, "clone");
    expect(clean.verdict, JSON.stringify(clean)).toBe("accept");
    const studioMetrics = analyseSpeech(loadClean48k());
    const studio = judgeSample(studioMetrics, "clone");
    expect(studio.verdict, JSON.stringify(studio)).toBe("accept");

    const long = sliceWav(joined, 0, 90_000);
    const candidates: CutCandidate[] = [
      {
        id: "clean",
        sampleRate: long.sampleRate,
        snrDb: 30,
        bandLimited: false,
        clean: true,
        samples: long.samples,
      },
      {
        id: "music",
        sampleRate: 48_000,
        snrDb: musicMetrics.snrDb,
        bandLimited: false,
        clean: referenceClean(music.verdict, music.reasons),
        samples: mixed.samples,
      },
    ];
    return selectCleanCut(candidates).then((cut) => {
      expect(cut).not.toBeNull();
      expect(cut!.spans.some((span) => span.sampleId === "music")).toBe(false);
      expect(cut!.heldOut.some((piece) => piece.sampleId === "music")).toBe(false);
    });
  });

  it("holds 20 s out of one 90 s 16 kHz file and of the 22 clips", async () => {
    const one90 = sliceWav(joined, 0, 90_000);
    expect(one90.sampleRate).toBe(16_000);
    const one90Metrics = analyseSpeech(one90);
    const judged = judgeSample(one90Metrics, "clone");
    const cut = await selectCleanCut([
      {
        id: "one-90",
        sampleRate: one90.sampleRate,
        snrDb: one90Metrics.snrDb,
        bandLimited: false,
        clean: referenceClean(judged.verdict, judged.reasons),
        samples: one90.samples,
      },
    ]);
    expect(cut, JSON.stringify(judged)).not.toBeNull();
    expect(cut!.heldOutMs).toBeGreaterThanOrEqual(HELD_OUT_MIN_MS);
    expect(cut!.totalMs).toBeGreaterThanOrEqual(60_000);
    expect(cut!.totalMs).toBeLessThanOrEqual(70_000);

    const notes = train.map((wav, index) => {
      const metrics = analyseSpeech(wav);
      const judged = judgeSample(metrics, "clone");
      return {
        id: `train-${index}`,
        activeMs: metrics.activeSpeechMs,
        verdict: judged.verdict,
        reasons: judged.reasons,
        clean: referenceClean(judged.verdict, judged.reasons),
        metrics,
        wav,
      };
    });
    const blockedForLength = notes.filter(
      (note) => note.activeMs >= MIN_SAMPLE_SPEECH_MS && note.verdict === "reject" && note.reasons.includes("too_little_speech"),
    );
    expect(blockedForLength).toEqual([]);
    const offered: CutCandidate[] = notes.map((note) => ({
      id: note.id,
      sampleRate: note.wav.sampleRate,
      snrDb: note.metrics.snrDb,
      bandLimited: false,
      clean: note.clean,
      samples: note.wav.samples,
    }));
    const many = await selectCleanCut(offered);
    const accepted = notes.filter((note) => note.verdict !== "reject");
    const acceptedMs = Math.round(accepted.reduce((sum, note) => sum + note.activeMs, 0));
    const cleanMs = Math.round(accepted.filter((note) => note.clean).reduce((sum, note) => sum + note.activeMs, 0));
    const windows = many ? heldOutWindowWavs(many.heldOut.map((piece) => encodeWav(piece.samples, piece.sampleRate))) : [];
    expect(notes.filter((note) => note.verdict === "reject")).toEqual([]);
    expect(acceptedMs).toBe(84_930);
    expect(cleanMs).toBe(51_100);
    expect(many?.totalMs ?? 0).toBe(60_000);
    expect(many?.heldOutMs ?? 0).toBe(7_700);
    expect(windows.length).toBe(2);
  });
});

benchDescribe("playback level", () => {
  it("puts 250 ms between the warm sentences and lands both lines on -16 LUFS", () => {
    const before = readFileSync(path.join(DATA, "clips/train/train-01.wav"));
    const oneShot = new Uint8Array(readFileSync(path.join(CACHE, "en-warm-wav.wav")));
    const joinedWav = renderPlaybackWav([
      new Uint8Array(readFileSync(path.join(CACHE, "en-warm-part-1.wav"))),
      new Uint8Array(readFileSync(path.join(CACHE, "en-warm-part-2.wav"))),
    ]);
    const one = renderPlaybackWav([oneShot]);
    const question = renderPlaybackWav([new Uint8Array(readFileSync(path.join(CACHE, "en-question-wav.wav")))]);
    const gapMs = durationMs(joinedWav.bytes) - durationMs(one.bytes);
    expect(gapMs).toBeGreaterThanOrEqual(250);
    for (const line of [joinedWav, question]) {
      expect(line.after.integratedLufs).toBeGreaterThanOrEqual(-16.5);
      expect(line.after.integratedLufs).toBeLessThanOrEqual(-15.5);
    }
    expect(readFileSync(path.join(DATA, "clips/train/train-01.wav")).equals(before)).toBe(true);
    expect(measureLoudness(loadWav(path.join(DATA, "clips/train/train-01.wav")).samples, 16_000).integratedLufs).toBeLessThan(-25);
  });
});

benchDescribe("speaker gate on the cached Borman line", () => {
  let verifier: EcapaSpeakerVerifier;

  beforeAll(async () => {
    verifier = await loadEcapaSpeakerVerifier({ path: ONNX });
  }, 60_000);

  it("scores the decoded warm line within 0.02 of 0.643 and does not delete the replica", async () => {
    const mp3 = new Uint8Array(readFileSync(path.join(CACHE, "en-gate-mp3.mp3")));
    const wav = speakerWavFromProbe(mp3);
    expect(wav).not.toBeNull();
    expect(wav![0]).toBe(0x52);
    expect(String.fromCharCode(wav![0] ?? 0, wav![1] ?? 0, wav![2] ?? 0, wav![3] ?? 0)).toBe("RIFF");
    const refs = heldoutFiles.map((file) => new Uint8Array(readFileSync(file)));
    const cosine = await verifier.similarity(refs, wav!);
    expect(Math.abs(cosine - 0.643)).toBeLessThanOrEqual(0.02);

    let deleted = false;
    const tts: Synthesiser = {
      async speak() {
        return { bytes: mp3, mime: "audio/mpeg" };
      },
    };
    const stt: Transcriber = {
      async transcribe() {
        return {
          text: "I warm the milk, brew tea, and slice bread while the kitchen light turns gold.",
          language: "en",
          languageProbability: 1,
          words: [],
          provider: "elevenlabs",
          keyFp: "0123456789ab",
        };
      },
      async realtimeToken() {
        throw new Error("unused");
      },
    };
    try {
      const result = await evaluateClone(tts, stt, { provider: "fish_audio", keyFp: "0123456789ab", voiceId: "voice" }, "en", {
        probes: 1,
        speaker: verifier,
        referenceAudio: refs,
      });
      expect(result.speakerCriterion).toBe("not_measured");
      expect(result.speakerReason).toBe("too_few_windows");
      expect(result.pass).toBe(true);
    } catch (error) {
      deleted = true;
      const message = error instanceof Error ? error.message : "";
      expect(message).not.toContain("not_riff");
      throw error;
    }
    expect(deleted).toBe(false);
  }, 180_000);

  it("leaves the 90 s file not_measured until enough held-out recordings exist", async () => {
    const one90 = sliceWav(joined, 0, 90_000);
    const one90Metrics = analyseSpeech(one90);
    const judged = judgeSample(one90Metrics, "clone");
    const cut = await selectCleanCut([
      {
        id: "one-90",
        sampleRate: one90.sampleRate,
        snrDb: one90Metrics.snrDb,
        bandLimited: false,
        clean: referenceClean(judged.verdict, judged.reasons),
        samples: one90.samples,
      },
    ]);
    expect(cut).not.toBeNull();
    expect(cut!.heldOutMs).toBeGreaterThanOrEqual(20_000);
    const refs = cut!.heldOut.map((piece) => encodeWav(piece.samples, piece.sampleRate));
    const probe = encodeWav(cut!.samples.subarray(0, cut!.sampleRate * 3), cut!.sampleRate);
    const score = await verifier.similarity(refs, probe);
    const cloud = await scoreGenuineHeldOutCloud(verifier, refs);
    const decision = decideSpeakerCriterion({ perLineScores: [score], genuineHeldOutCloud: cloud });
    expect(cloud.length).toBe(refs.length);
    expect(decision.windowCount).toBe(cloud.length);
    expect(decision.reason).toBe("too_few_windows");
    expect(decision.speakerCriterion).toBe("not_measured");
    expect(Number.isFinite(score)).toBe(true);
  }, 180_000);

  it("fails the cached Fish clone against the person's own floor", async () => {
    const refs = heldoutFiles.map((file) => new Uint8Array(readFileSync(file)));
    const windows = heldOutWindowWavs(refs);
    const cloud = await scoreGenuineHeldOutCloud(verifier, refs);
    expect(cloud.length).toBe(windows.length);
    expect(await verifier.similarity(refs, windows[0]!)).toBe(cloud[0]);
    const spreads = floorSpreads(cloud);
    const chosen = FLOOR_KS.find((k) => (spreads[k] ?? 1) < 0.05);
    expect(chosen, JSON.stringify(spreads)).toBe(GENUINE_FLOOR_MIN_WINDOWS);
    expect(Math.min(...cloud)).toBeGreaterThanOrEqual(0.74);
    expect(Math.min(...cloud)).toBeLessThanOrEqual(0.76);
    const names = [
      "vi-tone-1.wav",
      "vi-tone-2.wav",
      "vi-tone-3.wav",
      "vi-tone-4.wav",
      "vi-tone-5.wav",
      "vi-tone-6.wav",
      "en-warm-wav.wav",
      "en-question-wav.wav",
      "en-extra-1.wav",
    ];
    const scores: number[] = [];
    for (const name of names) {
      const file = path.join(CACHE, name);
      expect(existsSync(file), name).toBe(true);
      scores.push(await verifier.similarity(refs, new Uint8Array(readFileSync(file))));
    }
    const decision = decideSpeakerCriterion({ perLineScores: scores, genuineHeldOutCloud: cloud });
    expect(decision.speakerCriterion, JSON.stringify({ floor: decision.floor, lowest: decision.speakerSimilarity, spreads })).toBe("fail");
    expect(typeof decision.speakerSimilarity).toBe("number");
    expect(decision.floor).not.toBeNull();
    expect(decision.speakerSimilarity as number).toBeLessThan(decision.floor!);
  }, 180_000);

  it("keeps the spliced interviewer span out of the cut and the reference", async () => {
    const interviewer = loadWav(path.join(DATA, "clips/interviewer/interviewer-01.wav"));
    const head = sliceWav(joined, 0, 30_000);
    const tail = sliceWav(joined, 30_000, 40_000);
    const samples = new Float32Array(head.samples.length + interviewer.samples.length + tail.samples.length);
    samples.set(head.samples, 0);
    samples.set(interviewer.samples, head.samples.length);
    samples.set(tail.samples, head.samples.length + interviewer.samples.length);
    const splice = asWav(samples, head.sampleRate);
    const interviewerStart = 30_000;
    const interviewerEnd = interviewerStart + interviewer.durationMs;
    const cut = await selectCleanCut(
      [
        {
          id: "splice",
          sampleRate: splice.sampleRate,
          snrDb: 20,
          bandLimited: false,
          clean: true,
          samples: splice.samples,
        },
      ],
      verifier,
    );
    expect(cut).not.toBeNull();
    const interiorFrom = interviewerStart + 200;
    const interiorTo = interviewerEnd - 200;
    for (const span of cut!.spans) {
      expect(overlaps(span.startMs, span.endMs, interiorFrom, interiorTo)).toBe(false);
    }
    for (const piece of cut!.heldOut) {
      expect(overlaps(piece.startMs, piece.endMs, interiorFrom, interiorTo)).toBe(false);
    }
    const refs = heldoutFiles.map((file) => new Uint8Array(readFileSync(file)));
    for (const piece of cut!.heldOut) {
      const score = await verifier.similarity(refs, encodeWav(piece.samples, piece.sampleRate));
      expect(score).toBeGreaterThan(0.2);
    }
  }, 180_000);
});
