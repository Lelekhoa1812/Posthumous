import { describe, expect, it } from "vitest";
import { HOP_MAX_ADDED, hopElapsedCap, hopNames, hopQueryText, isTwoPartQuestion, mergeHop, namesIn } from "../../src/retrieve/second-hop";
import { extractQuery } from "../../src/query";
import type { EvidencePack, EvidenceUnit } from "../../src/types";

function unit(id: string, text: string, claimIds: string[] = [], contextHeader: string | null = null): EvidenceUnit {
  return {
    unitId: id,
    unitKind: "SEGMENT_WINDOW",
    segmentId: `seg-${id}`,
    assetId: `asset-${id}`,
    segmentVersion: 1,
    text,
    contextHeader,
    claimIds,
    assertionKind: "SUBJECT_DIRECT",
    authoredBySubject: true,
    contributorRelation: null,
    sourceTitle: null,
  } as EvidenceUnit;
}

function pack(units: EvidenceUnit[], claims: EvidencePack["claims"] = [], conflicts: EvidencePack["conflicts"] = []): EvidencePack {
  return { snapshotId: "snap", units, claims, conflicts, tokenEstimate: 100 };
}

function claim(id: string): EvidencePack["claims"][number] {
  return { claimId: id, statement: id, predicate: "p", polarity: "POSITIVE", modality: "ASSERTED", sensitivity: "NORMAL", assertionKind: "SUBJECT_DIRECT", segmentIds: [] };
}

describe("second hop: two-part questions", () => {
  it("detects two parts joined by and, và, a comma, a semicolon, a colon, a spaced dash or a spaced slash", () => {
    expect(isTwoPartQuestion("Who was the card written for, and when was that person born?")).toBe(true);
    expect(isTwoPartQuestion("Thẻ canh chua cá viết cho ai và người đó sinh năm nào?")).toBe(true);
    expect(isTwoPartQuestion("When was Thu Hà born?")).toBe(false);
    expect(isTwoPartQuestion("Where did you grow up?")).toBe(false);
    expect(isTwoPartQuestion("Who was the card written for? When was that person born?")).toBe(true);
    expect(isTwoPartQuestion("Thẻ viết cho ai? Người đó sinh năm nào?")).toBe(true);
    expect(isTwoPartQuestion("Who was the card written for; when was that person born?")).toBe(true);
    expect(isTwoPartQuestion("Thẻ viết cho ai; người đó sinh năm nào?")).toBe(true);
    expect(isTwoPartQuestion("Who was the card written for: when was that person born?")).toBe(true);
    expect(isTwoPartQuestion("Thẻ viết cho ai: người đó sinh năm nào?")).toBe(true);
    expect(isTwoPartQuestion("What happened at 3:00?")).toBe(false);
    expect(isTwoPartQuestion("Who was the card written for — when was that person born?")).toBe(true);
    expect(isTwoPartQuestion("Who was the card written for / when was that person born?")).toBe(true);
    expect(isTwoPartQuestion("What happened on 19/8/1986?")).toBe(false);
  });

  it("still hops a one-clause question that asks who someone is", () => {
    expect(isTwoPartQuestion("Who was the card written for?")).toBe(true);
    expect(isTwoPartQuestion("Thẻ viết cho ai?")).toBe(true);
    expect(isTwoPartQuestion("When was Thu Hà born?")).toBe(false);
  });
});

