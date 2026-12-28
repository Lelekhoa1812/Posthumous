import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { offlineAskBlocked, roomOfflineNotice } from "../../src/lib/talk/room-offline";

const talkRoom = readFileSync(resolve(__dirname, "../../src/components/talk/talk-room.tsx"), "utf8");

describe("roomOfflineNotice", () => {
  it("says the room is offline while it is opening", () => {
    expect(roomOfflineNotice(false, "opening", null)).toBe(true);
  });

  it("says the room is offline while a question is being answered", () => {
    expect(roomOfflineNotice(false, "thinking", null)).toBe(true);
  });

  it("says the room is offline while the listener is speaking", () => {
    expect(roomOfflineNotice(false, "listening", null)).toBe(true);
  });

  it("still says the idle room is offline", () => {
    expect(roomOfflineNotice(false, "ready", null)).toBe(true);
  });

  it("stays quiet while the browser is online", () => {
    expect(roomOfflineNotice(true, "thinking", null)).toBe(false);
  });
});

describe("offlineAskBlocked", () => {
  it("blocks a new ask while the browser is offline", () => {
    expect(offlineAskBlocked(false)).toBe(true);
  });

  it("lets a new ask start while the browser is online", () => {
    expect(offlineAskBlocked(true)).toBe(false);
  });
});

describe("talk room offline wiring", () => {
  it("uses the offline notice and refuses a new ask while offline", () => {
    expect(talkRoom.includes("roomOfflineNotice(online, phase, issue)")).toBe(true);
    expect(talkRoom.includes("offlineAskBlocked(online)")).toBe(true);
  });

  it("says the room is offline while opening, thinking, or listening, instead of only the busy line", () => {
    const displayAt = talkRoom.indexOf("const display");
    const display = talkRoom.slice(displayAt, talkRoom.indexOf("const thinkingElapsed"));
    expect(displayAt).toBeGreaterThan(-1);
    expect(display.indexOf("roomOfflineNotice(online, phase, issue)")).toBeGreaterThan(-1);
    expect(display.indexOf("roomOfflineNotice(online, phase, issue)")).toBeLessThan(display.indexOf('phase === "opening"'));
    expect(display.indexOf("roomOfflineNotice(online, phase, issue)")).toBeLessThan(display.indexOf('phase === "thinking"'));
    expect(display.indexOf("roomOfflineNotice(online, phase, issue)")).toBeLessThan(display.indexOf('phase === "listening"'));
  });

  it("does not start hold-to-talk while the browser is offline", () => {
    expect(talkRoom.includes("disabled={!typedAskAllowed(phase, hands.transcribing || holdTranscribing || (handsFreeOn && !hands.active) || closing || originalOpening) || offlineAskBlocked(online) || sessionId === null}")).toBe(true);
  });

  it("does not keep hands-free listening while the browser is offline", () => {
    expect(talkRoom.includes("enabled: handsFreeOn && sessionId !== null && !roomClosed && !offlineAskBlocked(online)")).toBe(true);
  });

  it("does not say the microphone is starting while the browser is offline", () => {
    expect(talkRoom.includes("!handsFreeOn || roomClosed || offlineAskBlocked(online)")).toBe(true);
  });

  it("does not leave starter and suggestion chips tappable while the browser is offline", () => {
    expect(talkRoom.includes("disabled={!typedAskAllowed(phase, hands.transcribing || holdTranscribing || holdMicStarting || (handsFreeOn && !hands.active) || closing || originalOpening) || offlineAskBlocked(online) || sessionId === null}")).toBe(true);
  });

  it("does not leave starter and suggestion chips tappable while Start again is reopening", () => {
    expect(talkRoom.includes("sessionId === null")).toBe(true);
    expect(talkRoom.includes("disabled={!typedAskAllowed(phase, hands.transcribing || holdTranscribing || holdMicStarting || (handsFreeOn && !hands.active) || closing || originalOpening) || offlineAskBlocked(online) || sessionId === null}")).toBe(true);
    expect(talkRoom.includes("if (!typedAskAllowed(phase, hands.transcribing || holdTranscribing || holdMicStarting || (handsFreeOn && !hands.active) || closing || originalOpening) || offlineAskBlocked(online) || sessionId === null) return;")).toBe(true);
  });

  it("does not leave last-visit questions tappable while the browser is offline", () => {
    const visitMemory = readFileSync(resolve(__dirname, "../../src/components/talk/visit-memory.tsx"), "utf8");
    expect(visitMemory.includes("disabled={askBlocked}")).toBe(true);
    expect(talkRoom.includes("askBlocked={offlineAskBlocked(online) || !typedAskAllowed(phase, hands.transcribing || holdTranscribing || holdMicStarting || (handsFreeOn && !hands.active) || closing || originalOpening)}")).toBe(true);
  });
});
