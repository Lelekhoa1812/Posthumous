import { describe, expect, it } from "vitest";
import { planClaimEdges, type EdgeClaim } from "../../src/edges";

function claim(partial: Partial<EdgeClaim> & Pick<EdgeClaim, "key" | "statement" | "polarity">): EdgeClaim {
  return {
    predicate: "returned_to_hue",
    objectValue: "Hue",
    validFrom: "2004-01-01",
    validTo: "2004-12-31",
    ...partial,
  };
}

describe("claim edges", () => {
  it("links a repeated statement and an overlapping opposite", () => {
    const edges = planClaimEdges([
      claim({ key: "a", statement: "I did not go back to Hue in 2004.", polarity: "NEGATIVE" }),
      claim({ key: "b", statement: "I did not  go back to Hue in 2004.", polarity: "NEGATIVE" }),
      claim({ key: "c", statement: "I went back to Hue in 2004.", polarity: "POSITIVE" }),
      claim({
        key: "d",
        statement: "I visited Hue in July 2006.",
        polarity: "POSITIVE",
        validFrom: "2006-07-01",
        validTo: "2006-07-31",
      }),
    ]);
    expect(edges).toContainEqual({ claimKey: "b", otherKey: "a", type: "DUPLICATE_OF" });
    expect(edges.some((edge) => edge.type === "CONTRADICTS" && [edge.claimKey, edge.otherKey].sort().join() === "a,c")).toBe(true);
    expect(edges.some((edge) => edge.type === "CONTRADICTS" && (edge.claimKey === "d" || edge.otherKey === "d"))).toBe(false);
  });
  it("does not flag a different thing denied, and still flags two different things said", () => {
    const edges = planClaimEdges([
      claim({ key: "h", statement: "Tôi gọi Hòa là chồng.", predicate: "calls", objectValue: "chồng", polarity: "POSITIVE", validFrom: null, validTo: null }),
      claim({ key: "c", statement: "Tôi không gọi Hòa là con.", predicate: "calls", objectValue: "con", polarity: "NEGATIVE", validFrom: null, validTo: null }),
      claim({ key: "b1", statement: "I was born in 1948.", predicate: "born_in", objectValue: "1948", polarity: "POSITIVE", validFrom: null, validTo: null }),
      claim({ key: "b2", statement: "She was born in 1949.", predicate: "born_in", objectValue: "1949", polarity: "POSITIVE", validFrom: null, validTo: null }),
    ]);
    const pair = (x: string, y: string) => edges.some((edge) => edge.type === "CONTRADICTS" && [edge.claimKey, edge.otherKey].sort().join() === [x, y].sort().join());
    expect(pair("h", "c")).toBe(false);
    expect(pair("b1", "b2")).toBe(true);
  });
});
