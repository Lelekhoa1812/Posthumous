import { describe, expect, it } from "vitest";
import { cancelConfirmed } from "../../src/lib/talk/cancel-confirmed";

describe("cancelConfirmed", () => {
  it("treats an ok cancel response as confirmed", () => {
    expect(cancelConfirmed(true)).toBe(true);
  });

  it("does not treat a failed or missing cancel as confirmed", () => {
    expect(cancelConfirmed(false)).toBe(false);
  });
});
