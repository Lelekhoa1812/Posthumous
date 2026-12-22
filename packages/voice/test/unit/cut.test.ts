import { describe, expect, it } from "vitest";
import { CUT_MAX_MS, CUT_MIN_MS, HELD_OUT_MIN_MS, HELD_OUT_MIN_MS_VI, cutRefusal, heldOutMinMsFor, minCloneSpeechMsFor, needsSubjectChoice, referenceClean, selectCleanCut, subjectRanges, type CutCandidate } from "../../src/cut";
import type { SpeakerVerifier } from "../../src/speaker";

function tone(ms: number, rate: number, hz: number, amp: number, dc = 0): Float32Array {
  const n = Math.round((ms / 1000) * rate);
  const out = new Float32Array(n);
  for (let i = 0; i < n; i += 1) out[i] = dc + amp * Math.sin((2 * Math.PI * hz * i) / rate);
  return out;
}

function clip(id: string, ms: number, rate: number, snrDb: number, clean = true, dc = 0): CutCandidate {
  return {
    id,
    sampleRate: rate,
    snrDb,
    bandLimited: rate < 16_000,
    clean,
    samples: tone(ms, rate, 220, 0.2, dc),
  };
}

/** Named mock. A negative mean marks a window as a different speaker. */
const mockVerifier: SpeakerVerifier = {
  async similarity(_reference, clipBytes) {
    let sum = 0;
    let n = 0;
    for (let i = 44; i + 1 < clipBytes.length; i += 2) {
      const sample = clipBytes[i]! | (clipBytes[i + 1]! << 8);
      const signed = sample > 0x7fff ? sample - 0x10000 : sample;
      sum += signed;
      n += 1;
    }
    return n > 0 && sum / n < 0 ? -1 : 1;
  },
};

describe("selectCleanCut", () => {
  it("caps one long file at 120 seconds", async () => {
    const cut = await selectCleanCut([clip("long", 200_000, 16_000, 20)]);
    expect(cut).not.toBeNull();
    expect(cut!.totalMs).toBe(CUT_MAX_MS);
    expect(cut!.spans[0]).toEqual({ sampleId: "long", startMs: 0, endMs: CUT_MIN_MS });
    expect(cut!.heldOut.some((piece) => piece.startMs === CUT_MIN_MS && piece.endMs === CUT_MIN_MS + HELD_OUT_MIN_MS)).toBe(true);
    expect(cut!.sha256).toMatch(/^[0-9a-f]{64}$/);
    expect(cut!.heldOutMs).toBeGreaterThanOrEqual(HELD_OUT_MIN_MS);
  });

  it("returns null under 60 seconds", async () => {
    expect(await selectCleanCut([clip("short", 50_000, 16_000, 30)])).toBeNull();
  });

  it("prefers wideband audio over a louder phone take", async () => {
    const cut = await selectCleanCut([
      clip("phone", 200_000, 8_000, 40),
      clip("wide", 70_000, 16_000, 8),
    ]);
    expect(cut).not.toBeNull();
    expect(cut!.spans.every((span) => span.sampleId === "wide")).toBe(true);
    expect(cut!.bandLimited).toBe(false);
    expect(cut!.totalMs).toBeGreaterThanOrEqual(CUT_MIN_MS);
    expect(cut!.heldOutMs).toBeGreaterThanOrEqual(HELD_OUT_MIN_MS);
  });

  it("keeps a second clean file as held-out once the cut is long enough", async () => {
    const cut = await selectCleanCut([
      clip("main", 70_000, 16_000, 20),
      clip("aside", 90_000, 16_000, 18),
    ]);
    expect(cut).not.toBeNull();
    expect(cut!.spans.every((span) => span.sampleId === "main")).toBe(true);
    expect(cut!.heldOut.some((piece) => piece.sampleId === "aside")).toBe(true);
    expect(cut!.heldOutMs).toBeGreaterThanOrEqual(HELD_OUT_MIN_MS);
  });

  it("reports a held-out total under the minimum rather than hiding it", async () => {
    const cut = await selectCleanCut([
      clip("main", 70_000, 16_000, 20),
      clip("aside", 25_000, 16_000, 18),
    ]);
    expect(cut).not.toBeNull();
    expect(cut!.heldOutMs).toBeLessThan(HELD_OUT_MIN_MS);
  });

  it("drops windows the mock verifier marks as another speaker", async () => {
    const samples = tone(70_000, 16_000, 220, 0.2, 0.4);
    const bad = tone(10_000, 16_000, 220, 0.05, -0.4);
    const joined = new Float32Array(samples.length + bad.length);
    joined.set(samples, 0);
    joined.set(bad, samples.length);
    const cut = await selectCleanCut(
      [
        {
          id: "mixed",
          sampleRate: 16_000,
          snrDb: 20,
          bandLimited: false,
          clean: true,
          samples: joined,
        },
        clip("aside", 25_000, 16_000, 12, true, 0.4),
      ],
      mockVerifier,
    );
    expect(cut).not.toBeNull();
    expect(cut!.verification).toBe("verified");
    expect(cut!.totalMs).toBeGreaterThanOrEqual(CUT_MIN_MS);
    expect(cut!.totalMs).toBeLessThanOrEqual(CUT_MAX_MS);
    expect(cut!.spans.every((span) => span.endMs <= 70_000 || span.sampleId === "aside")).toBe(true);
    expect(cut!.spans.some((span) => span.sampleId === "aside")).toBe(false);
  });

  it("uses the keeper-chosen speaker and marks the cut unverified", async () => {
    const cut = await selectCleanCut([
      {
        id: "labelled",
        sampleRate: 16_000,
        snrDb: 15,
        bandLimited: false,
        clean: true,
        samples: tone(90_000, 16_000, 180, 0.2),
        speakers: [
          { speaker: "subject", startMs: 0, endMs: 70_000 },
          { speaker: "other", startMs: 70_000, endMs: 90_000 },
        ],
        subjectSpeaker: "subject",
      },
    ]);
    expect(cut).not.toBeNull();
    expect(cut!.verification).toBe("unverified");
    expect(cut!.spans).toEqual([{ sampleId: "labelled", startMs: 0, endMs: CUT_MIN_MS }]);
    expect(cut!.heldOutMs).toBe(10_000);
    expect(cut!.heldOut.every((piece) => piece.endMs <= 70_000)).toBe(true);
  });
});

