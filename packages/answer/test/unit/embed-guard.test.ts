import { describe, expect, it } from "vitest";
import { embeddingShapeError, retrieveWithEmbedFallback } from "../../src/embed-guard";
import { pack, unit } from "./pack";

describe("embed shape fallback", () => {
  it("retries once with no vector when the fake retrieve reports a dimension mismatch", async () => {
    const seen: Array<number[] | null> = [];
    const evidence = pack([unit({ unitId: "a", text: "Con gái tôi là Phạm Thu Hà." })]);
    const result = await retrieveWithEmbedFallback([1, 2], async (vector) => {
      seen.push(vector);
      if (vector) throw new Error("query embedding dimension mismatch");
      return evidence;
    });
    expect(seen).toEqual([[1, 2], null]);
    expect(result.units).toHaveLength(1);
    expect(embeddingShapeError(new Error("query embedding has a non-finite value"))).toBe(true);
  });

  it("does not hide a policy error", async () => {
    await expect(
      retrieveWithEmbedFallback([1], async () => {
        throw new Error("policy epoch mismatch");
      }),
    ).rejects.toThrow("policy epoch mismatch");
  });
});
