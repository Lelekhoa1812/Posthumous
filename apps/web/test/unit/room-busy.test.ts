import { describe, expect, it } from "vitest";
import { talkRoomBusy } from "../../src/lib/talk/room-busy";

describe("talkRoomBusy", () => {
  it("is busy while the room is opening", () => {
    expect(talkRoomBusy("opening")).toBe(true);
  });

  it("is busy while a question is being answered", () => {
    expect(talkRoomBusy("thinking")).toBe(true);
  });

  it("is not busy when the listener can ask", () => {
    expect(talkRoomBusy("ready")).toBe(false);
    expect(talkRoomBusy("listening")).toBe(false);
  });

  it("is busy while spoken words are still being read", () => {
    expect(talkRoomBusy("ready", true)).toBe(true);
  });

  it("is used by the talk room while hands-free or hold-to-talk is reading words", async () => {
    const { readFileSync } = await import("node:fs");
    const { resolve } = await import("node:path");
    const talkRoom = readFileSync(resolve(__dirname, "../../src/components/talk/talk-room.tsx"), "utf8");
    expect(talkRoom.includes("talkRoomBusy(phase, hands.transcribing || holdTranscribing || holdMicStarting, originalOpening || closing || handsState === \"starting\")")).toBe(true);
  });

  it("is busy while an original recording is opening or goodbye is being confirmed", () => {
    expect(talkRoomBusy("ready", false, true)).toBe(true);
  });

  it("is used by the talk room during original-clip opening and goodbye confirmation", async () => {
    const { readFileSync } = await import("node:fs");
    const { resolve } = await import("node:path");
    const talkRoom = readFileSync(resolve(__dirname, "../../src/components/talk/talk-room.tsx"), "utf8");
    expect(talkRoom.includes("talkRoomBusy(phase, hands.transcribing || holdTranscribing || holdMicStarting, originalOpening || closing || handsState === \"starting\")")).toBe(true);
  });

  it("is used by the talk room while hands-free is opening the microphone", async () => {
    const { readFileSync } = await import("node:fs");
    const { resolve } = await import("node:path");
    const talkRoom = readFileSync(resolve(__dirname, "../../src/components/talk/talk-room.tsx"), "utf8");
    expect(talkRoom.includes("originalOpening || closing || handsState === \"starting\"")).toBe(true);
  });
});
