import { describe, expect, it } from "vitest";
import { onlineResumeReady } from "../../src/lib/talk/online-resume";

describe("onlineResumeReady", () => {
  it("says the listener can try again once the connection is back", () => {
    expect(onlineResumeReady("network", true, "ready")).toBe(true);
  });

  it("stays quiet while the browser is still offline", () => {
    expect(onlineResumeReady("network", false, "ready")).toBe(false);
  });

  it("does not offer a resume for a different failure", () => {
    expect(onlineResumeReady("turn_failed", true, "ready")).toBe(false);
  });
});
