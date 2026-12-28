import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { transcriptLive } from "../../src/lib/talk/transcript-live";

const talkRoom = readFileSync(resolve(__dirname, "../../src/components/talk/talk-room.tsx"), "utf8");

describe("transcriptLive", () => {
  it("keeps the transcript quiet while restored history is landing", () => {
    expect(transcriptLive(false, false, false)).toBe("off");
  });

  it("announces new lines when voice is off and restore has settled", () => {
    expect(transcriptLive(false, true, true)).toBe("polite");
  });

  it("keeps the transcript quiet while the memorial voice is on", () => {
    expect(transcriptLive(true, true, true)).toBe("off");
  });
});

describe("talk room restore live mode", () => {
  it("uses transcriptLive so a voice-off reload does not announce restored lines", () => {
    expect(talkRoom.includes("transcriptLive(voiceOn, voiceAvailable, restoreSettled)")).toBe(true);
  });
});
