import { describe, expect, it } from "vitest";
import { feedbackAlreadyNoted } from "../../src/lib/talk/feedback-noted";

describe("feedbackAlreadyNoted", () => {
  it("treats a prior helpful rating as already noted", () => {
    expect(feedbackAlreadyNoted("HELPFUL")).toBe(true);
  });

  it("treats a prior not-right rating as already noted", () => {
    expect(feedbackAlreadyNoted("NOT_RIGHT")).toBe(true);
  });

  it("leaves an unrated reply open for feedback", () => {
    expect(feedbackAlreadyNoted(undefined)).toBe(false);
  });
});
