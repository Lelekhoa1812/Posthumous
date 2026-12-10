import { describe, expect, it } from "vitest";
import { BREAK_OFFER_AFTER_MS, breakOfferVisible } from "@/components/talk/use-break-offer";

const base = { active: true, due: true, answered: true, quiet: true, dismissed: false };

describe("breakOfferVisible", () => {
  it("is offered only after the long stretch, once something was asked, in a quiet room", () => {
    expect(breakOfferVisible(base)).toBe(true);
    expect(breakOfferVisible({ ...base, due: false })).toBe(false);
    expect(breakOfferVisible({ ...base, answered: false })).toBe(false);
  });
  it("never lands mid-reply, after dismissal, or once the room has ended", () => {
    expect(breakOfferVisible({ ...base, quiet: false })).toBe(false);
    expect(breakOfferVisible({ ...base, dismissed: true })).toBe(false);
    expect(breakOfferVisible({ ...base, active: false })).toBe(false);
  });
  it("waits half an hour", () => {
    expect(BREAK_OFFER_AFTER_MS).toBe(1_800_000);
  });
});
