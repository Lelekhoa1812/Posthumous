import { describe, expect, it } from "vitest";
import { COMPOSER_MAX, composerCountVisible, composerRemaining } from "../../src/lib/talk/composer-count";

describe("composerRemaining", () => {
  it("counts characters left against the 500 cap", () => {
    expect(COMPOSER_MAX).toBe(500);
    expect(composerRemaining(470)).toBe(30);
  });

  it("never reports a negative remainder", () => {
    expect(composerRemaining(520)).toBe(0);
  });
});

describe("composerCountVisible", () => {
  it("stays hidden while plenty of room remains", () => {
    expect(composerCountVisible(80)).toBe(false);
  });

  it("shows once 50 or fewer characters remain", () => {
    expect(composerCountVisible(50)).toBe(true);
    expect(composerCountVisible(0)).toBe(true);
  });
});
