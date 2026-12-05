import { describe, expect, it } from "vitest";
import { presentOnly, pruneDanglingLeads } from "../../src/ground";
import type { VerifiedProposition } from "../../src/types";

const prop = (id: string, quote: string) => ({ id, text: quote, evidence: [{ unitId: "u", segmentId: "s", assetId: "a", version: 1, charStart: 0, charEnd: quote.length, quote }] }) as unknown as VerifiedProposition;

describe("pruneDanglingLeads", () => {
  it("drops a bare-pronoun line when another line names its subject", () => {
    const kept = pruneDanglingLeads([prop("p1", "He had a very rough time."), prop("p2", "Buzz had a very difficult childhood.")]);
    expect(kept.map((p) => p.id)).toEqual(["p2"]);
  });
  it("keeps a lone dangling line and keeps all when every line dangles", () => {
    expect(pruneDanglingLeads([prop("p1", "He was kind.")])).toHaveLength(1);
    expect(pruneDanglingLeads([prop("p1", "He was kind."), prop("p2", "She was proud.")])).toHaveLength(2);
  });
});

describe("presentOnly", () => {
  const general = prop("p1", "Well, I think that NASA remains a very important entity in the country's future.");
  const current = prop("p2", "I'm not competent to really analyze current NASA.");
  it("keeps only lines that speak about the present when the question is about now", () => {
    expect(presentOnly("What do you think of today's NASA, right now?", [general, current]).map((p) => p.id)).toEqual(["p2"]);
    expect(presentOnly("What do you think of today's NASA?", [general])).toHaveLength(0);
  });
  it("leaves other questions alone", () => {
    expect(presentOnly("What did you think of NASA in the sixties?", [general])).toHaveLength(1);
  });
});
