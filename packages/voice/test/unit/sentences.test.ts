import { describe, expect, it } from "vitest";
import { speechCacheDigest } from "../../src/cache-key";
import {
  CLAUSE_GAP_MS,
  SENTENCE_GAP_MS,
  normalizeSpeechText,
  splitSpeechChunks,
  splitSpeechSentences,
} from "../../src/sentences";
import { speechSegments } from "../../src/playback-level";

describe("splitSpeechSentences", () => {
  it("splits English and Vietnamese on sentence ends", () => {
    expect(splitSpeechSentences("Hello. It's good to hear from you.")).toEqual([
      "Hello.",
      "It's good to hear from you.",
    ]);
    expect(splitSpeechSentences("Xin chào. Rất vui được trò chuyện cùng bạn.")).toEqual([
      "Xin chào.",
      "Rất vui được trò chuyện cùng bạn.",
    ]);
  });

  it("keeps numbers, abbreviations and an ellipsis intact", () => {
    expect(splitSpeechSentences("Dr. Lan moved to TP. HCM last year. She paid 1,000.50.")).toEqual([
      "Dr. Lan moved to TP. HCM last year.",
      "She paid 1,000.50.",
    ]);
    expect(splitSpeechSentences("Giá là 1.000,50 đồng. Cảm ơn bạn.")).toEqual(["Giá là 1.000,50 đồng.", "Cảm ơn bạn."]);
    expect(splitSpeechSentences("Wait... then we go home.")).toEqual(["Wait... then we go home."]);
    expect(splitSpeechSentences("Chờ đã… Rồi nói tiếp.")).toEqual(["Chờ đã…", "Rồi nói tiếp."]);
    expect(splitSpeechSentences("Capt. Lovell and Col. Borman flew in Dec. 1968 near Mt. Rainier. Rev. Smith attended in Sept. too.")).toEqual([
      "Capt. Lovell and Col. Borman flew in Dec. 1968 near Mt. Rainier.",
      "Rev. Smith attended in Sept. too.",
    ]);
  });

  it("packs a long sentence near 220 characters without cutting a number", () => {
    const words = Array.from({ length: 40 }, () => "alpha").join(" ");
    const text = `${words} total 1,000.50 today and then more words follow the amount.`;
    const chunks = splitSpeechSentences(text, 220);
    expect(chunks.length).toBeGreaterThan(1);
    expect(chunks.join(" ")).toBe(text);
    for (const chunk of chunks) {
      if (chunk.includes("1,000")) expect(chunk).toContain("1,000.50");
      expect(Array.from(chunk).length).toBeLessThanOrEqual(220 + "1,000.50".length);
    }
  });
});

describe("speechCacheDigest", () => {
  const settings = {
    latency: "low" as const,
    format: "mp3" as const,
    normalize: true,
    speed: 1,
    sampleRate: null,
    chunkLength: 100,
  };

  it("is stable for the same model, replica, text and settings", () => {
    const first = speechCacheDigest({
      model: "s2.1-pro",
      replicaId: "018f6b2e-7b6a-7000-8000-000000000001",
      text: "  Hello.  It's good to hear from you. ",
      settings,
    });
    const second = speechCacheDigest({
      model: "s2.1-pro",
      replicaId: "018f6b2e-7b6a-7000-8000-000000000001",
      text: normalizeSpeechText("Hello. It's good to hear from you."),
      settings: { ...settings },
    });
    expect(first).toBe(second);
    expect(first).toMatch(/^[a-f0-9]{64}$/);
    expect(
      speechCacheDigest({
        model: "s2.1-pro-free",
        replicaId: "018f6b2e-7b6a-7000-8000-000000000001",
        text: "Hello. It's good to hear from you.",
        settings,
      }),
    ).not.toBe(first);
    expect(
      speechCacheDigest({
        model: "s2.1-pro",
        replicaId: "018f6b2e-7b6a-7000-8000-000000000001",
        text: "Hello. It's good to hear from you.",
        settings: { ...settings, latency: "normal" },
      }),
    ).not.toBe(first);
  });
});

describe("speechSegments", () => {
  it("cuts at sentence boundaries only and keeps clause pauses and splits inside one render", () => {
    const chunks = splitSpeechChunks("We got married in the fifties. It was like a team, she had her job and I had mine. That was it.");
    const segments = speechSegments(chunks);
    expect(segments.map((segment) => segment.chunks.map((chunk) => chunk.text).join(" "))).toEqual([
      "We got married in the fifties.",
      "It was like a team, she had her job and I had mine.",
      "That was it.",
    ]);
    expect(segments.map((segment) => segment.gapAfterMs)).toEqual([SENTENCE_GAP_MS, SENTENCE_GAP_MS, 0]);
  });

  it("keeps every chunk, in order", () => {
    const text = "A long sentence ".repeat(60).trim() + ". Short one.";
    const chunks = splitSpeechChunks(text);
    expect(speechSegments(chunks).flatMap((segment) => segment.chunks)).toEqual(chunks);
  });

  it("is empty for empty text", () => {
    expect(speechSegments([])).toEqual([]);
  });
});

