import { describe, expect, it } from "vitest";
import { restoreNameSpelling, translationFaithful } from "../../src/translate";

const QUOTE = "Hôm qua, ngày 21 tháng 3 năm 1981, tôi cưới Phạm Đức Hòa tại một hội quán nhỏ ở Footscray.";

describe("quote translation check", () => {
  it("accepts a faithful translation that keeps the names and adds only a month word", () => {
    expect(translationFaithful(QUOTE, "Yesterday, 21 March 1981, I married Phạm Đức Hòa at a small hall in Footscray.")).toBe(true);
  });
  it("refuses a new number, a new name, an echo of the quote, or one too long to show whole", () => {
    expect(translationFaithful(QUOTE, "On 22 March 1981 I married Phạm Đức Hòa in Footscray.")).toBe(false);
    expect(translationFaithful(QUOTE, "Yesterday I married Phạm Đức Hòa in Richmond.")).toBe(false);
    expect(translationFaithful(QUOTE, QUOTE)).toBe(false);
    expect(translationFaithful(QUOTE, `I married him. ${"Very happy. ".repeat(30)}`)).toBe(false);
  });
  it("puts back the accents of names the model dropped, and leaves other words alone", () => {
    expect(restoreNameSpelling(QUOTE, "Yesterday, March 21, 1981, I married Pham Duc Hoa at a small hall in Footscray.")).toBe(
      "Yesterday, March 21, 1981, I married Phạm Đức Hòa at a small hall in Footscray.",
    );
    expect(restoreNameSpelling("Tôi về Huế.", "I went back to Hue. hue is a colour.")).toBe("I went back to Huế. hue is a colour.");
  });
});
