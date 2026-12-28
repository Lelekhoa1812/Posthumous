import { describe, expect, it } from "vitest";
import { announceDroppedSpeechDuringRestore, announceKeptSpeechDuringRestore, askAllowedDuringRestore, duckAllowedDuringRestore, handsFreeHoldMuteState, handsFreeIndicatorLine, handsFreeListeningDuringHoldMute, handsFreeListeningDuringRestore, handsFreeRestoreLine, missingAnswerIssue, prefetchAllowedDuringRestore, RESTORE_LOOKUP_MS, repairAllowedDuringRestore, restoreStatusVisible, restoreWritesAllowed, speechAllowedDuringRestore, stopAllowedDuringRestore, streamDropIssue } from "../../src/lib/talk/stream-drop";

describe("streamDropIssue", () => {
  it("treats a drop after the server accepted the question as an unknown outcome", () => {
    expect(streamDropIssue(true)).toBe("turn_unknown");
  });

  it("treats a drop before the server accepted the question as a network failure", () => {
    expect(streamDropIssue(false)).toBe("network");
  });
});

describe("missingAnswerIssue", () => {
  it("treats a clean end after accept and no answer as an unknown outcome", () => {
    expect(missingAnswerIssue(true, null)).toBe("turn_unknown");
  });

  it("keeps turn_failed when the stream ends before accept and no answer arrives", () => {
    expect(missingAnswerIssue(false, null)).toBe("turn_failed");
  });

  it("keeps an already named failure code", () => {
    expect(missingAnswerIssue(true, "network")).toBe("network");
  });
});

describe("stopAllowedDuringRestore", () => {
  it("does not treat Stop as cancelling a restore lookup", () => {
    expect(stopAllowedDuringRestore(true)).toBe(false);
  });

  it("still allows Stop while the question is in flight", () => {
    expect(stopAllowedDuringRestore(false)).toBe(true);
  });
});

describe("askAllowedDuringRestore", () => {
  it("does not start a new question while a restore lookup is in flight", () => {
    expect(askAllowedDuringRestore(true)).toBe(false);
  });

  it("still allows a new question after the lookup finishes", () => {
    expect(askAllowedDuringRestore(false)).toBe(true);
  });
});

describe("speechAllowedDuringRestore", () => {
  it("does not treat hands-free speech as a new question during a restore lookup", () => {
    expect(speechAllowedDuringRestore(true)).toBe(false);
  });

  it("still accepts hands-free speech after the lookup finishes", () => {
    expect(speechAllowedDuringRestore(false)).toBe(true);
  });
});

describe("duckAllowedDuringRestore", () => {
  it("does not lower kept playback while a restore lookup is in flight", () => {
    expect(duckAllowedDuringRestore(true)).toBe(false);
  });

  it("still lowers playback for a possible interruption after the lookup finishes", () => {
    expect(duckAllowedDuringRestore(false)).toBe(true);
  });
});

describe("handsFreeListeningDuringRestore", () => {
  it("does not say hands-free is listening while a restore lookup is in flight", () => {
    expect(handsFreeListeningDuringRestore(true)).toBe(false);
  });

  it("still says hands-free is listening after the lookup finishes", () => {
    expect(handsFreeListeningDuringRestore(false)).toBe(true);
  });
});

describe("handsFreeListeningDuringHoldMute", () => {
  it("does not say hands-free is listening while hold-to-talk is still reading the released words", () => {
    expect(handsFreeListeningDuringHoldMute(false, false, true)).toBe(false);
  });

  it("does not say hands-free is listening while hold-to-talk is opening the microphone", () => {
    expect(handsFreeListeningDuringHoldMute(true, false, false)).toBe(false);
  });

  it("does not say hands-free is listening while hold-to-talk is recording", () => {
    expect(handsFreeListeningDuringHoldMute(false, true, false)).toBe(false);
  });

  it("still says hands-free is listening after hold-to-talk unmutes", () => {
    expect(handsFreeListeningDuringHoldMute(false, false, false)).toBe(true);
  });
});

