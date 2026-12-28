import { describe, expect, it } from "vitest";
import { waitingAskBlocked } from "../../src/lib/talk/waiting-ask";

describe("waitingAskBlocked", () => {
  it("blocks a new typed question or suggestion while the room is waiting", () => {
    expect(waitingAskBlocked("thinking")).toBe(true);
  });

  it("lets the listener ask when the room is ready", () => {
    expect(waitingAskBlocked("ready")).toBe(false);
  });
});
