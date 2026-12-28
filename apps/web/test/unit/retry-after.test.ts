import { describe, expect, it } from "vitest";
import { rateLimitStatus, retryAfterSeconds, retryWaitLabel, retryWaitRemainingSeconds } from "../../src/lib/talk/retry-after";

describe("retryAfterSeconds", () => {
  it("reads a whole-second Retry-After header", () => {
    expect(retryAfterSeconds("45")).toBe(45);
  });

  it("rounds a fractional wait up to the next second", () => {
    expect(retryAfterSeconds("1.2")).toBe(2);
  });

  it("falls back when the header is missing or not a positive number", () => {
    expect(retryAfterSeconds(null)).toBe(60);
    expect(retryAfterSeconds("")).toBe(60);
    expect(retryAfterSeconds("soon")).toBe(60);
    expect(retryAfterSeconds("0")).toBe(60);
    expect(retryAfterSeconds("-3")).toBe(60);
  });
});

describe("retryWaitRemainingSeconds", () => {
  it("counts whole seconds left until the wait ends", () => {
    expect(retryWaitRemainingSeconds(10_000, 4_100)).toBe(6);
  });

  it("is zero once the wait is over", () => {
    expect(retryWaitRemainingSeconds(10_000, 10_000)).toBe(0);
    expect(retryWaitRemainingSeconds(10_000, 12_000)).toBe(0);
  });
});

describe("retryWaitLabel", () => {
  it("hides the remaining wait once it is over", () => {
    expect(retryWaitLabel(0)).toBeNull();
  });

  it("shows the remaining seconds so the live region can keep the wait sentence still", () => {
    expect(retryWaitLabel(12)).toBe("12s");
  });
});

describe("rateLimitStatus", () => {
  it("keeps the wait sentence while seconds remain", () => {
    expect(rateLimitStatus("Wait, then ask again.", "You can ask again.", 12)).toBe("Wait, then ask again.");
  });

  it("says the listener can ask again once the wait is over", () => {
    expect(rateLimitStatus("Wait, then ask again.", "You can ask again.", 0)).toBe("You can ask again.");
  });
});
