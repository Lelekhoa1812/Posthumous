import { describe, expect, it } from "vitest";
import { cancelConfirmed } from "../../src/lib/talk/cancel-confirmed";

describe("cancelConfirmed", () => {
  it("does not treat an ok cancel response as confirmed without a cancelled status", () => {
    expect(cancelConfirmed(true)).toBe(false);
  });

  it("does not treat a failed or missing cancel as confirmed", () => {
    expect(cancelConfirmed(false)).toBe(false);
  });

  it("confirms a stop only when the server says the turn was cancelled", () => {
    expect(cancelConfirmed(true, "cancelled")).toBe(true);
    expect(cancelConfirmed(true, "cancelling")).toBe(false);
    expect(cancelConfirmed(true, "not_processing")).toBe(false);
    expect(cancelConfirmed(true, undefined)).toBe(false);
  });
});
