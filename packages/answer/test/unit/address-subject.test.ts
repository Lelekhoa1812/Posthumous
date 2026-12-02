import { describe, expect, it } from "vitest";
import { addressesSubject } from "../../src/retrieve/terms";

describe("subject address detection (M3-24)", () => {
  it("does not treat English 'me' as addressing the subject", () => {
    expect(addressesSubject("Tell me about the house")).toBe(false);
    expect(addressesSubject("Give me the letter from 1962")).toBe(false);
    expect(addressesSubject("Show me the farm")).toBe(false);
  });

  it("still addresses the subject with Vietnamese mẹ, with its mark", () => {
    expect(addressesSubject("Mẹ ơi, mẹ nấu gì ngày Tết?")).toBe(true);
    expect(addressesSubject("mẹ kể chuyện về làng")).toBe(true);
  });

  it("keeps the existing English and Vietnamese address terms", () => {
    expect(addressesSubject("what did you cook")).toBe(true);
    expect(addressesSubject("bà ơi")).toBe(true);
    expect(addressesSubject("the young tree")).toBe(false);
  });
});
