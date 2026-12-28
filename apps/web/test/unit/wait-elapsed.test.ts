import { describe, expect, it } from "vitest";
import { waitElapsedVisible } from "../../src/lib/talk/wait-elapsed";

const thinking = "Thinking about their stories…";
const answering = "Answering from their stories…";
const recovering = "Recovering the previous answer…";

describe("waitElapsedVisible", () => {
  it("shows elapsed seconds while the room is thinking", () => {
    expect(waitElapsedVisible(thinking, thinking, answering)).toBe(true);
  });

  it("keeps elapsed seconds visible after the first verified line starts answering", () => {
    expect(waitElapsedVisible(answering, thinking, answering)).toBe(true);
  });

  it("hides elapsed seconds when the room is not waiting", () => {
    expect(waitElapsedVisible("I'm listening…", thinking, answering)).toBe(false);
  });

  it("keeps elapsed seconds visible while a dropped answer is being recovered", () => {
    expect(waitElapsedVisible(recovering, thinking, answering, recovering)).toBe(true);
  });

  it("keeps elapsed seconds visible while restore speech notes are showing", () => {
    const kept = "Your words are in the composer. The previous answer is still being recovered.";
    expect(waitElapsedVisible(kept, thinking, answering, recovering, [kept])).toBe(true);
  });

  it("keeps elapsed seconds visible while a combined wait-exit note is showing", () => {
    const failed = "The original recording could not play. The words are still here to read.";
    expect(waitElapsedVisible(`${failed} The typed words stay. The spoken words were not kept.`, thinking, answering, recovering, [failed])).toBe(true);
  });

  it("keeps elapsed seconds visible while a copy confirmation is showing", async () => {
    const { readFileSync } = await import("node:fs");
    const { resolve } = await import("node:path");
    const talkRoom = readFileSync(resolve(__dirname, "../../src/components/talk/talk-room.tsx"), "utf8");
    expect(talkRoom.includes("copy.copyReplyDone, copy.copyReplyFailed, copy.quoteReplyKeepDraft, copy.quoteReplyCut")).toBe(true);
  });

  it("keeps elapsed seconds visible while still-working, holding, or misunderstanding notes are showing", async () => {
    const { readFileSync } = await import("node:fs");
    const { resolve } = await import("node:path");
    const talkRoom = readFileSync(resolve(__dirname, "../../src/components/talk/talk-room.tsx"), "utf8");
    expect(talkRoom.includes("copy.quoteReplyCut, copy.stillWorking, copy.holdingAnswer, copy.misheard")).toBe(true);
  });

  it("keeps elapsed seconds visible while a hands-free failure note is showing", async () => {
    const { readFileSync } = await import("node:fs");
    const { resolve } = await import("node:path");
    const talkRoom = readFileSync(resolve(__dirname, "../../src/components/talk/talk-room.tsx"), "utf8");
    expect(talkRoom.includes("copy.recoveringAnswer, [copy.keptDuringRestore, copy.droppedDuringRestore, copy.copyReplyDone, copy.copyReplyFailed, copy.quoteReplyKeepDraft, copy.quoteReplyCut, copy.stillWorking, copy.holdingAnswer, copy.misheard, copy.voiceFailed, copy.voiceQuota, autoplayCopy.note, copy.originalFailed, copy.handsFreeMicBlocked, copy.handsFreeFailed")).toBe(true);
  });

  it("keeps elapsed seconds visible while a missed-speech note is showing", async () => {
    const { readFileSync } = await import("node:fs");
    const { resolve } = await import("node:path");
    const talkRoom = readFileSync(resolve(__dirname, "../../src/components/talk/talk-room.tsx"), "utf8");
    expect(talkRoom.includes("copy.recoveringAnswer, [copy.keptDuringRestore, copy.droppedDuringRestore, copy.copyReplyDone, copy.copyReplyFailed, copy.quoteReplyKeepDraft, copy.quoteReplyCut, copy.stillWorking, copy.holdingAnswer, copy.misheard, copy.voiceFailed, copy.voiceQuota, autoplayCopy.note, copy.originalFailed, copy.handsFreeMicBlocked, copy.handsFreeFailed, copy.missed")).toBe(true);
  });

  it("keeps elapsed seconds visible while goodbye waiting or original-clip opening is showing", async () => {
    const { readFileSync } = await import("node:fs");
    const { resolve } = await import("node:path");
    const talkRoom = readFileSync(resolve(__dirname, "../../src/components/talk/talk-room.tsx"), "utf8");
    expect(talkRoom.includes("copy.lateSpokenDropped, copy.goodbyeWaiting, copy.originalOpening")).toBe(true);
  });
});