describe("handsFreeHoldMuteState", () => {
  it("uses a paused indicator colour while hold-to-talk has muted hands-free", () => {
    expect(handsFreeHoldMuteState(true, "listening")).toBe("paused");
  });

  it("keeps the listening colour after hold-to-talk unmutes", () => {
    expect(handsFreeHoldMuteState(false, "listening")).toBe("listening");
  });

  it("is used by the talk room hands-free indicator", async () => {
    const { readFileSync } = await import("node:fs");
    const { resolve } = await import("node:path");
    const talkRoom = readFileSync(resolve(__dirname, "../../src/components/talk/talk-room.tsx"), "utf8");
    expect(talkRoom.includes("handsFreeHoldMuteState(!handsFreeListeningDuringHoldMute(holdMicStarting, phase === \"listening\", holdTranscribing), handsState)")).toBe(true);
    expect(talkRoom.includes("data-state={handsIndicatorState}")).toBe(true);
  });
});

describe("announceKeptSpeechDuringRestore", () => {
  it("announces that spoken words were kept while a restore lookup is in flight", () => {
    expect(announceKeptSpeechDuringRestore(true)).toBe(true);
  });

  it("does not announce kept speech after the lookup finishes", () => {
    expect(announceKeptSpeechDuringRestore(false)).toBe(false);
  });
});

describe("handsFreeRestoreLine", () => {
  it("names restore recovery on the hands-free indicator", () => {
    expect(handsFreeRestoreLine(true, "Thinking about their stories…", "Recovering the previous answer…")).toBe("Recovering the previous answer…");
  });

  it("keeps the thinking sentence after the lookup finishes", () => {
    expect(handsFreeRestoreLine(false, "Thinking about their stories…", "Recovering the previous answer…")).toBe("Thinking about their stories…");
  });

  it("matches a more specific restore note on the hands-free indicator", () => {
    expect(handsFreeRestoreLine(true, "Thinking about their stories…", "Recovering the previous answer…", "Your words are in the composer. The previous answer is still being recovered.")).toBe("Your words are in the composer. The previous answer is still being recovered.");
  });
});

describe("handsFreeIndicatorLine", () => {
  it("names transcription instead of memorial thinking before a question is sent", () => {
    expect(
      handsFreeIndicatorLine(
        false,
        false,
        "Thinking about their stories…",
        "Recovering the previous answer…",
        "Reading your words…",
      ),
    ).toBe("Reading your words…");
  });

  it("keeps the thinking sentence while a question is already waiting", () => {
    expect(
      handsFreeIndicatorLine(
        false,
        true,
        "Thinking about their stories…",
        "Recovering the previous answer…",
        "Reading your words…",
      ),
    ).toBe("Thinking about their stories…");
  });

  it("keeps restore recovery on the indicator while a lookup is in flight", () => {
    expect(
      handsFreeIndicatorLine(
        true,
        true,
        "Thinking about their stories…",
        "Recovering the previous answer…",
        "Reading your words…",
      ),
    ).toBe("Recovering the previous answer…");
  });
});

describe("restoreStatusVisible", () => {
  it("names that the previous answer is being recovered during a restore lookup", () => {
    expect(restoreStatusVisible(true)).toBe(true);
  });

  it("does not name recovery after the lookup finishes", () => {
    expect(restoreStatusVisible(false)).toBe(false);
  });
});

describe("announceDroppedSpeechDuringRestore", () => {
  it("announces that spoken words were not kept when the composer already has text", () => {
    expect(announceDroppedSpeechDuringRestore(true, true)).toBe(true);
  });

  it("does not announce dropped speech when the composer is empty", () => {
    expect(announceDroppedSpeechDuringRestore(true, false)).toBe(false);
  });
});

describe("repairAllowedDuringRestore", () => {
  it("does not replay or stop kept playback for a repair during a restore lookup", () => {
    expect(repairAllowedDuringRestore(true)).toBe(false);
  });

  it("still allows a repair after the lookup finishes", () => {
    expect(repairAllowedDuringRestore(false)).toBe(true);
  });
});

describe("restoreWritesAllowed", () => {
  it("does not write a restore result after the listener has left the room", () => {
    expect(restoreWritesAllowed(true, false)).toBe(false);
  });

  it("does not write a restore result after the turn is no longer current", () => {
    expect(restoreWritesAllowed(false, true)).toBe(false);
  });

  it("writes a restore result while the turn is current and the room is still open", () => {
    expect(restoreWritesAllowed(true, true)).toBe(true);
  });
});

