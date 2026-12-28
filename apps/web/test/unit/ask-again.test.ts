import { describe, expect, it } from "vitest";
import { talkCopy } from "../../src/lib/i18n/talk";
import { askAgainVisible } from "../../src/lib/talk/ask-again";

describe("askAgainVisible", () => {
  it("offers Ask again after a confirmed stop", () => {
    expect(askAgainVisible("turn_cancelled", true, "ready")).toBe(true);
  });

  it("offers Ask again after a request conflict so the question can be sent with a new id", () => {
    expect(askAgainVisible("request_conflict", true, "ready")).toBe(true);
  });

  it("offers Ask again after an unknown outcome so the cancelled id is not reused", () => {
    expect(askAgainVisible("turn_unknown", true, "ready")).toBe(true);
  });

  it("offers Ask again after a network drop so the cancelled id is not reused", () => {
    expect(askAgainVisible("network", true, "ready")).toBe(true);
  });

  it("hides Ask again while spoken words are still being read", () => {
    expect(askAgainVisible("turn_cancelled", true, "ready", true)).toBe(false);
  });

  it("is used by the talk room while hands-free or hold-to-talk is still using the microphone", async () => {
    const { readFileSync } = await import("node:fs");
    const { resolve } = await import("node:path");
    const talkRoom = readFileSync(resolve(__dirname, "../../src/components/talk/talk-room.tsx"), "utf8");
    expect(talkRoom.includes("askAgainVisible(issue, true, phase, hands.transcribing || holdTranscribing || holdMicStarting)")).toBe(true);
  });

  it("does not promise that Ask again after an unknown outcome will skip a second ask", () => {
    expect(talkCopy("en").errors.turn_unknown).not.toMatch(/asked twice/i);
    expect(talkCopy("vi").errors.turn_unknown).not.toMatch(/hai lần/i);
    expect(talkCopy("en").errors.turn_unknown).toMatch(/not sure/i);
    expect(talkCopy("vi").errors.turn_unknown).toMatch(/Chưa chắc/);
  });
});
