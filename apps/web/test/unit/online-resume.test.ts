import { describe, expect, it } from "vitest";
import { talkCopy } from "../../src/lib/i18n/talk";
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

  it("does not invite Ask again while that control is hidden", () => {
    expect(onlineResumeReady("network", true, "ready", false)).toBe(false);
  });

  it("names Ask again, the control the room actually offers after a drop", () => {
    expect(talkCopy("en").onlineReady).toContain("Ask that again");
    expect(talkCopy("vi").onlineReady).toContain("Hỏi lại câu đó");
  });

  it("is used by the talk room only while Ask again is offered", async () => {
    const { readFileSync } = await import("node:fs");
    const { resolve } = await import("node:path");
    const talkRoom = readFileSync(resolve(__dirname, "../../src/components/talk/talk-room.tsx"), "utf8");
    expect(talkRoom.includes("onlineResumeReady(issue, online, phase, failedAskAgainOffered)")).toBe(true);
  });
});
