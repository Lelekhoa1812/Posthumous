import { describe, expect, it } from "vitest";
import { isNegative, queryIsNegated } from "../../src/text";

describe("Vietnamese negators are diacritic-aware (M3-8)", () => {
  it("counts marked negators as negation", () => {
    expect(isNegative("Bà chưa từng đi Huế.")).toBe(true);
    expect(isNegative("Chưa bao giờ bà kể chuyện đó.")).toBe(true);
    expect(isNegative("Chả biết gì cả.")).toBe(true);
    expect(isNegative("Chẳng ai biết điều đó.")).toBe(true);
    expect(isNegative("Đó không phải là nhà của bà.")).toBe(true);
    expect(isNegative("Bà không đi chợ.")).toBe(true);
  });

  it("does not treat the father word 'cha' as a negator", () => {
    expect(isNegative("Cha tôi làm nghề gì?")).toBe(false);
    expect(isNegative("Cha mẹ sống ở đâu?")).toBe(false);
  });

  it("does not treat the sour word 'chua' (canh chua) as a negator", () => {
    expect(isNegative("Bà nội nấu canh chua rất ngon.")).toBe(false);
    expect(isNegative("Mẹ thích ăn chanh chua.")).toBe(false);
  });

  it("keeps English negation working", () => {
    expect(isNegative("She did not write back.")).toBe(true);
    expect(isNegative("She wrote back.")).toBe(false);
  });

  it("keeps the yes/no particle questions out of negation", () => {
    expect(queryIsNegated("Bà đã đi chưa?")).toBe(false);
    expect(queryIsNegated("Mẹ có khỏe không?")).toBe(false);
    expect(queryIsNegated("Cha có làm nghề gì không?")).toBe(false);
    expect(queryIsNegated("Bà có ăn canh chua không?")).toBe(false);
  });

  it("still treats a plain negated claim in a query as negated", () => {
    expect(queryIsNegated("Bà không đi Huế năm nào?")).toBe(true);
  });
});

import { displayQuote } from "../../src/text";

describe("displayQuote", () => {
  it("keeps words and punctuation, drops a capitals-only label", () => {
    expect(displayQuote("BORMAN: Well,\nthat was  quite a team.")).toBe("Well, that was quite a team.");
    expect(displayQuote("Note: I was there.")).toBe("Note: I was there.");
    expect(displayQuote("Mẹ nói:\ncon ơi.")).toBe("Mẹ nói: con ơi.");
    expect(displayQuote("BORMAN:   ")).toBe("BORMAN:");
  });
});
