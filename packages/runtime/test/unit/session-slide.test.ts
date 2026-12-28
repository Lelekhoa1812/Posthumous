import { describe, expect, it } from "vitest";
import { slideSessionExpiry } from "../../src/session-slide";

describe("slideSessionExpiry", () => {
  it("keeps the session alive for another 30 minutes after a question", () => {
    expect(slideSessionExpiry(1_000, 30).getTime()).toBe(1_000 + 30 * 60_000);
  });
});
