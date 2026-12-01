import { describe, expect, it } from "vitest";
import { maxSensitivity, planEmbeddingCopy, sha256NfcHex, unitOverlapsClaims } from "../../src/scope";

describe("answer index scope helpers", () => {
  it("ranks sensitivity and folds NFC before the hash", () => {
    expect(maxSensitivity(["NORMAL", "RESTRICTED"])).toBe("RESTRICTED");
    expect(maxSensitivity(["RESTRICTED", "HIGH_RISK", "NORMAL"])).toBe("HIGH_RISK");
    expect(maxSensitivity([])).toBe("NORMAL");
    expect(sha256NfcHex("e\u0301")).toBe(sha256NfcHex("é"));
    expect(sha256NfcHex("e\u0301")).toHaveLength(64);
  });

  it("copies a prior vector only when the hash and the width match", () => {
    const plan = planEmbeddingCopy(
      [{ textSha256: "aa" }, { textSha256: "bb" }, { textSha256: "aa" }],
      new Map([["aa", [0.2, 0.4]]]),
      2,
    );
    expect(plan.hits).toBe(2);
    expect(plan.missIndexes).toEqual([1]);
    expect(plan.vectors[0]).toEqual([0.2, 0.4]);
    expect(plan.vectors[1]).toBeNull();

    const narrow = planEmbeddingCopy([{ textSha256: "aa" }], new Map([["aa", [1]]]), 2);
    expect(narrow.hits).toBe(0);
    expect(narrow.missIndexes).toEqual([0]);
  });

  it("selects units whose claim ids overlap the restricted set", () => {
    expect(unitOverlapsClaims(["a", "b"], ["b"])).toBe(true);
    expect(unitOverlapsClaims(["c"], ["a", "b"])).toBe(false);
    expect(unitOverlapsClaims([], ["a"])).toBe(false);
    expect(unitOverlapsClaims(["a"], [])).toBe(false);
  });
});
