import { describe, expect, it } from "vitest";
import { assertStepUpFresh, isStepUpFresh } from "../../src/step-up.js";
import { ServiceError } from "../../src/errors.js";

describe("step-up freshness", () => {
  const now = Date.UTC(2026, 0, 15, 12, 0, 0);

  it("accepts a timestamp inside the window", () => {
    const verifiedAt = new Date(now - 5 * 60_000).toISOString();
    expect(isStepUpFresh({ stepUp: { verifiedAt } }, now)).toBe(true);
    const live = new Date(Date.now() - 60_000).toISOString();
    expect(() => assertStepUpFresh({ stepUp: { verifiedAt: live } })).not.toThrow();
  });

  it("rejects missing or stale timestamps", () => {
    expect(() => assertStepUpFresh(undefined)).toThrow(ServiceError);
    const stale = new Date(now - 11 * 60_000).toISOString();
    expect(isStepUpFresh({ stepUp: { verifiedAt: stale } }, now)).toBe(false);
    expect(() => assertStepUpFresh({ stepUp: { verifiedAt: stale } })).toThrow(ServiceError);
  });
});