describe("second hop: names", () => {
  it("finds multi-word names and strips letter openers, dates and kin titles", () => {
    expect(namesIn("For Thu Hà")).toEqual(["Thu Hà"]);
    expect(namesIn("Written by Mai Linh Tran in 2009")).toEqual(["Mai Linh Tran"]);
    expect(namesIn("Minh Khang, please bring the blue teapot to Sunday lunch.")).toEqual(["Minh Khang"]);
    expect(namesIn("Con gái tôi là Phạm Thu Hà. Cháu sinh ngày 19 tháng 8 năm 1986.")).toEqual(["Phạm Thu Hà"]);
    expect(namesIn("Dear Hà, On Monday I went to the shop.")).toEqual(["Hà"]);
  });

  it("keeps names the question lacks and drops names it already asks about", () => {
    const first = pack([unit("card", "For Thu Hà"), unit("other", "Written by Mai Linh Tran in 2009")]);
    expect(hopNames("Who was the 2009 card written for, and when was that person born?", first)).toEqual(["Thu Hà", "Mai Linh Tran"]);
    expect(hopNames("Was the card for Thu Hà, and when was she born?", first)).toEqual(["Mai Linh Tran"]);
  });

  it("drops a name found in half the pack: it is the archive's own subject, not the person asked about", () => {
    const units = [
      unit("a", "Mai Linh Tran wrote this."),
      unit("b", "Mai Linh Tran again."),
      unit("c", "Mai Linh Tran and Thu Hà."),
      unit("d", "Nothing here."),
    ];
    expect(hopNames("Who wrote it, and when?", pack(units))).toEqual(["Thu Hà"]);
    expect(hopNames("Who wrote it, and when?", pack([...units, unit("e", "Nothing here.")]))).toEqual(["Thu Hà"]);
  });

  it("reads a hop name from the unit header when the quoted body does not name the person", () => {
    const first = pack([unit("card", "The card was written for her.", [], "For Thu Hà")]);
    expect(hopNames("Who was the card written for, and when was that person born?", first)).toEqual(["Thu Hà"]);
  });

  it("reads a hop name from a later first-hop unit, and still at most two names", () => {
    const units = [unit("a", "w"), unit("b", "x"), unit("c", "y"), unit("d", "Minh Khang and Phạm Đức Hòa")];
    expect(hopNames("Who was it for, and when?", pack(units))).toEqual(["Minh Khang", "Phạm Đức Hòa"]);
    const many = [unit("a", "Thu Hà met Minh Khang and Phạm Đức Hòa.")];
    expect(hopNames("Who met, and where?", pack(many))).toHaveLength(2);
  });
});

describe("second hop: time left", () => {
  it("lets a two-part question hop when the first retrieval used most of the budget but a hop can still finish", () => {
    expect(hopElapsedCap(1_500)).toBe(1_100);
  });

  it("keeps a caller override when the eval database is slow", () => {
    expect(hopElapsedCap(1_500, 2_000)).toBe(2_000);
  });

  it("lets a hop use the eval retrieve allowance instead of the live 1,500 ms budget", async () => {
    const { hopFirstBudgetMs } = await import("../../src/retrieve/retrieve");
    expect(hopFirstBudgetMs()).toBe(1_100);
    expect(hopFirstBudgetMs(8_000)).toBe(7_600);
  });
});

describe("second hop: merging", () => {
  it("appends only new units, at most a few, with the claims they cite", () => {
    const first = pack([unit("card", "For Thu Hà", ["c1"])], [claim("c1")]);
    const hop = pack(
      [unit("card", "For Thu Hà", ["c1"]), unit("birth", "Cháu sinh ngày 19 tháng 8 năm 1986.", ["c2"]), unit("x1", "a"), unit("x2", "b"), unit("x3", "c")],
      [claim("c1"), claim("c2"), claim("c9")],
      [["c2", "c9"]],
    );
    const merged = mergeHop(first, hop);
    expect(merged.added).toBe(HOP_MAX_ADDED);
    expect(merged.pack.units.map((u) => u.unitId)).toEqual(["card", "birth", "x1", "x2"]);
    expect(merged.pack.claims.map((c) => c.claimId)).toEqual(["c1", "c2"]);
    // A conflict joins only claims that are both in the pack.
    expect(merged.pack.conflicts).toEqual([]);
  });

  it("returns the first pack untouched when the hop finds nothing new", () => {
    const first = pack([unit("card", "For Thu Hà")]);
    const merged = mergeHop(first, pack([unit("card", "For Thu Hà")]));
    expect(merged.added).toBe(0);
    expect(merged.pack).toBe(first);
  });

  it("puts the names before the question in the hop query", () => {
    const query = extractQuery("Who was the card for, and when was that person born?");
    expect(hopQueryText(["Thu Hà"], query)).toBe("Thu Hà Who was the card for, and when was that person born?");
  });
});
