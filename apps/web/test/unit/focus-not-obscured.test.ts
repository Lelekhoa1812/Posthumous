import { describe, expect, it } from "vitest";
import { focusEntirelyObscured } from "../../../../scripts/ui/focus-not-obscured.mjs";

describe("focusEntirelyObscured", () => {
  it("fails a focused control when every sampled point is covered by another element", () => {
    expect(focusEntirelyObscured([{ self: false }, { self: false }, { self: false }])).toBe(true);
  });

  it("keeps a focused control when at least one sampled point still hits it", () => {
    expect(focusEntirelyObscured([{ self: false }, { self: true }, { self: false }])).toBe(false);
  });

  it("does not treat an empty sample as obscured", () => {
    expect(focusEntirelyObscured([])).toBe(false);
  });
});
