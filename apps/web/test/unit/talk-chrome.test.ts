import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { talkChromeVisible } from "../../src/lib/talk/talk-chrome";

const talkRoom = readFileSync(resolve(__dirname, "../../src/components/talk/talk-room.tsx"), "utf8");

describe("talkChromeVisible", () => {
  it("keeps the ask controls on screen while Start again reopens the room", () => {
    expect(talkChromeVisible(false, null, "opening")).toBe(true);
  });

  it("keeps the ask controls on screen once the session is open", () => {
    expect(talkChromeVisible(false, "session-1", "ready")).toBe(true);
  });

  it("hides the ask controls after goodbye", () => {
    expect(talkChromeVisible(true, "session-1", "goodbye")).toBe(false);
  });

  it("hides the ask controls when the room failed to open", () => {
    expect(talkChromeVisible(false, null, "open-failed")).toBe(false);
  });
});

describe("talk room chrome wiring", () => {
  it("uses talkChromeVisible for the hands-free row and the composer", () => {
    expect(talkRoom.includes("talkChromeVisible(ended, sessionId, phase)")).toBe(true);
    expect(talkRoom.includes("{chromeOpen ? (")).toBe(true);
    expect(talkRoom.includes("{!ended && sessionId ? (\n        <form className={styles.composer}")).toBe(false);
  });

  it("does not say hands-free is starting while Start again reopens the room", () => {
    expect(talkRoom.includes("offlineAskBlocked(online) || sessionId === null ? \"off\"")).toBe(true);
  });
});
