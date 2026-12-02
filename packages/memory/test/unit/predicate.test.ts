import { describe, expect, it } from "vitest";
import { predicateOf } from "../../src/validate";

describe("predicateOf (M3-13)", () => {
  it("keeps Vietnamese diacritics so distinct predicates stay distinct", () => {
    expect(predicateOf("sống ở")).toBe("sống_ở");
    expect(predicateOf("sáng ở")).toBe("sáng_ở");
    expect(predicateOf("sống ở")).not.toBe(predicateOf("sáng ở"));
    expect(predicateOf("sinh ra")).toBe("sinh_ra");
  });

  it("normalises composed and decomposed forms to one string", () => {
    expect(predicateOf("sống ở")).toBe(predicateOf("sống ở"));
  });

  it("keeps the English shape and rejects empty or too-long predicates", () => {
    expect(predicateOf("Went-to Paris")).toBe("went_to_paris");
    expect(predicateOf("  ?! ")).toBeNull();
    expect(predicateOf("x")).toBeNull();
    expect(predicateOf("a".repeat(65))).toBeNull();
  });
});
