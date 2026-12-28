import { describe, expect, it } from "vitest";
import { pageHideCancelsTurn, stopVoiceOnPageHide } from "../../src/lib/talk/page-hide-cancel";

describe("pageHideCancelsTurn", () => {
  it("cancels a turn that is still being answered when the page is hidden", () => {
    expect(pageHideCancelsTurn("thinking")).toBe(true);
  });

  it("does not cancel when the room is ready", () => {
    expect(pageHideCancelsTurn("ready")).toBe(false);
  });
});

describe("stopVoiceOnPageHide", () => {
  it("keeps playback running when the page hides during a restore lookup", () => {
    expect(stopVoiceOnPageHide(true)).toBe(false);
  });

  it("still stops playback when the page hides outside a restore lookup", () => {
    expect(stopVoiceOnPageHide(false)).toBe(true);
  });
});
