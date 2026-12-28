import { describe, expect, it } from "vitest";
import { typedAskAllowed, waitingAskBlocked } from "../../src/lib/talk/waiting-ask";

describe("waitingAskBlocked", () => {
  it("blocks a new typed question or suggestion while the room is waiting", () => {
    expect(waitingAskBlocked("thinking")).toBe(true);
  });

  it("lets the listener ask when the room is ready", () => {
    expect(waitingAskBlocked("ready")).toBe(false);
  });
});

describe("typedAskAllowed", () => {
  it("blocks a typed question while hands-free is still reading the spoken words", () => {
    expect(typedAskAllowed("ready", true)).toBe(false);
  });

  it("lets the listener ask when the room is ready and transcription has finished", () => {
    expect(typedAskAllowed("ready", false)).toBe(true);
  });

  it("is used by the talk room for typed, chip, retry, and hold-to-talk starts", async () => {
    const { readFileSync } = await import("node:fs");
    const { resolve } = await import("node:path");
    const talkRoom = readFileSync(resolve(__dirname, "../../src/components/talk/talk-room.tsx"), "utf8");
    expect(talkRoom.includes("typedAskAllowed(phase, hands.transcribing)")).toBe(true);
  });
});

describe("lateHandsFreeTranscript", () => {
  it("keeps a waiting question when a late transcript arrives", async () => {
    const { lateHandsFreeTranscript } = await import("../../src/lib/talk/waiting-ask");
    expect(lateHandsFreeTranscript("thinking")).toBe(true);
    expect(lateHandsFreeTranscript("listening")).toBe(true);
    expect(lateHandsFreeTranscript("ready")).toBe(false);
  });

  it("is used by the talk room so a late transcript does not abort the waiting question", async () => {
    const { readFileSync } = await import("node:fs");
    const { resolve } = await import("node:path");
    const talkRoom = readFileSync(resolve(__dirname, "../../src/components/talk/talk-room.tsx"), "utf8");
    expect(talkRoom.includes("lateHandsFreeTranscript(phaseRef.current)")).toBe(true);
    expect(talkRoom.includes("copy.lateSpokenKept")).toBe(true);
    expect(talkRoom.includes("copy.lateSpokenDropped")).toBe(true);
  });
});
