import { describe, expect, it } from "vitest";
import { idleOfflineNotice } from "../../src/lib/talk/idle-offline";

describe("idleOfflineNotice", () => {
  it("tells the listener the room is offline while they wait to ask", () => {
    expect(idleOfflineNotice(false, "ready", null)).toBe(true);
  });

  it("stays quiet while the browser is online", () => {
    expect(idleOfflineNotice(true, "ready", null)).toBe(false);
  });

  it("does not replace a failure already on screen", () => {
    expect(idleOfflineNotice(false, "ready", "network")).toBe(false);
  });
});
