import { describe, expect, it } from "vitest";
import { encodeWav, parseWav } from "../../src/audio/wav";
import { CLAUSE_GAP_MS, renderPlaybackWav, SENTENCE_GAP_MS, SPLIT_CROSSFADE_MS } from "../../src/playback-level";
import { splitSpeechChunks, splitSpeechSentences } from "../../src/sentences";

const RATE = 16_000;

function tone(seconds: number, freq = 220): Uint8Array {
  const samples = new Float32Array(Math.round(RATE * seconds));
  for (let i = 0; i < samples.length; i += 1) samples[i] = Math.sin((2 * Math.PI * freq * i) / RATE) * 0.2;
  return encodeWav(samples, RATE);
}

function durationMs(bytes: Uint8Array): number {
  const parsed = parseWav(bytes, { minMs: 1, maxMs: 600_000, minRate: 8000, maxRate: 96000, maxChannels: 1 });
  if (!parsed.ok) throw new Error(parsed.reason);
  return (parsed.wav.samples.length / parsed.wav.sampleRate) * 1000;
}

describe("V3-12 clause-aware chunking", () => {
  it("cuts a long sentence at a clause mark before it cuts at a space", () => {
    const text = "When the team arrived at the old station, the lights were already on and the door was open to everyone";
    const chunks = splitSpeechChunks(text, 60);
    expect(chunks.length).toBeGreaterThan(1);
    expect(chunks[0]!.text.endsWith(",")).toBe(true);
    expect(chunks[0]!.after).toBe("clause");
  });

  it("marks a sentence end as sentence and the last chunk as null", () => {
    const chunks = splitSpeechChunks("First sentence here. Second sentence here.", 200);
    expect(chunks.map((chunk) => chunk.after)).toEqual(["sentence", null]);
  });

  it("marks a forced cut with no punctuation as split", () => {
    const chunks = splitSpeechChunks("alpha beta gamma delta epsilon zeta eta theta iota kappa lambda mu nu xi omicron", 40);
    expect(chunks.slice(0, -1).every((chunk) => chunk.after === "split")).toBe(true);
  });

  it("does not treat a comma inside a number as a clause", () => {
    const chunks = splitSpeechChunks("The total came to 1,250,000 dong and the buyer paid the full amount in cash at the counter today", 60);
    expect(chunks.some((chunk) => chunk.text.includes("1,250,000"))).toBe(true);
  });

  it("keeps the text of splitSpeechSentences unchanged for callers", () => {
    expect(splitSpeechSentences("Hello there. Goodbye.")).toEqual(["Hello there.", "Goodbye."]);
  });
});

describe("V3-12 playback joins by boundary", () => {
  const part = tone(0.6);

  it("uses a 300 ms sentence gap and a 120 ms clause gap", () => {
    expect(SENTENCE_GAP_MS).toBe(300);
    expect(CLAUSE_GAP_MS).toBe(120);
    const oneSentence = durationMs(renderPlaybackWav([part]).bytes);
    const sentence = durationMs(renderPlaybackWav([part, part], ["sentence"]).bytes) - 2 * oneSentence;
    const clause = durationMs(renderPlaybackWav([part, part], ["clause"]).bytes) - 2 * oneSentence;
    expect(Math.abs(sentence - 300)).toBeLessThanOrEqual(1);
    expect(Math.abs(clause - 120)).toBeLessThanOrEqual(1);
  });

  it("joins a forced split with no gap, overlapping by the 10 ms crossfade", () => {
    const oneSentence = durationMs(renderPlaybackWav([part]).bytes);
    const split = durationMs(renderPlaybackWav([part, part], ["split"]).bytes);
    expect(Math.abs(split - (2 * oneSentence - SPLIT_CROSSFADE_MS))).toBeLessThanOrEqual(1);
  });

  it("has no digital silence at a split join", () => {
    const joined = renderPlaybackWav([part, part], ["split"]);
    const parsed = parseWav(joined.bytes, { minMs: 1, maxMs: 600_000, minRate: 8000, maxRate: 96000, maxChannels: 1 });
    if (!parsed.ok) throw new Error(parsed.reason);
    const samples = parsed.wav.samples;
    const mid = Math.round(0.6 * RATE);
    let longestQuiet = 0;
    let run = 0;
    for (let i = mid - RATE / 20; i < mid + RATE / 20; i += 1) {
      if (Math.abs(samples[i] ?? 0) < 1e-4) run += 1;
      else run = 0;
      longestQuiet = Math.max(longestQuiet, run);
    }
    expect(longestQuiet).toBeLessThan(RATE * 0.002);
  });
});
