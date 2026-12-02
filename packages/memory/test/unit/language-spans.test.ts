import { describe, expect, it } from "vitest";
import { buildStyleProfile } from "../../src/idiolect/index";
import { languageSpansFor, segmentLanguageFromSpans } from "../../src/idiolect/spans";

const VI_LETTER = "Con ơi, mẹ nhớ con lắm. Mẹ sinh khi nào thì mẹ kể cho con nghe nhé.";

describe("language_spans round trip (P3-3)", () => {
  it("writes the canonical language key that the reader accepts", () => {
    const spans = languageSpansFor("vi", VI_LETTER.length);
    expect(spans).toEqual([{ language: "vi", start: 0, end: VI_LETTER.length }]);
    expect(segmentLanguageFromSpans(JSON.parse(JSON.stringify(spans)))).toBe("vi");
  });

  it("still reads legacy rows that use the lang key", () => {
    expect(segmentLanguageFromSpans([{ lang: "vi", start: 0, end: 10 }])).toBe("vi");
    expect(segmentLanguageFromSpans([{ lang: "mixed", start: 0, end: 10 }])).toBe("mixed");
  });

  it("fails closed when no supported tag exists instead of tagging English", () => {
    expect(segmentLanguageFromSpans([])).toBeNull();
    expect(segmentLanguageFromSpans([{ start: 0, end: 4 }])).toBeNull();
    expect(segmentLanguageFromSpans([{ language: "fr", start: 0, end: 4 }])).toBeNull();
    expect(segmentLanguageFromSpans(null)).toBeNull();
  });

  it("a Vietnamese story yields a Vietnamese profile with Vietnamese address terms", () => {
    const language = segmentLanguageFromSpans(JSON.parse(JSON.stringify(languageSpansFor("vi", VI_LETTER.length))));
    expect(language).toBe("vi");
    const profile = buildStyleProfile(
      [{ id: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaa0901", text: VI_LETTER, language: language! }],
      { locale: "vi-VN", relationshipScope: null },
    );
    expect(profile.codeSwitching?.languages).toEqual(["vi"]);
    expect(profile.addressTerms.map((t) => t.text)).toContain("con");
    expect(profile.selfReference.map((t) => t.text)).toContain("mẹ");
  });
});
