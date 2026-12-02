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

  it("returns null when the record holds no warm words", () => {
    expect(pickWarmQuote([unit("The engine was a Rolls-Royce Merlin with two stages.")], { reason: "GRIEF", locale: "en", viewerRelation: null })).toBeNull();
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
});
