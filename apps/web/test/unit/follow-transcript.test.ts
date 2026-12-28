import { describe, expect, it } from "vitest";
import { shouldFollowTranscript } from "../../src/lib/talk/follow-transcript";

describe("shouldFollowTranscript", () => {
  it("follows when the reader is already at the end", () => {
    expect(shouldFollowTranscript({ scrollY: 920, innerHeight: 800, scrollHeight: 1720 })).toBe(true);
  });

  it("does not follow when the reader has scrolled up to re-read", () => {
    expect(shouldFollowTranscript({ scrollY: 200, innerHeight: 800, scrollHeight: 1720 })).toBe(false);
  });

  it("follows within a small slack of the end", () => {
    expect(shouldFollowTranscript({ scrollY: 860, innerHeight: 800, scrollHeight: 1720 }, 80)).toBe(true);
  });
});
