import { describe, expect, it } from "vitest";
import { chooseAnswerLanguage, evidenceLanguages, isTranslatedProposition, languageCaption, sentenceLanguage, textLanguage } from "../../src/language";
import { pack, unit } from "./pack";

describe("sentenceLanguage", () => {
  it("reads the sentence, not the Vietnamese names in it", () => {
    for (const text of ["Tell me about the 2006 solo trip back to Huế", "What did Mum do in Đà Lạt?", "Who is chị Mai?", "What does thương mean?", "In July 2006 Bà Linh went back to Huế alone."]) expect(sentenceLanguage(text), text).toBe("en");
    for (const text of ["Mẹ sinh năm nào?", "Mum mặc áo gì?", "Kể về trip Đà Lạt đi", "Mẹ mở tiệm ở đường Bell Street năm nào?", "cái đầu đi", "Bà Linh về Huế một mình vào tháng 7 năm 2006."]) expect(sentenceLanguage(text), text).toBe("vi");
    // A bare name, or Vietnamese typed without accents, says nothing for certain: the caller keeps the room's language.
    for (const text of ["Huế", "Đà Lạt?", "Bà Linh?", "me sinh nam nao", "Bell Street", ""]) expect(sentenceLanguage(text), text).toBeNull();
  });

  it("does not treat Vietnamese thế typed as the as English", () => {
    expect(sentenceLanguage("Me cuoi chong vao ngay nao the?")).toBeNull();
    expect(sentenceLanguage("Me sinh nam nao va o dau the?")).toBeNull();
  });
});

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
