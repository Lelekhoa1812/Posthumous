import { describe, expect, it } from "vitest";
import { chooseAnswerLanguage, evidenceLanguages, isTranslatedProposition, languageCaption, textLanguage } from "../../src/language";
import { pack, unit } from "./pack";

describe("listener language", () => {
  it("answers in the listener language when the person used it", () => {
    const known = chooseAnswerLanguage({
      listener: "vi",
      subjectLocale: "vi",
      keeperLanguages: [],
      evidenceLanguages: ["en"],
    });
    expect(known).toEqual({ locale: "vi", inListenerLanguage: true });
    expect(languageCaption("vi", true)).toBeNull();

    const listed = chooseAnswerLanguage({
      listener: "vi",
      subjectLocale: "en",
      keeperLanguages: ["vi"],
      evidenceLanguages: ["en"],
    });
    expect(listed.inListenerLanguage).toBe(true);
    expect(listed.locale).toBe("vi");
  });

  it("answers in the evidence language and adds a note when the listener language is unknown", () => {
    const chosen = chooseAnswerLanguage({
      listener: "vi",
      subjectLocale: "en",
      keeperLanguages: [],
      evidenceLanguages: ["en"],
    });
    expect(chosen).toEqual({ locale: "en", inListenerLanguage: false });
    const note = languageCaption("vi", false);
    expect(note).toContain("ngôn ngữ");
    expect(languageCaption("en", false)).toContain("language of the stories");
  });

  it("reads subject evidence languages and treats a translation as a paraphrase", () => {
    const found = evidenceLanguages(
      pack([
        unit({ unitId: "a", text: "Hôm qua tôi viết thư.", language: "vi" }),
        unit({ unitId: "b", text: "My note says you were born in 1949.", authoredBySubject: false, language: "en" }),
      ]),
      "en-AU",
      [],
    );
    expect(found).toContain("vi");
    expect(textLanguage("I arrived in Melbourne on 14 February 1979.")).toBe("en");
    expect(textLanguage("Hôm qua, ngày 21 tháng 3 năm 1981, tôi cưới.")).toBe("vi");
    const quote = "I arrived in Melbourne on 14 February 1979.";
    expect(isTranslatedProposition("Tôi đến Melbourne năm 1979.", [quote])).toBe(true);
    expect(isTranslatedProposition(quote, [quote])).toBe(false);
  });
});
