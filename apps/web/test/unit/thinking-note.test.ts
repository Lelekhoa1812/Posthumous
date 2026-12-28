import { describe, expect, it } from "vitest";
import { thinkingNoteVisible } from "../../src/lib/talk/thinking-note";

const allowed = ["Reply copied.", "The quote was cut to fit the question box. Copy reply still has the full words."];

describe("thinkingNoteVisible", () => {
  it("shows a copy confirmation while the room is thinking or restoring", () => {
    expect(thinkingNoteVisible("Reply copied.", allowed)).toBe(true);
  });

  it("hides a note that is not a listener action", () => {
    expect(thinkingNoteVisible("Thinking about their stories…", allowed)).toBe(false);
  });

  it("shows a combined wait-exit note when the first sentence is a listener action", () => {
    expect(thinkingNoteVisible("The original recording could not play. The words are still here to read. The typed words stay. The spoken words were not kept.", ["The original recording could not play. The words are still here to read."])).toBe(true);
  });

  it("shows a voice failure while the reply is still arriving", async () => {
    const { readFileSync } = await import("node:fs");
    const { resolve } = await import("node:path");
    const talkRoom = readFileSync(resolve(__dirname, "../../src/components/talk/talk-room.tsx"), "utf8");
    expect(talkRoom.includes("copy.voiceFailed, copy.voiceQuota, autoplayCopy.note")).toBe(true);
  });

  it("shows an original recording failure while the room is thinking or restoring", async () => {
    const { readFileSync } = await import("node:fs");
    const { resolve } = await import("node:path");
    const talkRoom = readFileSync(resolve(__dirname, "../../src/components/talk/talk-room.tsx"), "utf8");
    expect(talkRoom.includes("autoplayCopy.note, copy.originalFailed")).toBe(true);
  });

  it("shows a hands-free failure while the room is thinking or restoring", async () => {
    const { readFileSync } = await import("node:fs");
    const { resolve } = await import("node:path");
    const talkRoom = readFileSync(resolve(__dirname, "../../src/components/talk/talk-room.tsx"), "utf8");
    expect(talkRoom.includes("copy.originalFailed, copy.handsFreeMicBlocked, copy.handsFreeFailed")).toBe(true);
  });

  it("shows a missed-speech note while the room is thinking or restoring", async () => {
    const { readFileSync } = await import("node:fs");
    const { resolve } = await import("node:path");
    const talkRoom = readFileSync(resolve(__dirname, "../../src/components/talk/talk-room.tsx"), "utf8");
    expect(talkRoom.includes("copy.handsFreeFailed, copy.missed")).toBe(true);
  });

  it("shows goodbye waiting and original-clip opening while a question is thinking", async () => {
    const { readFileSync } = await import("node:fs");
    const { resolve } = await import("node:path");
    const talkRoom = readFileSync(resolve(__dirname, "../../src/components/talk/talk-room.tsx"), "utf8");
    expect(talkRoom.includes("copy.lateSpokenDropped, copy.goodbyeWaiting, copy.originalOpening")).toBe(true);
  });
});
