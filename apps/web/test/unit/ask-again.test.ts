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

  it("hides Ask again while goodbye is waiting or unconfirmed", () => {
    expect(askAgainVisible("turn_cancelled", true, "ready", false, true)).toBe(false);
  });

  it("hides Ask again while check-words is the current listener action", () => {
    expect(askAgainVisible("network", true, "ready", false, false, true)).toBe(false);
  });

  it("hides Ask again while an original recording is opening", () => {
    expect(askAgainVisible("network", true, "ready", false, false, false, true)).toBe(false);
  });

  it("hides Ask again while a leftover-stop current note is the status sentence", () => {
    expect(askAgainVisible("turn_cancelled", true, "ready", false, false, false, false, true)).toBe(false);
  });

  it("is used by the talk room while hands-free is opening the microphone", async () => {
    const { readFileSync } = await import("node:fs");
    const { resolve } = await import("node:path");
    const talkRoom = readFileSync(resolve(__dirname, "../../src/components/talk/talk-room.tsx"), "utf8");
    expect(talkRoom.includes("hands.transcribing || holdTranscribing || holdMicStarting || handsState === \"starting\"")).toBe(true);
  });

  it("is used by the talk room while kept typed words stay after a hold transcript", async () => {
    const { readFileSync } = await import("node:fs");
    const { resolve } = await import("node:path");
    const talkRoom = readFileSync(resolve(__dirname, "../../src/components/talk/talk-room.tsx"), "utf8");
    expect(talkRoom.includes("waitExitNoteActive(note, [copy.checkWords, copy.lateSpokenDropped, copy.lateSpokenKept, copy.originalFailed, copy.missed, copy.handsFreeMicBlocked, copy.handsFreeFailed])")).toBe(true);
  });

  it("is used by the talk room while check-words is the current listener action", async () => {
    const { readFileSync } = await import("node:fs");
    const { resolve } = await import("node:path");
    const talkRoom = readFileSync(resolve(__dirname, "../../src/components/talk/talk-room.tsx"), "utf8");
    expect(talkRoom.includes("waitExitNoteActive(note, [copy.checkWords, copy.lateSpokenDropped, copy.lateSpokenKept, copy.originalFailed, copy.missed, copy.handsFreeMicBlocked, copy.handsFreeFailed])")).toBe(true);
  });

  it("is used by the talk room while goodbye is waiting or unconfirmed", async () => {
    const { readFileSync } = await import("node:fs");
    const { resolve } = await import("node:path");
    const talkRoom = readFileSync(resolve(__dirname, "../../src/components/talk/talk-room.tsx"), "utf8");
    expect(talkRoom.includes("currentNoteOverLeftoverStop(note, issue, [copy.checkWords, copy.micBlocked, copy.originalFailed, copy.goodbyeNotConfirmed, copy.handsFreeMicBlocked, copy.handsFreeFailed, copy.missed, copy.copyReplyDone, copy.copyReplyFailed, copy.quoteReplyKeepDraft, copy.quoteReplyCut, copy.askDifferentlyKeepDraft, copy.voiceFailed, copy.voiceQuota, autoplayCopy.note, copy.misheard, copy.acknowledged, copy.lateSpokenDropped])")).toBe(true);
    expect(talkRoom.includes("setIssue((current) => (leftoverStopIssue(current) ? null : current));")).toBe(true);
  });

  it("is used by the talk room while hands-free or hold-to-talk is still using the microphone", async () => {
    const { readFileSync } = await import("node:fs");
    const { resolve } = await import("node:path");
    const talkRoom = readFileSync(resolve(__dirname, "../../src/components/talk/talk-room.tsx"), "utf8");
    expect(talkRoom.includes("composerWaitActive(composerWait, draft)")).toBe(true);
  });

  it("does not promise that Ask again after an unknown outcome will skip a second ask", () => {
    expect(talkCopy("en").errors.turn_unknown).not.toMatch(/asked twice/i);
    expect(talkCopy("vi").errors.turn_unknown).not.toMatch(/hai lần/i);
    expect(talkCopy("en").errors.turn_unknown).toMatch(/not sure/i);
    expect(talkCopy("vi").errors.turn_unknown).toMatch(/Chưa chắc/);
  });
});