describe("S2 verbatim breath-group splitting", () => {
  it("splits long English sentences (> 24 words) at natural clause boundaries verbatim with clause gap < sentence gap", () => {
    const longSentence =
      "Every Sunday morning we walked down to the old timber pier along the river — the fishing boats were already unloading baskets of silver fish — and stayed until the bells rang across town.";
    const trailing = "Everyone knew our names.";
    const full = `${longSentence} ${trailing}`;

    const chunks = splitSpeechChunks(full);
    expect(chunks.length).toBeGreaterThanOrEqual(3);
    // Zero character loss: every word and punctuation mark is preserved verbatim.
    expect(chunks.map((chunk) => chunk.text).join(" ")).toBe(full);

    // Intra-sentence breath groups carry the shorter clause gap; sentence ends carry the full sentence gap; last is 0.
    const clauseChunks = chunks.filter((chunk) => chunk.after === "clause");
    const sentenceChunks = chunks.filter((chunk) => chunk.after === "sentence");
    expect(clauseChunks.length).toBeGreaterThanOrEqual(1);
    expect(sentenceChunks.length).toBe(1);
    for (const chunk of clauseChunks) {
      expect(chunk.gapAfterMs).toBe(CLAUSE_GAP_MS);
      expect(chunk.gapAfterMs).toBeLessThan(SENTENCE_GAP_MS);
    }
    expect(sentenceChunks[0]!.gapAfterMs).toBe(SENTENCE_GAP_MS);
    expect(chunks[chunks.length - 1]!.after).toBeNull();
    expect(chunks[chunks.length - 1]!.gapAfterMs).toBe(0);
  });

  it("splits long Vietnamese sentences verbatim at clause conjunctions without losing diacritics", () => {
    const viLong =
      "Ông ngoại thường dậy rất sớm để ra vườn tưới mấy chậu lan trước hiên nhà, rồi pha một ấm trà nóng cho cả nhà cùng uống trước khi trời sáng hẳn.";
    const chunks = splitSpeechChunks(viLong);
    expect(chunks.length).toBe(2);
    expect(chunks.map((chunk) => chunk.text).join(" ")).toBe(viLong);
    expect(chunks[0]!.text.endsWith(",")).toBe(true);
    expect(chunks[0]!.after).toBe("clause");
    expect(chunks[0]!.gapAfterMs).toBe(CLAUSE_GAP_MS);
    expect(chunks[1]!.text.startsWith("rồi ")).toBe(true);
    expect(chunks[1]!.after).toBeNull();
    expect(chunks[1]!.gapAfterMs).toBe(0);
  });

  it("supports semicolon, colon and unspaced em-dash breath boundaries without losing any characters", () => {
    const semi =
      "We packed three canvas satchels with dried mangoes and tea before sunrise; the coach left the depot promptly at dawn and never waited for late passengers along the highway.";
    const semiChunks = splitSpeechChunks(semi);
    expect(semiChunks.length).toBe(2);
    expect(semiChunks[0]!.text.endsWith(";")).toBe(true);
    expect(semiChunks[0]!.after).toBe("clause");
    expect(semiChunks.map((c) => c.text).join(" ")).toBe(semi);

    const colon =
      "She kept one firm rule for every guest who stepped into her kitchen on Sundays: nobody left the table without a second bowl of broth and a warm slice of ginger cake.";
    const colonChunks = splitSpeechChunks(colon);
    expect(colonChunks.length).toBe(2);
    expect(colonChunks[0]!.text.endsWith(":")).toBe(true);
    expect(colonChunks[0]!.after).toBe("clause");
    expect(colonChunks.map((c) => c.text).join(" ")).toBe(colon);

    const unspacedDash =
      "He walked slowly along the misty harbour wall every morning before dawn—the lanterns were still glowing above the piers—to greet the boatmen coming home from sea.";
    const dashChunks = splitSpeechChunks(unspacedDash);
    expect(dashChunks.length).toBeGreaterThanOrEqual(2);
    expect(dashChunks.some((c) => c.text.endsWith("—") && c.after === "clause")).toBe(true);
    // Zero characters lost across the unspaced em-dash split.
    expect(dashChunks.map((c) => c.text).join("").replace(/\s+/g, "")).toBe(unspacedDash.replace(/\s+/g, ""));
  });

  it("never breaks inside abbreviations, initials, decimals, years, times or short quoted fragments (< 5 words)", () => {
    const guarded =
      'Prof. J. K. Smith and Dr. A. B. Tran met at 10:30 a.m. on July 4, 1976 about the 1950–1960 archive, e.g., 1,000.50 dollars, and whispered "Slow down, take care," before opening the wooden door.';
    const chunks = splitSpeechChunks(guarded);
    expect(chunks.length).toBeGreaterThanOrEqual(2);
    expect(chunks.map((c) => c.text).join(" ")).toBe(guarded);

    // Every protected construct stays whole inside a single chunk.
    const mustStayWhole = [
      "Prof. J. K. Smith",
      "Dr. A. B. Tran",
      "10:30 a.m.",
      "July 4, 1976",
      "1950–1960",
      "1,000.50",
      '"Slow down, take care,"',
    ];
    for (const phrase of mustStayWhole) {
      expect(chunks.some((c) => c.text.includes(phrase))).toBe(true);
    }

    // Never breaks inside a short quoted sentence with internal stops.
    const shortQuoteStop = 'He leaned over the railing and called out "Wait. Listen!" before stepping down onto the timber dock.';
    expect(splitSpeechSentences(shortQuoteStop)).toEqual([shortQuoteStop]);
  });
});