describe("referenceClean", () => {
  it("lets 16 kHz be the reference when low_sample_rate is the only warning", () => {
    expect(referenceClean("warn", ["low_sample_rate"])).toBe(true);
    expect(referenceClean("accept", [])).toBe(true);
    expect(referenceClean("reject", ["noisy"])).toBe(false);
    expect(referenceClean("warn", ["band_limited"])).toBe(false);
    expect(referenceClean("warn", ["low_sample_rate", "band_limited"])).toBe(false);
    expect(referenceClean("warn", [])).toBe(false);
  });
});

/** Named mock. Same sign of mean as the reference is the same speaker. It reads the reference, unlike mockVerifier. */
const referenceMockVerifier: SpeakerVerifier = {
  async similarity(reference, clipBytes) {
    const sign = (bytes: Uint8Array) => {
      let sum = 0;
      for (let i = 44; i + 1 < bytes.length; i += 2) {
        const sample = bytes[i]! | (bytes[i + 1]! << 8);
        sum += sample > 0x7fff ? sample - 0x10000 : sample;
      }
      return Math.sign(sum);
    };
    return sign(reference[0]!) === sign(clipBytes) ? 1 : -1;
  },
};

function joined(parts: Float32Array[]): Float32Array {
  const out = new Float32Array(parts.reduce((n, part) => n + part.length, 0));
  let at = 0;
  for (const part of parts) {
    out.set(part, at);
    at += part.length;
  }
  return out;
}