describe("prefetchAllowedDuringRestore", () => {
  it("does not start a speculative prefetch while a restore lookup is in flight", () => {
    expect(prefetchAllowedDuringRestore(true)).toBe(false);
  });

  it("still allows a speculative prefetch after the lookup finishes", () => {
    expect(prefetchAllowedDuringRestore(false)).toBe(true);
  });
});

describe("restore lookup deadline", () => {
  it("stops waiting for a hung restore lookup", () => {
    expect(RESTORE_LOOKUP_MS).toBeGreaterThan(0);
    expect(RESTORE_LOOKUP_MS).toBeLessThanOrEqual(8_000);
  });
});

describe("talk room missing answer", () => {
  it("uses the missing-answer issue when a turn ends with no reply", async () => {
    const { readFileSync } = await import("node:fs");
    const { resolve } = await import("node:path");
    const talkRoom = readFileSync(resolve(__dirname, "../../src/components/talk/talk-room.tsx"), "utf8");
    expect(talkRoom.includes("missingAnswerIssue(accepted, code)")).toBe(true);
    expect(talkRoom.includes("/turns/restore")).toBe(true);
    expect(talkRoom.includes("restoredDropExchange")).toBe(true);
    expect(talkRoom.includes("spokenTurnAfterRestore")).toBe(true);
    expect(talkRoom.includes("draftAfterCommittedRestore")).toBe(true);
    expect(talkRoom.includes("answerReadyNote(current, copy.answerReady, copy.stillWorking, [copy.missed")).toBe(true);
    expect(talkRoom.includes("stopAllowedDuringRestore")).toBe(true);
    expect(talkRoom.includes("dropRestoreIssue")).toBe(true);
    expect(talkRoom.includes("shouldPlayRestoredDrop")).toBe(true);
    expect(talkRoom.includes("keepEarlyPlaybackDuringRestore")).toBe(true);
    expect(talkRoom.includes("askAllowedDuringRestore")).toBe(true);
    expect(talkRoom.includes("speechAllowedDuringRestore")).toBe(true);
    expect(talkRoom.includes("restoreWritesAllowed")).toBe(true);
    expect(talkRoom.includes("mergeAnswerIntoPlayback")).toBe(true);
    expect(talkRoom.includes("stopVoiceOnPageHide")).toBe(true);
    expect(talkRoom.includes("duckAllowedDuringRestore")).toBe(true);
    expect(talkRoom.includes("handsFreeListeningDuringRestore")).toBe(true);
    expect(talkRoom.includes("handsFreeListeningDuringHoldMute(holdMicStarting, phase === \"listening\", holdTranscribing)")).toBe(true);
    expect(talkRoom.includes("copy.handsFreeHoldMuted")).toBe(true);
    expect(talkRoom.includes("announceKeptSpeechDuringRestore")).toBe(true);
    expect(talkRoom.includes("copy.keptDuringRestore")).toBe(true);
    expect(talkRoom.includes("repairAllowedDuringRestore")).toBe(true);
    expect(talkRoom.includes("announceDroppedSpeechDuringRestore")).toBe(true);
    expect(talkRoom.includes("copy.droppedDuringRestore")).toBe(true);
    expect(talkRoom.includes("restoreStatusVisible")).toBe(true);
    expect(talkRoom.includes("copy.recoveringAnswer")).toBe(true);
    expect(talkRoom.includes("handsFreeIndicatorLine")).toBe(true);
    expect(talkRoom.includes("handsFreeIndicatorLine(restoringDrop, phase === \"thinking\", copy.thinking, copy.recoveringAnswer, copy.handsFreeTranscribing, display)")).toBe(true);
    expect(talkRoom.includes("prefetchAllowedDuringRestore")).toBe(true);
    expect(talkRoom.includes("copy.keptDuringRestore, copy.droppedDuringRestore")).toBe(true);
    expect(talkRoom.includes("thinkingNoteVisible")).toBe(true);
    expect(talkRoom.includes("restoreMissNote")).toBe(true);
    expect(talkRoom.includes("copy.copyReplyDone")).toBe(true);
    expect(talkRoom.includes("cancelPrefetch()")).toBe(true);
    expect(talkRoom.includes("AbortSignal.timeout(RESTORE_LOOKUP_MS)")).toBe(true);
  });
});
