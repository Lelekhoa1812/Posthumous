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

  it("plans a copy only for hashes the database reports as copyable", () => {
    const plan = planEmbeddingCopy([{ textSha256: "aa" }, { textSha256: "bb" }, { textSha256: "aa" }], new Set(["aa"]));
    expect(plan.hits).toBe(2);
    expect(plan.missIndexes).toEqual([1]);
    expect(plan.copy).toEqual([true, false, true]);

    const none = planEmbeddingCopy([{ textSha256: "aa" }], new Set());
    expect(none.hits).toBe(0);
    expect(none.missIndexes).toEqual([0]);
  });

  it("selects units whose claim ids overlap the restricted set", () => {
    expect(unitOverlapsClaims(["a", "b"], ["b"])).toBe(true);
    expect(unitOverlapsClaims(["c"], ["a", "b"])).toBe(false);
    expect(unitOverlapsClaims([], ["a"])).toBe(false);
    expect(unitOverlapsClaims(["a"], [])).toBe(false);
  });
});
