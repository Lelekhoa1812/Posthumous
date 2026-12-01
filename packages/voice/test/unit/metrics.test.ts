import { describe, expect, it } from "vitest";
import {
  charErrorRate,
  ENROLMENT_SCRIPT,
  normaliseTranscript,
  ROUND_TRIP_PROBES,
  scoreRoundTrip,
  scriptMatches,
  scriptShare,
  toneCoverage,
  toneErrorRate,
  tokenErrorRate,
  VI_TONE_CARRIER_PROBES,
  viToneOfSyllable,
} from "../../src/metrics/index";

describe("normaliseTranscript and token errors", () => {
  it("tokenises English words", () => {
    expect(normaliseTranscript("Hello, world!", "en")).toEqual(["hello", "world"]);
  });

  it("tokenises Vietnamese syllables and treats NFC/NFD the same", () => {
    const nfc = normaliseTranscript("Việt Nam", "vi");
    const nfd = normaliseTranscript("Việt Nam".normalize("NFD"), "vi");
    expect(nfc).toEqual(nfd);
  });

  it("computes exact Levenshtein counts on small examples", () => {
    const r = tokenErrorRate("one two three", "one four three", "en");
    expect(r.refTokens).toBe(3);
    expect(r.errors).toBe(1);
    expect(r.substitutions).toBe(1);
    expect(r.deletions).toBe(0);
    expect(r.insertions).toBe(0);
    expect(r.rate).toBeCloseTo(1 / 3, 5);
  });

  it("flags Vietnamese round-trip failure on tone/syllable drift", () => {
    const ref = "con nhớ ăn cơm nhé";
    const hyp = "con nhận cảm nhé";
    const tok = tokenErrorRate(ref, hyp, "vi");
    expect(tok.errors).toBeGreaterThan(0);
    expect(tok.rate).toBeGreaterThan(0.1);
    const cer = charErrorRate(ref, hyp, "vi");
    expect(cer).toBeGreaterThan(0.05);
    const tone = toneErrorRate(ref, hyp);
    const toneOnly = toneErrorRate("nhớ", "nhỏ");
    expect(toneOnly.toneErrors).toBeGreaterThan(0);
    const score = scoreRoundTrip(ref, hyp, "vi");
    expect(score.pass).toBe(false);
    expect(score.reasons.length).toBeGreaterThan(0);
  });
});

describe("tone and script checks", () => {
  it("maps Vietnamese tone marks", () => {
    expect(viToneOfSyllable("ma")).toBe("ngang");
    expect(viToneOfSyllable("mà")).toBe("huyen");
    expect(viToneOfSyllable("má")).toBe("sac");
    expect(viToneOfSyllable("mả")).toBe("hoi");
    expect(viToneOfSyllable("mã")).toBe("nga");
    expect(viToneOfSyllable("mạ")).toBe("nang");
  });

  it("detects CJK script mismatch", () => {
    const share = scriptShare("你好世界");
    expect(share.cjk).toBeGreaterThan(0.9);
    expect(scriptMatches("你好", "vi")).toBe(false);
    expect(scriptMatches("xin chào", "vi")).toBe(true);
  });

  it("passes a clean English round trip", () => {
    const ref = "The kettle whistles softly on the counter.";
    const score = scoreRoundTrip(ref, ref, "en");
    expect(score.pass).toBe(true);
  });

  it("scores a ruined Vietnamese line as unaligned, and a matching carrier as tone error 0", () => {
    const ruined = toneErrorRate("Ba nói ma cho con.", "By now I might chuck on");
    expect(ruined.aligned).toBe(0);
    expect(ruined.rate).toBe(1);
    const ruinedScore = scoreRoundTrip("Ba nói ma cho con.", "By now I might chuck on", "vi");
    expect(ruinedScore.toneErrorRate).toBe(1);
    expect(ruinedScore.reasons).toContain("tone_unaligned");
    const empty = toneErrorRate("Ba nói ma cho con.", "");
    expect(empty.rate).toBe(1);
    expect(scoreRoundTrip("Ba nói ma cho con.", "", "vi").reasons).toContain("tone_unaligned");
    for (const line of VI_TONE_CARRIER_PROBES.slice(0, 6)) {
      expect(toneErrorRate(line, line).rate).toBe(0);
      expect(scoreRoundTrip(line, line, "vi").reasons).not.toContain("tone_unaligned");
    }
  });
});

describe("probe and enrolment tone coverage", () => {
  for (const lang of ["vi"] as const) {
    it(`covers all six tones at least three times (${lang} probes)`, () => {
      const cov = toneCoverage(ROUND_TRIP_PROBES[lang]);
      for (const count of Object.values(cov)) {
        expect(count).toBeGreaterThanOrEqual(3);
      }
    });
    it(`covers all six tones at least three times (${lang} enrolment)`, () => {
      const texts = ENROLMENT_SCRIPT[lang].map((p) => p.text);
      const cov = toneCoverage(texts);
      for (const count of Object.values(cov)) {
        expect(count).toBeGreaterThanOrEqual(3);
      }
    });
  }
});