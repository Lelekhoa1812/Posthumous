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
});
