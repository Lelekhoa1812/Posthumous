import { describe, expect, it } from "vitest";
import { thinkingElapsedLabel, thinkingElapsedSeconds, thinkingStatus } from "../../src/lib/talk/thinking-elapsed";

describe("thinkingElapsedSeconds", () => {
  it("counts whole seconds since thinking started", () => {
    expect(thinkingElapsedSeconds(1_000, 4_400)).toBe(3);
  });

  it("stays at zero before the first second", () => {
    expect(thinkingElapsedSeconds(1_000, 1_400)).toBe(0);
  });
});

describe("thinkingStatus", () => {
  it("shows only the thinking line before a second has passed", () => {
    expect(thinkingStatus("Thinking about their stories…", 0)).toBe("Thinking about their stories…");
  });

  it("appends elapsed seconds once thinking has lasted at least one second", () => {
    expect(thinkingStatus("Thinking about their stories…", 12)).toBe("Thinking about their stories… 12s");
  });
});

describe("thinkingElapsedLabel", () => {
  it("hides elapsed seconds before the first second", () => {
    expect(thinkingElapsedLabel(0)).toBeNull();
  });

  it("returns only the elapsed seconds, so the live region can keep the thinking sentence still", () => {
    expect(thinkingElapsedLabel(12)).toBe("12s");
  });
});
