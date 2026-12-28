import { describe, expect, it } from "vitest";
import { failedExchangeNote } from "../../src/lib/talk/failed-note";

const errors = {
  turn_failed: "That question did not finish. Your words are still here, so you can try again.",
  network: "The connection dropped before the answer came. Your words are still here.",
};

describe("failedExchangeNote", () => {
  it("returns nothing for an answered question", () => {
    expect(failedExchangeNote("answered", null, errors, "Paused.")).toBeNull();
  });

  it("shows the failed question's error beside that question", () => {
    expect(failedExchangeNote("failed", "turn_failed", errors, "Paused.")).toBe(
      "That question did not finish. Your words are still here, so you can try again.",
    );
  });

  it("leaves a stopped question to the Stopped mark", () => {
    expect(failedExchangeNote("failed", "turn_cancelled", errors, "Paused.")).toBeNull();
    expect(failedExchangeNote("failed", "turn_stopped", errors, "Paused.")).toBeNull();
  });
});
