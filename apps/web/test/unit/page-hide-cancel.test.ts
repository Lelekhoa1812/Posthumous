import { describe, expect, it } from "vitest";
import { pageHideCancelsTurn } from "../../src/lib/talk/page-hide-cancel";

describe("pageHideCancelsTurn", () => {
  it("cancels a turn that is still being answered when the page is hidden", () => {
    expect(pageHideCancelsTurn("thinking")).toBe(true);
  });

  it("does not cancel when the room is ready", () => {
    expect(pageHideCancelsTurn("ready")).toBe(false);
  });
});