describe("subject speaker (critique V3-2)", () => {
  const RATE = 16_000;
  // The cleanest file is an interview: 40 s of the interviewer (negative bias), then 30 s of the person.
  const interview = (subjectSpeaker?: string): CutCandidate => ({
    id: "interview",
    sampleRate: RATE,
    snrDb: 30,
    bandLimited: false,
    clean: true,
    samples: joined([tone(40_000, RATE, 220, 0.05, -0.1), tone(30_000, RATE, 220, 0.05, 0.1)]),
    speakers: [
      { speaker: "spk_0", startMs: 0, endMs: 40_000 },
      { speaker: "spk_1", startMs: 40_000, endMs: 70_000 },
    ],
    ...(subjectSpeaker ? { subjectSpeaker } : {}),
  });
  const home: CutCandidate = { ...clip("home", 80_000, RATE, 10, true, 0.1), samples: tone(80_000, RATE, 220, 0.05, 0.1) };

  it("anchors on the chosen person, not on the cleanest file, so the interviewer never enters the cut", async () => {
    const cut = await selectCleanCut([interview("spk_1"), home], referenceMockVerifier);
    expect(cut).not.toBeNull();
    expect(cut!.verification).toBe("verified");
    for (const span of [...cut!.spans, ...cut!.heldOut].filter((piece) => piece.sampleId === "interview")) {
      expect(span.startMs).toBeGreaterThanOrEqual(40_000);
    }
    expect(cut!.spans.some((span) => span.sampleId === "home")).toBe(true);
  });

  it("leaves out a two-speaker file with no chosen person and says why", async () => {
    expect(subjectRanges(interview())).toBeNull();
    const cut = await selectCleanCut([interview(), home], referenceMockVerifier);
    expect(cut).not.toBeNull();
    expect([...cut!.spans, ...cut!.heldOut].every((span) => span.sampleId === "home")).toBe(true);
    expect(await selectCleanCut([interview()], referenceMockVerifier)).toBeNull();
    expect(cutRefusal([interview()])).toBe("subject_speaker_unchosen");
    expect(cutRefusal([home])).toBeNull();
  });

  it("treats a short stray label as noise in the person's own recording and cuts around it", () => {
    const solo: CutCandidate = {
      ...home,
      speakers: [
        { speaker: "spk_0", startMs: 0, endMs: 50_000 },
        { speaker: "spk_1", startMs: 50_000, endMs: 51_500 },
        { speaker: "spk_0", startMs: 51_500, endMs: 80_000 },
      ],
    };
    expect(needsSubjectChoice(solo.speakers)).toBe(false);
    expect(needsSubjectChoice(interview().speakers)).toBe(true);
    expect(needsSubjectChoice(undefined)).toBe(false);
    expect(subjectRanges(solo)).toEqual([
      { startMs: 0, endMs: 50_000 },
      { startMs: 51_500, endMs: 80_000 },
    ]);
  });
});

describe("language-aware held-out hold", () => {
  it("asks for the longer hold only when Vietnamese will be spoken", () => {
    expect(heldOutMinMsFor(["en"])).toBe(HELD_OUT_MIN_MS);
    expect(heldOutMinMsFor(["vi"])).toBe(HELD_OUT_MIN_MS_VI);
    expect(heldOutMinMsFor(["en", "vi"])).toBe(HELD_OUT_MIN_MS_VI);
    expect(minCloneSpeechMsFor(["vi"])).toBe(CUT_MIN_MS + HELD_OUT_MIN_MS_VI);
  });

  it("sizes the Vietnamese hold so 25 windows of the longest probe line fit, even from short takes", () => {
    // Windows are cut without overlap and each piece drops its remainder (heldOutWindowsOfLength).
    const longestProbeMs = 7_500;
    const windowsFrom = (pieceMs: number, holdMs: number) => Math.floor(holdMs / pieceMs) * Math.floor(pieceMs / longestProbeMs);
    expect(windowsFrom(15_000, HELD_OUT_MIN_MS_VI)).toBeGreaterThanOrEqual(25);
    // The 77 s hold could never reach 25, and 165 s gave 22 in the local test on 15 s takes.
    expect(windowsFrom(15_000, HELD_OUT_MIN_MS)).toBeLessThan(25);
    expect(windowsFrom(15_000, 165_000)).toBeLessThan(25);
  });

  it("holds out the Vietnamese amount from enough clean audio, and reports a shorter hold", async () => {
    const enough = await selectCleanCut([clip("a", 130_000, 16_000, 20), clip("b", 130_000, 16_000, 20)], undefined, {
      heldOutMinMs: HELD_OUT_MIN_MS_VI,
    });
    expect(enough!.heldOutMs).toBeGreaterThanOrEqual(HELD_OUT_MIN_MS_VI);
    const short = await selectCleanCut([clip("a", 130_000, 16_000, 20), clip("b", 60_000, 16_000, 20)], undefined, {
      heldOutMinMs: HELD_OUT_MIN_MS_VI,
    });
    expect(short!.heldOutMs).toBeLessThan(HELD_OUT_MIN_MS_VI);
  });
});
