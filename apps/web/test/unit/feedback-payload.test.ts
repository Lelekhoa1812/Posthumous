import { describe, expect, it } from "vitest";
import { TurnFeedbackPayloadSchema } from "@/lib/talk/feedback-payload";

describe("TurnFeedbackPayloadSchema", () => {
  it("accepts a rating, and a closed-list reason only with 'not right'", () => {
    expect(TurnFeedbackPayloadSchema.safeParse({ requestId: "a1b2-c3", rating: "HELPFUL" }).success).toBe(true);
    expect(TurnFeedbackPayloadSchema.safeParse({ requestId: "a1b2-c3", rating: "NOT_RIGHT", reason: "WRONG_FACT" }).success).toBe(true);
    expect(TurnFeedbackPayloadSchema.safeParse({ requestId: "a1b2-c3", rating: "NOT_RIGHT" }).success).toBe(true);
    expect(TurnFeedbackPayloadSchema.safeParse({ requestId: "a1b2-c3", rating: "HELPFUL", reason: "OTHER" }).success).toBe(false);
  });

  it("rejects free text, extra keys and malformed request ids so no content can ride along", () => {
    for (const bad of [
      { requestId: "a1", rating: "NOT_RIGHT", reason: "the story about my uncle was wrong" },
      { requestId: "a1", rating: "NOT_RIGHT", comment: "free text" },
      { requestId: "a1", rating: "NOT_RIGHT", reason: "OTHER", text: "x" },
      { requestId: "has spaces", rating: "HELPFUL" },
      { requestId: "", rating: "HELPFUL" },
      { requestId: "a".repeat(65), rating: "HELPFUL" },
      { requestId: "a1", rating: "FIVE_STARS" },
      { rating: "HELPFUL" },
    ]) {
      expect(TurnFeedbackPayloadSchema.safeParse(bad).success).toBe(false);
    }
  });
});
