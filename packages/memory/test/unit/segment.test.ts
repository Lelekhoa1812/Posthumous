import { describe, expect, it } from "vitest";
import { estimateTokens, segmentText, SEGMENT_MAX_TOKENS, TRANSCRIPT_MAX_TOKENS } from "../../src/segment";
import { assertStoryText } from "../../src/text";

function expectSpans(text: string): void {
  const segments = segmentText(text);
  let previous = 0;
  expect(segments.length).toBeGreaterThan(0);
  for (const segment of segments) {
    expect(text.slice(segment.charStart, segment.charEnd)).toBe(segment.nativeText);
    expect(segment.charStart).toBeGreaterThanOrEqual(previous);
    expect(segment.charEnd).toBeGreaterThan(segment.charStart);
    expect(estimateTokens(segment.nativeText)).toBeLessThanOrEqual(600);
    expect(segment.nativeText).toBe(text.slice(segment.charStart, segment.charEnd));
    previous = segment.charEnd;
  }
}

describe("segmentText", () => {
  it("keeps exact offsets for English, Vietnamese and mixed text", () => {
    const english = "Footscray, 1 August 2004\n\nDear Bích,\n\nI did not go back to Huế in 2004. Friends asked, and the answer is no.\n\nMai and I are not twins.";
    const vietnamese = "Hà Nội, ngày 2 tháng 7 năm 2006\n\nChị Bích,\n\nTháng bảy năm 2006 tôi có về Huế. Tôi không nhớ ngày. Cà phê buổi sáng rất ngon.";
    const mixed = "I still say cà phê when I write home.\n\nThe lemon tree is in the yard. Mẹ watered it.";
    for (const text of [english, vietnamese, mixed]) {
      expectSpans(text);
      const joined = segmentText(text).map((segment) => segment.nativeText).join("");
      expect(joined).toContain("Huế".includes("ế") ? text.includes("Huế") ? "Huế" : "cà phê" : "cà");
      if (text.includes("Huế")) expect(joined).toContain("Huế");
      if (text.includes("cà phê")) expect(joined).toContain("cà phê");
    }
  });

  it("does not rewrite diacritics or split an emoji", () => {
    const text = "We kept the 🍋 tree in the yard. Cà phê followed.";
    const segments = segmentText(text);
    expect(segments.map((segment) => segment.nativeText).join("")).toContain("🍋");
    expect(segments.map((segment) => segment.nativeText).join("")).toContain("Cà phê");
    expectSpans(text);
    const word = `${"a".repeat(1799)}🍋${"b".repeat(2000)}`;
    const split = segmentText(word);
    for (const segment of split) {
      expect(segment.nativeText).not.toMatch(/[\uD800-\uDBFF]$/u);
      expect(segment.nativeText).not.toMatch(/^[\uDC00-\uDFFF]/u);
      expect(word.slice(segment.charStart, segment.charEnd)).toBe(segment.nativeText);
    }
  });

  it("splits a long paragraph and merges a tiny fragment", () => {
    const long = Array.from({ length: 2000 }, (_, index) => `word${index}`).join(" ");
    const segments = segmentText(long);
    expect(segments.length).toBeGreaterThan(1);
    expectSpans(long);
    const tiny = "Hi.\n\nI am writing a longer note about the garden, the lemon tree, and the Sunday watering in Footscray.";
    const merged = segmentText(tiny);
    expect(merged.length).toBe(1);
    expect(tiny.slice(merged[0]!.charStart, merged[0]!.charEnd)).toBe(merged[0]!.nativeText);
    expect(merged[0]!.nativeText).toContain("Hi.");
  });

  it("turns speaker lines and scribe words into utterances", () => {
    const lines = "Mai: I did not go back to Huế.\nLan: You stayed in Footscray.\n";
    const spoken = segmentText(lines, { mode: "transcript" });
    expect(spoken).toHaveLength(2);
    expect(spoken[0]).toMatchObject({ kind: "UTTERANCE", speakerLabel: "Mai" });
    expect(spoken[1]).toMatchObject({ kind: "UTTERANCE", speakerLabel: "Lan" });
    expect(spoken[0]!.nativeText).toBe("I did not go back to Huế.");
    expect(lines.slice(spoken[0]!.charStart, spoken[0]!.charEnd)).toBe(spoken[0]!.nativeText);
    expect(spoken[0]!.nativeText.startsWith("Mai:")).toBe(false);

    const text = "Hello there. I am fine.";
    const withTimes = segmentText(text, {
      scribeWords: [
        { text: "Hello", speakerLabel: "Mai", startMs: 0, endMs: 400 },
        { text: "there.", speakerLabel: "Mai", startMs: 400, endMs: 800 },
        { text: "I", speakerLabel: "Lan", startMs: 1200, endMs: 1400 },
        { text: "am", speakerLabel: "Lan", startMs: 1400, endMs: 1600 },
        { text: "fine.", speakerLabel: "Lan", startMs: 1600, endMs: 2000 },
      ],
    });
    expect(withTimes).toHaveLength(2);
    expect(withTimes[0]).toMatchObject({ speakerLabel: "Mai", startMs: 0, endMs: 800, nativeText: "Hello there." });
    expect(withTimes[1]).toMatchObject({ speakerLabel: "Lan", startMs: 1200, endMs: 2000, nativeText: "I am fine." });
    expect(text.slice(withTimes[0]!.charStart, withTimes[0]!.charEnd)).toBe(withTimes[0]!.nativeText);
  });

  it("uses tighter 300-token chunks for transcript utterances while keeping 600-token prose chunks", () => {
    const sentences = Array.from({ length: 30 }, (_, i) => `Sentence number ${i + 1} recalls an Apollo test flight at Edwards.`).join(" ");
    expect(estimateTokens(sentences)).toBeGreaterThan(TRANSCRIPT_MAX_TOKENS);
    expect(estimateTokens(sentences)).toBeLessThanOrEqual(SEGMENT_MAX_TOKENS);

    const prose = segmentText(sentences);
    expect(prose).toHaveLength(1);

    const transcript = `BORMAN: ${sentences}\n`;
    const utterances = segmentText(transcript, { mode: "transcript" });
    expect(utterances.length).toBeGreaterThan(1);
    for (const draft of utterances) {
      expect(estimateTokens(draft.nativeText)).toBeLessThanOrEqual(TRANSCRIPT_MAX_TOKENS);
      expect(transcript.slice(draft.charStart, draft.charEnd)).toBe(draft.nativeText);
    }
  });
});

describe("assertStoryText", () => {
  it("accepts UTF-8 prose and rejects other control characters", () => {
    const bytes = assertStoryText("Cà phê\n\tand tea.");
    expect(Buffer.from(bytes).toString("utf8")).toBe("Cà phê\n\tand tea.");
    expect(() => assertStoryText("bad\u0000text")).toThrow(/control_character/);
    expect(() => assertStoryText("bad\u0007text")).toThrow(/control_character/);
    expect(() => assertStoryText("\uD800")).toThrow(/invalid_utf8/);
  });
});
