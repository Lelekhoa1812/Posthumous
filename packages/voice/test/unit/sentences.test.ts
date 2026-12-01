import { describe, expect, it } from "vitest";
import { speechCacheDigest } from "../../src/cache-key";
import { normalizeSpeechText, splitSpeechSentences } from "../../src/sentences";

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
