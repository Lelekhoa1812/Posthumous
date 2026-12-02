import { describe, expect, it } from "vitest";
import { normalizeSpeechText } from "../../src/sentences";
import { englishCardinal, englishOrdinal, englishYear, spokenText, vietnameseCardinal } from "../../src/text-normalise";

describe("V3-8 English spoken text", () => {
  it("reads cardinals, decimals and grouped numbers", () => {
    expect(englishCardinal(42)).toBe("forty-two");
    expect(englishCardinal(1250)).toBe("one thousand two hundred fifty");
    expect(spokenText("Pay 3.14 now", "en")).toBe("Pay three point one four now");
    expect(spokenText("We sold 1,250 tickets", "en")).toBe("We sold one thousand two hundred fifty tickets");
  });

  it("reads currency with dollars and cents", () => {
    expect(spokenText("Pay $12.50 for 3 apples", "en")).toBe("Pay twelve dollars and fifty cents for three apples");
    expect(spokenText("It costs $1", "en")).toBe("It costs one dollar");
  });

  it("reads percentages and ordinals", () => {
    expect(spokenText("50% off", "en")).toBe("fifty percent off");
    expect(spokenText("the 21st day", "en")).toBe("the twenty-first day");
    expect(englishOrdinal(3)).toBe("third");
    expect(englishOrdinal(12)).toBe("twelfth");
  });

  it("reads years after a year word and leaves other numbers alone", () => {
    expect(englishYear(1975)).toBe("nineteen seventy-five");
    expect(englishYear(1905)).toBe("nineteen oh five");
    expect(englishYear(2005)).toBe("two thousand five");
    expect(englishYear(2026)).toBe("twenty twenty-six");
    expect(spokenText("Born in 1975 in Hue", "en")).toBe("Born in nineteen seventy-five in Hue");
    expect(spokenText("We had 1500 guests", "en")).toBe("We had one thousand five hundred guests");
  });

  it("reads dates as an ordinal day, month and year", () => {
    expect(spokenText("Died 12 March 2026.", "en")).toBe("Died twelfth of March twenty twenty-six.");
  });

  it("expands common abbreviations so they do not split sentences", () => {
    expect(spokenText("Dr. Nguyen met Mr. Tran.", "en")).toBe("Doctor Nguyen met Mister Tran.");
    expect(spokenText("apples, pears, etc. and so on", "en")).toBe("apples, pears, et cetera and so on");
    expect(spokenText("a tool, e.g. a hammer", "en")).toBe("a tool, for example a hammer");
  });

  it("keeps the display text unchanged", () => {
    const display = "Dr. Nguyen paid $12.50 on 3rd May 2026.";
    expect(normalizeSpeechText(display)).toBe(display);
    expect(spokenText(display, "en")).not.toBe(display);
  });
});

describe("V3-8 Vietnamese spoken text and number tables", () => {
  it("uses mốt, tư and lăm in the tens", () => {
    expect(vietnameseCardinal(10)).toBe("mười");
    expect(vietnameseCardinal(11)).toBe("mười một");
    expect(vietnameseCardinal(15)).toBe("mười lăm");
    expect(vietnameseCardinal(21)).toBe("hai mươi mốt");
    expect(vietnameseCardinal(24)).toBe("hai mươi tư");
    expect(vietnameseCardinal(25)).toBe("hai mươi lăm");
  });

  it("uses linh when a zero stands in the tens of a hundred", () => {
    expect(vietnameseCardinal(100)).toBe("một trăm");
    expect(vietnameseCardinal(105)).toBe("một trăm linh năm");
    expect(vietnameseCardinal(1000)).toBe("một nghìn");
    expect(vietnameseCardinal(2026)).toBe("hai nghìn không trăm hai mươi sáu");
  });

  it("reads millions and thousands with the grouped form", () => {
    expect(vietnameseCardinal(1250000)).toBe("một triệu hai trăm năm mươi nghìn");
    expect(spokenText("Giá 1.250.000 đồng", "vi")).toBe("Giá một triệu hai trăm năm mươi nghìn đồng");
  });

  it("reads percentages, dong and decimals", () => {
    expect(spokenText("giảm 50%", "vi")).toBe("giảm năm mươi phần trăm");
    expect(spokenText("50.000đ", "vi")).toBe("năm mươi nghìn đồng");
    expect(spokenText("2,5 giờ", "vi")).toBe("hai phẩy năm giờ");
  });

  it("expands TP.HCM and v.v.", () => {
    expect(spokenText("ở TP.HCM, v.v.", "vi")).toBe("ở Thành phố Hồ Chí Minh, vân vân");
    expect(spokenText("TP HCM", "vi")).toBe("Thành phố Hồ Chí Minh");
  });

  it("passes plain text through unchanged", () => {
    expect(spokenText("Xin chào, tôi là bạn.", "vi")).toBe("Xin chào, tôi là bạn.");
  });
});
