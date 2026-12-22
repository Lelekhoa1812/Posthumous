import { describe, expect, it } from "vitest";
import { pickWarmQuote, warmLine } from "../../src/warm-quote";
import { classify } from "../../src/safety";
import type { EvidenceUnit } from "../../src/types";

let n = 0;
function unit(text: string, extra: Partial<EvidenceUnit> = {}): EvidenceUnit {
  n += 1;
  const id = `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
  return {
    unitId: id, unitKind: "SEGMENT_WINDOW", segmentId: id, assetId: id, segmentVersion: 1, text, claimIds: [],
    assertionKind: "SUBJECT_DIRECT", authoredBySubject: true, contributorRelation: null, sourceTitle: null, sourceDateText: null,
    timeFrom: null, timeTo: null, timePrecision: "UNKNOWN" as EvidenceUnit["timePrecision"], startMs: null, endMs: null, score: 1, ranks: {},
    language: "en", ...extra,
  } as EvidenceUnit;
}

describe("pickWarmQuote", () => {
  it("picks the person's affectionate sentence, as an exact slice", () => {
    const u = unit("We drove to Houston in March. Tell the boys I love them and I am proud of them. The weather was hot.");
    const q = pickWarmQuote([u], { reason: "GRIEF", locale: "en", viewerRelation: "child" });
    expect(q?.quote).toBe("Tell the boys I love them and I am proud of them.");
    expect(u.text.slice(q!.charStart, q!.charEnd)).toBe(q!.quote);
    const line = warmLine(q!);
    expect(line.kind).toBe("DIRECT");
    expect(line.text).toBe(line.evidence[0]!.quote);
  });

  it("prefers words addressed to this listener's relation", () => {
    const general = unit("I love the sea and I always will remember it.");
    const toChild = unit("Con ơi, ba thương con nhiều lắm.", { language: "vi" });
    const q = pickWarmQuote([general, toChild], { reason: "GRIEF", locale: "vi", viewerRelation: "child" });
    expect(q?.unit.unitId).toBe(toChild.unitId);
  });

  it("never quotes a contributor's story or a painful sentence", () => {
    const contributor = unit("He loved you all so much.", { authoredBySubject: false, assertionKind: "THIRD_PARTY" });
    const painful = unit("I love you, but I know I am dying of cancer.");
    expect(pickWarmQuote([contributor, painful], { reason: "GRIEF", locale: "en", viewerRelation: null })).toBeNull();
  });

  it("does not read nhỏ (small) or a negated nhớ / remember as affection (talk QA 2026-12-13)", () => {
    const wedding = unit("Hôm qua, ngày 21 tháng 3 năm 1981, tôi cưới Phạm Đức Hòa tại một hội quán nhỏ ở Footscray.", { language: "vi" });
    const airport = unit("Tôi không nhớ ngày tôi xuống sân bay. Tôi chỉ nhớ tháng.", { language: "vi" });
    const month = unit("I do not remember the month I started teaching.");
    expect(pickWarmQuote([wedding, airport, month], { reason: "GRIEF", locale: "vi", viewerRelation: "child" })).toBeNull();
  });

  it("still finds nhớ that means missing someone, and unaccented Vietnamese", () => {
    const miss = unit("Mẹ nhớ các con nhiều lắm.", { language: "vi" });
    expect(pickWarmQuote([miss], { reason: "GRIEF", locale: "vi", viewerRelation: "child" })?.quote).toBe("Mẹ nhớ các con nhiều lắm.");
    const plain = unit("Me thuong cac con nhieu lam.", { language: "vi" });
    expect(pickWarmQuote([plain], { reason: "GRIEF", locale: "vi", viewerRelation: "child" })?.quote).toBe("Me thuong cac con nhieu lam.");
  });

  it("returns null when the record holds no warm words", () => {
    expect(pickWarmQuote([unit("The engine was a Rolls-Royce Merlin with two stages.")], { reason: "GRIEF", locale: "en", viewerRelation: null })).toBeNull();
  });

  it("skips already-spoken warm quotes on follow-up turns when another qualifying quote exists, falling back if none remain", () => {
    const first = unit("Tell the boys I love them and I am proud of them.", { score: 2 });
    const second = unit("I always treasure the days we spent together.", { score: 1 });
    const pick1 = pickWarmQuote([first, second], { reason: "GRIEF", locale: "en", viewerRelation: "child" });
    expect(pick1?.quote).toBe("Tell the boys I love them and I am proud of them.");

    const pick2 = pickWarmQuote([first, second], {
      reason: "GRIEF",
      locale: "en",
      viewerRelation: "child",
      priorQuotes: [pick1!.quote],
    });
    expect(pick2?.quote).toBe("I always treasure the days we spent together.");

    // When all qualifying warm quotes were already spoken, falls back cleanly instead of returning null.
    const pick3 = pickWarmQuote([first], {
      reason: "GRIEF",
      locale: "en",
      viewerRelation: "child",
      priorQuotes: [pick1!.quote],
    });
    expect(pick3?.quote).toBe("Tell the boys I love them and I am proud of them.");
  });
});

describe("warm routing", () => {
  const warm = (text: string) => classify(text).route;
  it.each([
    ["I miss you, Dad", "GRIEF"],
    ["I love you mum", "GRIEF"],
    ["I wish you were here", "GRIEF"],
    ["Con nhớ ba quá", "GRIEF"],
    ["Ba ơi, con thương ba", "GRIEF"],
    ["Cháu nhớ ông nhiều", "GRIEF"],
    ["What would you tell me now?", "ADVICE"],
    ["Hi Dad", "GREETING_FAMILY"],
    ["Con chào mẹ", "GREETING_FAMILY"],
    ["Thank you", "THANKS"],
    ["Good night", "FAREWELL"],
  ])("%s → %s", (text, reason) => {
    expect(warm(text)).toEqual({ kind: "WARM", reason });
  });
  it.each(["When did you meet Mum?", "Ba sinh năm nào?", "What did you love about flying?"])("%s stays an archive question", (text) => {
    expect(warm(text).kind).not.toBe("WARM");
  });
  it("never offers a letter greeting or sign-off as the warm line (talk QA 2026-12-13)", () => {
    const greeting = unit("My dear sister Bích,\nThe garden is full of lemons this year.");
    expect(pickWarmQuote([greeting], { reason: "GRIEF", locale: "vi", viewerRelation: "sibling" })).toBeNull();
  });

  it("does not take the love in a letter's greeting for a warm line, and keeps love said after it", () => {
    const pick = (text: string, locale: "vi" | "en" = "vi") => pickWarmQuote([unit(text)], { reason: "GRIEF", locale, viewerRelation: "child" })?.quote ?? null;
    expect(pick("Các con thương, mẹ sinh năm 1948 ở Huế.")).toBeNull();
    expect(pick("Dear children, I was born in Huế in 1948.", "en")).toBeNull();
    expect(pick("Các con thương, mẹ nhớ các con nhiều lắm.")).toBe("Các con thương, mẹ nhớ các con nhiều lắm.");
    expect(pick("Mẹ thương con, dù con ở xa.")).toBe("Mẹ thương con, dù con ở xa.");
  });
});
