import { describe, expect, it } from "vitest";
import { answerReadyNote } from "../../src/lib/talk/answer-ready";

describe("answerReadyNote", () => {
  it("announces that the answer is ready when the status line was empty", () => {
    expect(answerReadyNote("", "The answer is ready.", "Still finding that…")).toBe("The answer is ready.");
  });

  it("replaces the still-working note once the answer is here", () => {
    expect(answerReadyNote("Still finding that…", "The answer is ready.", "Still finding that…")).toBe(
      "The answer is ready.",
    );
  });

  it("keeps a different note the listener still needs", () => {
    expect(answerReadyNote("The quote was cut.", "The answer is ready.", "Still finding that…")).toBe(
      "The quote was cut.",
    );
  });

  it("replaces a restore-speech note once the restored answer is here", () => {
    expect(
      answerReadyNote(
        "Your words are in the composer. The previous answer is still being recovered.",
        "The answer is ready.",
        "Still finding that…",
        ["Your words are in the composer. The previous answer is still being recovered."],
      ),
    ).toBe("The answer is ready.");
  });
});
