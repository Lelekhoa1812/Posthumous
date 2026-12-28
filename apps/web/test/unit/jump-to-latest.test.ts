import { describe, expect, it } from "vitest";
import { jumpToLatestVisible } from "../../src/lib/talk/jump-to-latest";

describe("jumpToLatestVisible", () => {
  it("hides the jump control while the reader is following the end", () => {
    expect(jumpToLatestVisible(true, 2)).toBe(false);
  });

  it("shows the jump control when the reader has scrolled up", () => {
    expect(jumpToLatestVisible(false, 2)).toBe(true);
  });

  it("hides the jump control when there is nothing to jump to", () => {
    expect(jumpToLatestVisible(false, 0)).toBe(false);
  });
});
