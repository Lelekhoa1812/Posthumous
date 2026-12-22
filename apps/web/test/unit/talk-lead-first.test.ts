import { describe, expect, it } from "vitest";
import type { TalkLine } from "@posthumous/contracts";
import { leadFirst } from "../../src/lib/talk/lead-first";

const line = (text: string, retold?: true): TalkLine => ({ text, language: "vi", voice: "SPEAK", kind: "DIRECT", sources: [], ...(retold ? { retold } : {}) });

describe("leadFirst", () => {
  it("shows a narrator line appended after her lines first, keeping every server index", () => {
    const order = leadFirst([line("Hôm qua tôi cưới Hòa."), line("Không tìm thấy thêm."), line("Mai Linh cưới Hòa năm 1981.", true)]);
    expect(order.map((item) => item.index)).toEqual([2, 0, 1]);
    expect(order[0]?.line.text).toBe("Mai Linh cưới Hòa năm 1981.");
  });

  it("leaves an answer with no narrator line in its own order", () => {
    expect(leadFirst([line("a"), line("b")]).map((item) => item.index)).toEqual([0, 1]);
  });
});
