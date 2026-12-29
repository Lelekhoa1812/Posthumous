import { describe, expect, it } from "vitest";
import { askAllowedDuringHoldWait, autoplayRecoveryNoteCleared, composerWaitActive, composerWaitNoteCleared, currentNoteOverLeftoverStop, handsFreeTranscribeVisible, holdButtonLabel, holdReleaseClearsWait, leftoverStopIssue, typedAskAllowed, waitExitNoteActive, waitingAskBlocked } from "../../src/lib/talk/waiting-ask";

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
    expect(talkRoom.includes("typedAskAllowed(phase, hands.transcribing || holdTranscribing || holdMicStarting || (handsFreeOn && !hands.active) || closing || originalOpening)")).toBe(true);
  });

  it("is used by the talk room so spoken asks wait while an original recording is opening", async () => {
    const { readFileSync } = await import("node:fs");
    const { resolve } = await import("node:path");
    const talkRoom = readFileSync(resolve(__dirname, "../../src/components/talk/talk-room.tsx"), "utf8");
    expect(talkRoom.includes("if (originalOpeningRef.current) return;")).toBe(true);
  });

  it("is used by the talk room so spoken words stay while goodbye is being confirmed", async () => {
    const { readFileSync } = await import("node:fs");
    const { resolve } = await import("node:path");
    const talkRoom = readFileSync(resolve(__dirname, "../../src/components/talk/talk-room.tsx"), "utf8");
    expect(talkRoom.includes("if (closingRef.current) {\n        pendingSpokenTurnRef.current = null;")).toBe(true);
  });

  it("is used by the talk room so original-clip opening stays named after spoken words are kept", async () => {
    const { readFileSync } = await import("node:fs");
    const { resolve } = await import("node:path");
    const talkRoom = readFileSync(resolve(__dirname, "../../src/components/talk/talk-room.tsx"), "utf8");
    expect(talkRoom.includes("if (originalOpeningRef.current) {\n        pendingSpokenTurnRef.current = null;\n        if (draftRef.current.trim()) droppedSpokenDuringWaitRef.current = true;\n        setDraft((current) => (current.trim() ? current : text));\n        setNote(copy.originalOpening);")).toBe(true);
  });

  it("is used by the talk room so a hold transcript keeps the goodbye-waiting sentence", async () => {
    const { readFileSync } = await import("node:fs");
    const { resolve } = await import("node:path");
    const talkRoom = readFileSync(resolve(__dirname, "../../src/components/talk/talk-room.tsx"), "utf8");
    expect(talkRoom.includes("if (closingRef.current) {\n        if (occupied) droppedSpokenDuringWaitRef.current = true;\n        setDraft((current) => holdTranscriptDraft(current, transcript));\n        setNote(copy.goodbyeWaiting);")).toBe(true);
  });

  it("is used by the talk room so a hold transcript keeps the original-opening sentence", async () => {
    const { readFileSync } = await import("node:fs");
    const { resolve } = await import("node:path");
    const talkRoom = readFileSync(resolve(__dirname, "../../src/components/talk/talk-room.tsx"), "utf8");
    expect(talkRoom.includes("if (originalOpeningRef.current) {\n        if (occupied) droppedSpokenDuringWaitRef.current = true;\n        setDraft((current) => holdTranscriptDraft(current, transcript));\n        setNote(copy.originalOpening);")).toBe(true);
  });

  it("is used by the talk room so an original recording waits while goodbye is being confirmed", async () => {
    const { readFileSync } = await import("node:fs");
    const { resolve } = await import("node:path");
    const talkRoom = readFileSync(resolve(__dirname, "../../src/components/talk/talk-room.tsx"), "utf8");
    expect(talkRoom.includes("if (playingOriginal === turnId) {\n      stopOriginalClip();\n      return;\n    }\n    if (closingRef.current) return;")).toBe(true);
  });

  it("is used by the talk room so hands-free toggle keeps a named goodbye or original-opening wait", async () => {
    const { readFileSync } = await import("node:fs");
    const { resolve } = await import("node:path");
    const talkRoom = readFileSync(resolve(__dirname, "../../src/components/talk/talk-room.tsx"), "utf8");
    expect(talkRoom.includes("setNote(closingRef.current ? copy.goodbyeWaiting : originalOpeningRef.current ? copy.originalOpening : \"\");")).toBe(true);
  });

  it("is used by the talk room so copy and quote keep a named goodbye or original-opening wait", async () => {
    const { readFileSync } = await import("node:fs");
    const { resolve } = await import("node:path");
    const talkRoom = readFileSync(resolve(__dirname, "../../src/components/talk/talk-room.tsx"), "utf8");
    expect(talkRoom.includes("setNote(closingRef.current ? copy.goodbyeWaiting : originalOpeningRef.current ? copy.originalOpening : copy.copyReplyDone);")).toBe(true);
  });

  it("is used by the talk room so dropped spoken words during a named wait are recorded", async () => {
    const { readFileSync } = await import("node:fs");
    const { resolve } = await import("node:path");
    const talkRoom = readFileSync(resolve(__dirname, "../../src/components/talk/talk-room.tsx"), "utf8");
    expect(talkRoom.includes("if (draftRef.current.trim()) droppedSpokenDuringWaitRef.current = true;")).toBe(true);
  });

  it("is used by the talk room so an unconfirmed goodbye still names that goodbye was not confirmed", async () => {
    const { readFileSync } = await import("node:fs");
    const { resolve } = await import("node:path");
    const talkRoom = readFileSync(resolve(__dirname, "../../src/components/talk/talk-room.tsx"), "utf8");
    expect(talkRoom.includes("copy.goodbyeNotConfirmed")).toBe(true);
  });

  it("is used by the talk room so an unconfirmed goodbye names both the failed goodbye and dropped spoken words", async () => {
    const { readFileSync } = await import("node:fs");
    const { resolve } = await import("node:path");
    const talkRoom = readFileSync(resolve(__dirname, "../../src/components/talk/talk-room.tsx"), "utf8");
    expect(talkRoom.includes("setNote(extras.length ? `${copy.goodbyeNotConfirmed} ${extras.join(\" \")}` : copy.goodbyeNotConfirmed);")).toBe(true);
  });

  it("is used by the talk room so a missed transcript keeps a named goodbye or original-opening wait", async () => {
    const { readFileSync } = await import("node:fs");
    const { resolve } = await import("node:path");
    const talkRoom = readFileSync(resolve(__dirname, "../../src/components/talk/talk-room.tsx"), "utf8");
    expect(talkRoom.includes("if (closingRef.current || originalOpeningRef.current) {\n      missedDuringWaitRef.current = true;\n      setNote(closingRef.current ? copy.goodbyeWaiting : copy.originalOpening);\n      return;\n    }\n    showTimedNote(copy.missed, MISSED_NOTE_CLEAR_MS);")).toBe(true);
  });

  it("is used by the talk room so a named wait stays on the status line while spoken words are being read", async () => {
    const { readFileSync } = await import("node:fs");
    const { resolve } = await import("node:path");
    const talkRoom = readFileSync(resolve(__dirname, "../../src/components/talk/talk-room.tsx"), "utf8");
    expect(talkRoom.includes("thinkingNoteVisible(note, [copy.originalOpening, copy.goodbyeWaiting])\n                ? note\n              : holdTranscribeVisible(holdTranscribing, phase) || handsFreeTranscribeVisible(hands.transcribing, phase)")).toBe(true);
  });

  it("is used by the talk room so original-clip fail names spoken words dropped during that opening", async () => {
    const { readFileSync } = await import("node:fs");
    const { resolve } = await import("node:path");
    const talkRoom = readFileSync(resolve(__dirname, "../../src/components/talk/talk-room.tsx"), "utf8");
    expect(talkRoom.includes("copy.lateSpokenDropped")).toBe(true);
  });

  it("is used by the talk room so original-clip fail names both the failed clip and dropped spoken words", async () => {
    const { readFileSync } = await import("node:fs");
    const { resolve } = await import("node:path");
    const talkRoom = readFileSync(resolve(__dirname, "../../src/components/talk/talk-room.tsx"), "utf8");
    expect(talkRoom.includes("setNote(extras.length ? `${copy.originalFailed} ${extras.join(\" \")}` : copy.originalFailed);")).toBe(true);
  });

  it("is used by the talk room so a missed transcript during a named wait is recorded", async () => {
    const { readFileSync } = await import("node:fs");
    const { resolve } = await import("node:path");
    const talkRoom = readFileSync(resolve(__dirname, "../../src/components/talk/talk-room.tsx"), "utf8");
    expect(talkRoom.includes("missedDuringWaitRef.current = true;")).toBe(true);
  });

  it("is used by the talk room so a successful Hear again resume does not keep a recorded autoplay block", async () => {
    const { readFileSync } = await import("node:fs");
    const { resolve } = await import("node:path");
    const talkRoom = readFileSync(resolve(__dirname, "../../src/components/talk/talk-room.tsx"), "utf8");
    expect(talkRoom.includes("if (failedDuringWaitRef.current === autoplayCopy.note) failedDuringWaitRef.current = null;")).toBe(true);
  });

  it("is used by the talk room so a hands-free failure during a named wait is recorded", async () => {
    const { readFileSync } = await import("node:fs");
    const { resolve } = await import("node:path");
    const talkRoom = readFileSync(resolve(__dirname, "../../src/components/talk/talk-room.tsx"), "utf8");
    expect(talkRoom.includes("failedDuringWaitRef.current = reason === \"mic\" ? copy.handsFreeMicBlocked : copy.handsFreeFailed;")).toBe(true);
  });

  it("is used by the talk room so listening still names an original-opening wait", async () => {
    const { readFileSync } = await import("node:fs");
    const { resolve } = await import("node:path");
    const talkRoom = readFileSync(resolve(__dirname, "../../src/components/talk/talk-room.tsx"), "utf8");
    expect(talkRoom.includes("waitExitNoteActive(note, [copy.lateSpokenKeptListening, copy.lateSpokenDropped, copy.originalOpening, copy.goodbyeWaiting, copy.originalFailed]) ? note : copy.listening")).toBe(true);
  });

  it("is used by the talk room so the silence nudge waits during goodbye, original-clip opening, and hands-free start", async () => {
    const { readFileSync } = await import("node:fs");
    const { resolve } = await import("node:path");
    const talkRoom = readFileSync(resolve(__dirname, "../../src/components/talk/talk-room.tsx"), "utf8");
    expect(talkRoom.includes("!holdMicStarting &&\n    !originalOpening &&\n    !closing &&\n    handsState !== \"starting\" &&\n    draft.trim() === \"\";")).toBe(true);
  });

  it("is used by the talk room so a second Play tap during opening keeps recorded wait extras", async () => {
    const { readFileSync } = await import("node:fs");
    const { resolve } = await import("node:path");
    const talkRoom = readFileSync(resolve(__dirname, "../../src/components/talk/talk-room.tsx"), "utf8");
    expect(talkRoom.includes("if (closingRef.current) return;\n    if (originalOpeningRef.current) stopAiPlayback();\n    else stopVoice();")).toBe(true);
  });

  it("is used by the talk room so a second Play tap during opening stops AI playback without clearing extras", async () => {
    const { readFileSync } = await import("node:fs");
    const { resolve } = await import("node:path");
    const talkRoom = readFileSync(resolve(__dirname, "../../src/components/talk/talk-room.tsx"), "utf8");
    expect(talkRoom.includes("if (originalOpeningRef.current) stopAiPlayback();\n    else stopVoice();")).toBe(true);
  });

  it("is used by the talk room so Hear again stops a playing original recording", async () => {
    const { readFileSync } = await import("node:fs");
    const { resolve } = await import("node:path");
    const talkRoom = readFileSync(resolve(__dirname, "../../src/components/talk/talk-room.tsx"), "utf8");
    const start = talkRoom.indexOf("function hearAgain");
    const end = talkRoom.indexOf("function choosePace");
    const hear = talkRoom.slice(start, end);
    expect(hear.includes("if (speaking !== null || playingOriginal !== null) stopVoice();")).toBe(true);
  });

  it("is used by the talk room so a spoken repair stops a playing original recording", async () => {
    const { readFileSync } = await import("node:fs");
    const { resolve } = await import("node:path");
    const talkRoom = readFileSync(resolve(__dirname, "../../src/components/talk/talk-room.tsx"), "utf8");
    const start = talkRoom.indexOf("function routeRepair");
    const end = talkRoom.indexOf("function routeComplaint");
    const repair = talkRoom.slice(start, end);
    expect(repair.includes("else if (playingOriginal !== null) stopOriginalClip();")).toBe(true);
  });

  it("is used by the talk room so original-clip playback start stops AI playback", async () => {
    const { readFileSync } = await import("node:fs");
    const { resolve } = await import("node:path");
    const talkRoom = readFileSync(resolve(__dirname, "../../src/components/talk/talk-room.tsx"), "utf8");
    expect(talkRoom.includes("setPlayingOriginal(turnId);\n      if (failedDuringWaitRef.current === autoplayCopy.note) failedDuringWaitRef.current = null;\n      stopAiPlayback();\n      markOriginalOpening(false);")).toBe(true);
  });

  it("is used by the talk room so answer playback start stops a playing original recording", async () => {
    const { readFileSync } = await import("node:fs");
    const { resolve } = await import("node:path");
    const talkRoom = readFileSync(resolve(__dirname, "../../src/components/talk/talk-room.tsx"), "utf8");
    const start = talkRoom.indexOf("async function playAnswer");
    const end = talkRoom.indexOf("function resumeBlockedPlayback");
    const play = talkRoom.slice(start, end);
    expect(play.includes("if (originalAudio.current && !originalAudio.current.paused) stopOriginalClip();")).toBe(true);
  });

  it("is used by the talk room so original-clip start drops a recorded autoplay extra", async () => {
    const { readFileSync } = await import("node:fs");
    const { resolve } = await import("node:path");
    const talkRoom = readFileSync(resolve(__dirname, "../../src/components/talk/talk-room.tsx"), "utf8");
    expect(talkRoom.includes("if (failedDuringWaitRef.current === autoplayCopy.note) failedDuringWaitRef.current = null;\n      stopAiPlayback();")).toBe(true);
  });

  it("is used by the talk room so stopping AI playback drops a recorded autoplay extra", async () => {
    const { readFileSync } = await import("node:fs");
    const { resolve } = await import("node:path");
    const talkRoom = readFileSync(resolve(__dirname, "../../src/components/talk/talk-room.tsx"), "utf8");
    const start = talkRoom.indexOf("function stopAiPlayback");
    const end = talkRoom.indexOf("function stopVoice");
    const stop = talkRoom.slice(start, end);
    expect(stop.includes("setBlockedPlayback(null);\n    if (failedDuringWaitRef.current === autoplayCopy.note) failedDuringWaitRef.current = null;")).toBe(true);
  });

  it("is used by the talk room so answer playback start drops a recorded autoplay extra", async () => {
    const { readFileSync } = await import("node:fs");
    const { resolve } = await import("node:path");
    const talkRoom = readFileSync(resolve(__dirname, "../../src/components/talk/talk-room.tsx"), "utf8");
    const start = talkRoom.indexOf("async function playAnswer");
    const end = talkRoom.indexOf("function resumeBlockedPlayback");
    const play = talkRoom.slice(start, end);
    expect(play.includes("setBlockedPlayback(null);\n    if (failedDuringWaitRef.current === autoplayCopy.note) failedDuringWaitRef.current = null;")).toBe(true);
  });

  it("is used by the talk room so stopVoice drops a recorded autoplay extra before naming original-clip wait extras", async () => {
    const { readFileSync } = await import("node:fs");
    const { resolve } = await import("node:path");
    const talkRoom = readFileSync(resolve(__dirname, "../../src/components/talk/talk-room.tsx"), "utf8");
    expect(talkRoom.includes("function stopVoice() {\n    stopAiPlayback();\n    stopOriginalClip();\n  }")).toBe(true);
  });

  it("is used by the talk room so stopping AI playback clears the autoplay recovery note", async () => {
    const { readFileSync } = await import("node:fs");
    const { resolve } = await import("node:path");
    const talkRoom = readFileSync(resolve(__dirname, "../../src/components/talk/talk-room.tsx"), "utf8");
    const start = talkRoom.indexOf("function stopAiPlayback");
    const end = talkRoom.indexOf("function stopVoice");
    const stop = talkRoom.slice(start, end);
    expect(stop.includes("setBlockedPlayback(null);\n    if (failedDuringWaitRef.current === autoplayCopy.note) failedDuringWaitRef.current = null;\n    setNote((current) => autoplayRecoveryNoteCleared(current, autoplayCopy.note));")).toBe(true);
  });

  it("is used by the talk room so answer playback start clears the autoplay recovery note", async () => {
    const { readFileSync } = await import("node:fs");
    const { resolve } = await import("node:path");
    const talkRoom = readFileSync(resolve(__dirname, "../../src/components/talk/talk-room.tsx"), "utf8");
    const start = talkRoom.indexOf("async function playAnswer");
    const end = talkRoom.indexOf("function resumeBlockedPlayback");
    const play = talkRoom.slice(start, end);
    expect(play.includes("setBlockedPlayback(null);\n    if (failedDuringWaitRef.current === autoplayCopy.note) failedDuringWaitRef.current = null;\n    setNote((current) => autoplayRecoveryNoteCleared(current, autoplayCopy.note));")).toBe(true);
  });

describe("autoplayRecoveryNoteCleared", () => {
  it("clears an exact autoplay recovery note", () => {
    expect(autoplayRecoveryNoteCleared("Autoplay was blocked by your browser. Select Play reply to hear it.", "Autoplay was blocked by your browser. Select Play reply to hear it.")).toBe("");
  });

  it("keeps an original-fail sentence after stripping a concatenated autoplay recovery note", () => {
    expect(autoplayRecoveryNoteCleared("The original recording could not play. The words are still here to read. Autoplay was blocked by your browser. Select Play reply to hear it.", "Autoplay was blocked by your browser. Select Play reply to hear it.")).toBe("The original recording could not play. The words are still here to read.");
  });

  it("keeps an unconfirmed-goodbye sentence after stripping a concatenated autoplay recovery note", () => {
    expect(autoplayRecoveryNoteCleared("We could not confirm the goodbye yet. Try again. Autoplay was blocked by your browser. Select Play reply to hear it.", "Autoplay was blocked by your browser. Select Play reply to hear it.")).toBe("We could not confirm the goodbye yet. Try again.");
  });

  it("is used by the talk room so stopping AI playback strips a concatenated autoplay recovery note", async () => {
    const { readFileSync } = await import("node:fs");
    const { resolve } = await import("node:path");
    const talkRoom = readFileSync(resolve(__dirname, "../../src/components/talk/talk-room.tsx"), "utf8");
    const start = talkRoom.indexOf("function stopAiPlayback");
    const end = talkRoom.indexOf("function stopVoice");
    const stop = talkRoom.slice(start, end);
    expect(stop.includes("setNote((current) => autoplayRecoveryNoteCleared(current, autoplayCopy.note));")).toBe(true);
  });

  it("is used by the talk room so answer playback start strips a concatenated autoplay recovery note", async () => {
    const { readFileSync } = await import("node:fs");
    const { resolve } = await import("node:path");
    const talkRoom = readFileSync(resolve(__dirname, "../../src/components/talk/talk-room.tsx"), "utf8");
    const start = talkRoom.indexOf("async function playAnswer");
    const end = talkRoom.indexOf("function resumeBlockedPlayback");
    const play = talkRoom.slice(start, end);
    expect(play.includes("setNote((current) => autoplayRecoveryNoteCleared(current, autoplayCopy.note));")).toBe(true);
  });

  it("is used by the talk room so a Play reply tap strips a concatenated autoplay recovery note", async () => {
    const { readFileSync } = await import("node:fs");
    const { resolve } = await import("node:path");
    const talkRoom = readFileSync(resolve(__dirname, "../../src/components/talk/talk-room.tsx"), "utf8");
    const start = talkRoom.indexOf("function resumeBlockedPlayback");
    const end = talkRoom.indexOf("function ", start + 1);
    const resume = talkRoom.slice(start, end === -1 ? undefined : end);
    expect(resume.includes("setNote((current) => (closingRef.current ? copy.goodbyeWaiting : originalOpeningRef.current ? copy.originalOpening : autoplayRecoveryNoteCleared(current, autoplayCopy.note)));")).toBe(true);
  });
});

  it("is used by the talk room so goodbye keeps Saying goodbye when original-clip extras were recorded", async () => {
    const { readFileSync } = await import("node:fs");
    const { resolve } = await import("node:path");
    const talkRoom = readFileSync(resolve(__dirname, "../../src/components/talk/talk-room.tsx"), "utf8");
    expect(talkRoom.includes("const nameOriginalWaitExit = () => {\n    if (closingRef.current) return;")).toBe(true);
  });

  it("is used by the talk room so stopping an opening original recording names wait extras", async () => {
    const { readFileSync } = await import("node:fs");
    const { resolve } = await import("node:path");
    const talkRoom = readFileSync(resolve(__dirname, "../../src/components/talk/talk-room.tsx"), "utf8");
    expect(talkRoom.includes("function stopOriginalClip() {\n    originalRun.current += 1;\n    if (originalAudio.current) {\n      originalAudio.current.pause();\n      originalAudio.current.currentTime = 0;\n    }\n    setPlayingOriginal(null);\n    markOriginalOpening(false);\n    nameOriginalWaitExit();")).toBe(true);
  });

  it("is used by the talk room so hands-free failure keeps a named goodbye or original-opening wait", async () => {
    const { readFileSync } = await import("node:fs");
    const { resolve } = await import("node:path");
    const talkRoom = readFileSync(resolve(__dirname, "../../src/components/talk/talk-room.tsx"), "utf8");
    expect(talkRoom.includes("setNote(closingRef.current ? copy.goodbyeWaiting : originalOpeningRef.current ? copy.originalOpening : reason === \"mic\" ? copy.handsFreeMicBlocked : copy.handsFreeFailed);")).toBe(true);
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

describe("holdTranscribeVisible", () => {
  it("names hold-to-talk transcription after release while the room is ready", async () => {
    const { holdTranscribeVisible } = await import("../../src/lib/talk/waiting-ask");
    expect(holdTranscribeVisible(true, "ready")).toBe(true);
  });

  it("does not name hold-to-talk transcription when the room is idle", async () => {
    const { holdTranscribeVisible } = await import("../../src/lib/talk/waiting-ask");
    expect(holdTranscribeVisible(false, "ready")).toBe(false);
  });

  it("ignores a stale hold-to-talk transcript after a later hold started", async () => {
    const { holdTranscriptCurrent } = await import("../../src/lib/talk/waiting-ask");
    expect(holdTranscriptCurrent(1, 2)).toBe(false);
    expect(holdTranscriptCurrent(2, 2)).toBe(true);
  });

  it("is used by the talk room after hold-to-talk release", async () => {
    const { readFileSync } = await import("node:fs");
    const { resolve } = await import("node:path");
    const talkRoom = readFileSync(resolve(__dirname, "../../src/components/talk/talk-room.tsx"), "utf8");
    expect(talkRoom.includes("holdTranscribeVisible(holdTranscribing, phase)")).toBe(true);
    expect(talkRoom.includes("holdTranscriptCurrent(started, holdSeq.current)")).toBe(true);
    expect(talkRoom.includes("copy.handsFreeTranscribing")).toBe(true);
  });
});

describe("holdTranscriptDraft", () => {
  it("keeps typed words when a hold-to-talk transcript arrives", async () => {
    const { holdTranscriptDraft } = await import("../../src/lib/talk/waiting-ask");
    expect(holdTranscriptDraft("typed follow-up", "spoken words")).toBe("typed follow-up");
  });

  it("uses the transcript when the composer is empty", async () => {
    const { holdTranscriptDraft } = await import("../../src/lib/talk/waiting-ask");
    expect(holdTranscriptDraft("", "spoken words")).toBe("spoken words");
  });

  it("is used by the talk room when a hold-to-talk transcript arrives", async () => {
    const { readFileSync } = await import("node:fs");
    const { resolve } = await import("node:path");
    const talkRoom = readFileSync(resolve(__dirname, "../../src/components/talk/talk-room.tsx"), "utf8");
    expect(talkRoom.includes("holdTranscriptDraft(current, transcript)")).toBe(true);
    expect(talkRoom.includes("occupied ? copy.lateSpokenDropped : copy.checkWords")).toBe(true);
  });
});

describe("hold transcription ask lock", () => {
  it("blocks a second ask while hold-to-talk is still reading the released words", async () => {
    const { readFileSync } = await import("node:fs");
    const { resolve } = await import("node:path");
    const talkRoom = readFileSync(resolve(__dirname, "../../src/components/talk/talk-room.tsx"), "utf8");
    expect(talkRoom.includes("typedAskAllowed(phase, hands.transcribing || holdTranscribing || holdMicStarting || (handsFreeOn && !hands.active) || closing || originalOpening)")).toBe(true);
  });
});

describe("hold transcription mute", () => {
  it("keeps hands-free muted until hold-to-talk transcription finishes", async () => {
    const { readFileSync } = await import("node:fs");
    const { resolve } = await import("node:path");
    const talkRoom = readFileSync(resolve(__dirname, "../../src/components/talk/talk-room.tsx"), "utf8");
    const start = talkRoom.indexOf("async function finishRecording");
    const end = talkRoom.indexOf("async function startListen");
    const finish = talkRoom.slice(start, end);
    expect(finish.indexOf("setMuted(false)")).toBeGreaterThan(finish.indexOf("/transcribe"));
  });
});

describe("lateSpokenKeptNote", () => {
  it("names a recording when late spoken words arrive while hold-to-talk is listening", async () => {
    const { lateSpokenKeptNote } = await import("../../src/lib/talk/waiting-ask");
    expect(lateSpokenKeptNote("listening", "waiting stays", "recording stays")).toBe("recording stays");
  });

  it("keeps the waiting-question sentence when a question is already waiting", async () => {
    const { lateSpokenKeptNote } = await import("../../src/lib/talk/waiting-ask");
    expect(lateSpokenKeptNote("thinking", "waiting stays", "recording stays")).toBe("waiting stays");
  });

  it("is used by the talk room and shown on the listening status line", async () => {
    const { readFileSync } = await import("node:fs");
    const { resolve } = await import("node:path");
    const talkRoom = readFileSync(resolve(__dirname, "../../src/components/talk/talk-room.tsx"), "utf8");
    expect(talkRoom.includes("lateSpokenKeptNote(phaseRef.current, copy.lateSpokenKept, copy.lateSpokenKeptListening)")).toBe(true);
    expect(talkRoom.includes("waitExitNoteActive(note, [copy.lateSpokenKeptListening, copy.lateSpokenDropped, copy.originalOpening, copy.goodbyeWaiting, copy.originalFailed]) ? note : copy.listening")).toBe(true);
  });
});

describe("hold microphone start", () => {
  it("names the hold-to-talk microphone wait before recording starts", async () => {
    const { readFileSync } = await import("node:fs");
    const { resolve } = await import("node:path");
    const talkRoom = readFileSync(resolve(__dirname, "../../src/components/talk/talk-room.tsx"), "utf8");
    const start = talkRoom.indexOf("async function startListen");
    const end = talkRoom.indexOf("async function goodbye");
    const listen = talkRoom.slice(start, end);
    expect(listen.indexOf("setNote(copy.handsFreeStarting)")).toBeGreaterThan(-1);
    expect(listen.indexOf("setNote(copy.handsFreeStarting)")).toBeLessThan(listen.indexOf("await navigator.mediaDevices.getUserMedia"));
  });
});

describe("original clip wait", () => {
  it("names the original recording fetch while the clip is opening", async () => {
    const { readFileSync } = await import("node:fs");
    const { resolve } = await import("node:path");
    const talkRoom = readFileSync(resolve(__dirname, "../../src/components/talk/talk-room.tsx"), "utf8");
    const start = talkRoom.indexOf("async function toggleOriginalClip");
    const end = talkRoom.indexOf("function mergeAnswerIntoPlayback");
    const clip = talkRoom.slice(start, end);
    expect(clip.includes("setNote(copy.originalOpening)")).toBe(true);
    expect(clip.indexOf("setNote(copy.originalOpening)")).toBeLessThan(clip.indexOf("await fetch(clip.audioUrl)"));
  });
});

describe("goodbye wait", () => {
  it("names the goodbye wait while the room is closing", async () => {
    const { readFileSync } = await import("node:fs");
    const { resolve } = await import("node:path");
    const talkRoom = readFileSync(resolve(__dirname, "../../src/components/talk/talk-room.tsx"), "utf8");
    const start = talkRoom.indexOf("async function goodbye");
    const end = talkRoom.indexOf("const lastAnswered");
    const closing = talkRoom.slice(start, end);
    expect(closing.includes("setNote(copy.goodbyeWaiting)")).toBe(true);
    expect(closing.indexOf("setNote(copy.goodbyeWaiting)")).toBeLessThan(closing.indexOf("/goodbye"));
  });
});

describe("hold microphone ask lock", () => {
  it("blocks a typed ask while hold-to-talk is still opening the microphone", async () => {
    const { readFileSync } = await import("node:fs");
    const { resolve } = await import("node:path");
    const talkRoom = readFileSync(resolve(__dirname, "../../src/components/talk/talk-room.tsx"), "utf8");
    expect(talkRoom.includes("typedAskAllowed(phase, hands.transcribing || holdTranscribing || holdMicStarting || (handsFreeOn && !hands.active) || closing || originalOpening)")).toBe(true);
  });

  it("starts recording only while the hold is current and the room is still ready", async () => {
    const { readFileSync } = await import("node:fs");
    const { resolve } = await import("node:path");
    const talkRoom = readFileSync(resolve(__dirname, "../../src/components/talk/talk-room.tsx"), "utf8");
    expect(talkRoom.includes("phaseRef.current !== \"ready\"")).toBe(true);
  });
});

describe("hold transcription idle offers", () => {
  it("keeps the silence nudge and break offer waiting while hold-to-talk is still reading the released words", async () => {
    const { readFileSync } = await import("node:fs");
    const { resolve } = await import("node:path");
    const talkRoom = readFileSync(resolve(__dirname, "../../src/components/talk/talk-room.tsx"), "utf8");
    expect(talkRoom.includes("!hands.transcribing &&\n    !holdTranscribing &&\n    !holdMicStarting &&")).toBe(true);
    expect(talkRoom.includes("!hands.hearing && !hands.transcribing && !holdTranscribing && !holdMicStarting")).toBe(true);
  });
});

describe("askAllowedDuringHoldWait", () => {
  it("does not start a question while hold-to-talk is still reading the released words", () => {
    expect(askAllowedDuringHoldWait(false, true)).toBe(false);
  });

  it("does not start a question while hold-to-talk is still opening the microphone", () => {
    expect(askAllowedDuringHoldWait(true, false)).toBe(false);
  });

  it("still starts a question after hold-to-talk finishes", () => {
    expect(askAllowedDuringHoldWait(false, false)).toBe(true);
  });

  it("is used by the talk room before a question starts", async () => {
    const { readFileSync } = await import("node:fs");
    const { resolve } = await import("node:path");
    const talkRoom = readFileSync(resolve(__dirname, "../../src/components/talk/talk-room.tsx"), "utf8");
    expect(talkRoom.includes("askAllowedDuringHoldWait(holdMicStarting, holdTranscribing)")).toBe(true);
  });
});

describe("keyboard hold release", () => {
  it("keeps the hold button enabled while hold-to-talk is still opening the microphone", async () => {
    const { readFileSync } = await import("node:fs");
    const { resolve } = await import("node:path");
    const talkRoom = readFileSync(resolve(__dirname, "../../src/components/talk/talk-room.tsx"), "utf8");
    expect(talkRoom.includes("className={`${styles.hold} ${styles.control}`}\n            disabled={!typedAskAllowed(phase, hands.transcribing || holdTranscribing || (handsFreeOn && !hands.active) || closing || originalOpening) || offlineAskBlocked(online) || sessionId === null}")).toBe(true);
  });
});

describe("holdReleaseClearsWait", () => {
  it("ends a hold-to-talk wait when the button blurs before recording starts", () => {
    expect(holdReleaseClearsWait(false, true)).toBe(true);
  });

  it("still ends a hold when recording is already in progress", () => {
    expect(holdReleaseClearsWait(true, false)).toBe(true);
  });

  it("does not treat an idle hold button as a release", () => {
    expect(holdReleaseClearsWait(false, false)).toBe(false);
  });

  it("is used by the talk room when the hold button blurs", async () => {
    const { readFileSync } = await import("node:fs");
    const { resolve } = await import("node:path");
    const talkRoom = readFileSync(resolve(__dirname, "../../src/components/talk/talk-room.tsx"), "utf8");
    expect(talkRoom.includes("holdReleaseClearsWait(recorder.current?.state === \"recording\", holdMicStarting)")).toBe(true);
  });
});

describe("short wait over leftover issue", () => {
  it("shows a named short wait even when an earlier issue is still present", async () => {
    const { readFileSync } = await import("node:fs");
    const { resolve } = await import("node:path");
    const talkRoom = readFileSync(resolve(__dirname, "../../src/components/talk/talk-room.tsx"), "utf8");
    expect(talkRoom.includes("thinkingNoteVisible(note, [copy.handsFreeStarting, copy.originalOpening, copy.goodbyeWaiting])")).toBe(true);
  });
});

describe("holdButtonLabel", () => {
  it("names the microphone wait on the hold button while hold-to-talk is still opening", () => {
    expect(holdButtonLabel(false, true, "I'm listening…", "Getting the microphone ready…", "Hold to talk")).toBe("Getting the microphone ready…");
  });

  it("still names recording on the hold button while hold-to-talk is listening", () => {
    expect(holdButtonLabel(true, false, "I'm listening…", "Getting the microphone ready…", "Hold to talk")).toBe("I'm listening…");
  });

  it("still invites a hold when the microphone is idle", () => {
    expect(holdButtonLabel(false, false, "I'm listening…", "Getting the microphone ready…", "Hold to talk")).toBe("Hold to talk");
  });

  it("is used by the talk room hold button", async () => {
    const { readFileSync } = await import("node:fs");
    const { resolve } = await import("node:path");
    const talkRoom = readFileSync(resolve(__dirname, "../../src/components/talk/talk-room.tsx"), "utf8");
    expect(talkRoom.includes("holdButtonLabel(phase === \"listening\", holdMicStarting, copy.listening, copy.handsFreeStarting, copy.hold)")).toBe(true);
  });
});

describe("leftoverStopIssue", () => {
  it("treats a confirmed stop as leftover once a new hold starts", () => {
    expect(leftoverStopIssue("turn_cancelled")).toBe(true);
  });

  it("treats an unconfirmed stop as leftover once a new hold starts", () => {
    expect(leftoverStopIssue("turn_cancel_unconfirmed")).toBe(true);
  });

  it("does not treat a network drop as a leftover stop", () => {
    expect(leftoverStopIssue("network")).toBe(false);
  });

  it("is used by the talk room when a new hold, original clip, or goodbye starts", async () => {
    const { readFileSync } = await import("node:fs");
    const { resolve } = await import("node:path");
    const talkRoom = readFileSync(resolve(__dirname, "../../src/components/talk/talk-room.tsx"), "utf8");
    expect(talkRoom.includes("if (leftoverStopIssue(issue)) setIssue(null);")).toBe(true);
    expect(talkRoom.includes("currentNoteOverLeftoverStop(note, issue, [copy.checkWords, copy.micBlocked, copy.originalFailed, copy.goodbyeNotConfirmed, copy.handsFreeMicBlocked, copy.handsFreeFailed, copy.missed, copy.copyReplyDone, copy.copyReplyFailed, copy.quoteReplyKeepDraft, copy.quoteReplyCut, copy.askDifferentlyKeepDraft, copy.voiceFailed, copy.voiceQuota, autoplayCopy.note, copy.misheard, copy.acknowledged, copy.lateSpokenDropped])")).toBe(true);
  });
});

describe("currentNoteOverLeftoverStop", () => {
  it("does not hide a network drop behind a check-words note", () => {
    expect(currentNoteOverLeftoverStop("Check the words, then send.", "network", ["Check the words, then send."])).toBe(false);
  });

  it("keeps a check-words note over a leftover stop", () => {
    expect(currentNoteOverLeftoverStop("Check the words, then send.", "turn_cancelled", ["Check the words, then send."])).toBe(true);
  });

  it("is used by the talk room so a current note covers only a leftover stop", async () => {
    const { readFileSync } = await import("node:fs");
    const { resolve } = await import("node:path");
    const talkRoom = readFileSync(resolve(__dirname, "../../src/components/talk/talk-room.tsx"), "utf8");
    expect(talkRoom.includes("currentNoteOverLeftoverStop(note, issue, [copy.checkWords, copy.micBlocked, copy.originalFailed, copy.goodbyeNotConfirmed, copy.handsFreeMicBlocked, copy.handsFreeFailed, copy.missed, copy.copyReplyDone, copy.copyReplyFailed, copy.quoteReplyKeepDraft, copy.quoteReplyCut, copy.askDifferentlyKeepDraft, copy.voiceFailed, copy.voiceQuota, autoplayCopy.note, copy.misheard, copy.acknowledged, copy.lateSpokenDropped])")).toBe(true);
  });

  it("keeps a hands-free failure note over a leftover stop in the talk room", async () => {
    const { readFileSync } = await import("node:fs");
    const { resolve } = await import("node:path");
    const talkRoom = readFileSync(resolve(__dirname, "../../src/components/talk/talk-room.tsx"), "utf8");
    expect(talkRoom.includes("copy.goodbyeNotConfirmed, copy.handsFreeMicBlocked, copy.handsFreeFailed, copy.missed, copy.copyReplyDone, copy.copyReplyFailed, copy.quoteReplyKeepDraft, copy.quoteReplyCut, copy.askDifferentlyKeepDraft")).toBe(true);
  });

  it("keeps a playback recovery note over a leftover stop in the talk room", async () => {
    const { readFileSync } = await import("node:fs");
    const { resolve } = await import("node:path");
    const talkRoom = readFileSync(resolve(__dirname, "../../src/components/talk/talk-room.tsx"), "utf8");
    expect(talkRoom.includes("copy.askDifferentlyKeepDraft, copy.voiceFailed, copy.voiceQuota, autoplayCopy.note, copy.misheard, copy.acknowledged, copy.lateSpokenDropped]")).toBe(true);
  });

  it("keeps a misunderstanding or acknowledgement note over a leftover stop in the talk room", async () => {
    const { readFileSync } = await import("node:fs");
    const { resolve } = await import("node:path");
    const talkRoom = readFileSync(resolve(__dirname, "../../src/components/talk/talk-room.tsx"), "utf8");
    expect(talkRoom.includes("autoplayCopy.note, copy.misheard, copy.acknowledged, copy.lateSpokenDropped]")).toBe(true);
  });

  it("keeps a late spoken-drop note over a leftover stop in the talk room", async () => {
    const { readFileSync } = await import("node:fs");
    const { resolve } = await import("node:path");
    const talkRoom = readFileSync(resolve(__dirname, "../../src/components/talk/talk-room.tsx"), "utf8");
    expect(talkRoom.includes("copy.acknowledged, copy.lateSpokenDropped]")).toBe(true);
  });
});

describe("handsFreeTranscribeVisible", () => {
  it("names hands-free transcription on the status line while the room is ready", () => {
    expect(handsFreeTranscribeVisible(true, "ready")).toBe(true);
  });

  it("does not name hands-free transcription while a question is thinking", () => {
    expect(handsFreeTranscribeVisible(true, "thinking")).toBe(false);
  });

  it("is used by the talk room status line", async () => {
    const { readFileSync } = await import("node:fs");
    const { resolve } = await import("node:path");
    const talkRoom = readFileSync(resolve(__dirname, "../../src/components/talk/talk-room.tsx"), "utf8");
    expect(talkRoom.includes("handsFreeTranscribeVisible(hands.transcribing, phase)")).toBe(true);
  });
});

describe("composerWaitNoteCleared", () => {
  it("clears a check-words note when the composer is emptied", () => {
    expect(composerWaitNoteCleared("Check the words, then send.", "", ["Check the words, then send.", "The typed words stay. The spoken words were not kept."])).toBe("");
  });

  it("clears a combined wait-exit note when the composer is emptied", () => {
    expect(composerWaitNoteCleared("Check the words, then send. I didn't catch that. You can try again, or type.", "", ["Check the words, then send."])).toBe("I didn't catch that. You can try again, or type.");
  });

  it("keeps the wait-outcome sentence after emptying a concatenated drop note", () => {
    expect(composerWaitNoteCleared("The original recording could not play. The words are still here to read. The typed words stay. The spoken words were not kept.", "", ["Check the words, then send.", "The typed words stay. The spoken words were not kept."], ["The original recording could not play. The words are still here to read."])).toBe("The original recording could not play. The words are still here to read.");
  });

  it("keeps a miss or failure sentence after emptying a drop-first extras note", () => {
    expect(composerWaitNoteCleared("The typed words stay. The spoken words were not kept. I didn't catch that. You can try again, or type.", "", ["Check the words, then send.", "The typed words stay. The spoken words were not kept."])).toBe("I didn't catch that. You can try again, or type.");
  });

  it("keeps a miss or failure after emptying an original-fail note that also named a drop", () => {
    expect(composerWaitNoteCleared("The original recording could not play. The words are still here to read. The typed words stay. The spoken words were not kept. I didn't catch that. You can try again, or type.", "", ["Check the words, then send.", "The typed words stay. The spoken words were not kept."], ["The original recording could not play. The words are still here to read."])).toBe("The original recording could not play. The words are still here to read. I didn't catch that. You can try again, or type.");
  });

  it("keeps a miss or failure after emptying an unconfirmed-goodbye note that also named a drop", () => {
    expect(composerWaitNoteCleared("We could not confirm the goodbye yet. Try again. The typed words stay. The spoken words were not kept. I didn't catch that. You can try again, or type.", "", ["Check the words, then send.", "The typed words stay. The spoken words were not kept."], ["We could not confirm the goodbye yet. Try again."])).toBe("We could not confirm the goodbye yet. Try again. I didn't catch that. You can try again, or type.");
  });

  it("is used by the talk room composer", async () => {
    const { readFileSync } = await import("node:fs");
    const { resolve } = await import("node:path");
    const talkRoom = readFileSync(resolve(__dirname, "../../src/components/talk/talk-room.tsx"), "utf8");
    expect(talkRoom.includes("composerWaitNoteCleared(current, next, [copy.checkWords, copy.lateSpokenDropped, copy.lateSpokenKept], [copy.originalFailed, copy.goodbyeNotConfirmed])")).toBe(true);
  });
});

describe("waitExitNoteActive", () => {
  it("treats a combined original-fail note as the named wait sentence", () => {
    expect(waitExitNoteActive("The original recording could not play. The words are still here to read. The typed words stay. The spoken words were not kept.", ["The original recording could not play. The words are still here to read."])).toBe(true);
  });

  it("is used by the talk room so Ask again stays hidden beside a combined wait-exit note", async () => {
    const { readFileSync } = await import("node:fs");
    const { resolve } = await import("node:path");
    const talkRoom = readFileSync(resolve(__dirname, "../../src/components/talk/talk-room.tsx"), "utf8");
    expect(talkRoom.includes("waitExitNoteActive(note, [copy.checkWords, copy.lateSpokenDropped, copy.lateSpokenKept, copy.originalFailed, copy.missed, copy.handsFreeMicBlocked, copy.handsFreeFailed])")).toBe(true);
  });
});

describe("composerWaitActive", () => {
  it("keeps a composer wait while waiting words remain in the composer", () => {
    expect(composerWaitActive(true, "kept words")).toBe(true);
  });

  it("ends a composer wait when the composer is emptied", () => {
    expect(composerWaitActive(true, "")).toBe(false);
  });

  it("is used by the talk room when repair, complaint, or acknowledgement empties the composer", async () => {
    const { readFileSync } = await import("node:fs");
    const { resolve } = await import("node:path");
    const talkRoom = readFileSync(resolve(__dirname, "../../src/components/talk/talk-room.tsx"), "utf8");
    expect(talkRoom.includes("setDraft(\"\");\n      setNote((current) => composerWaitNoteCleared(current, \"\", [copy.checkWords, copy.lateSpokenDropped, copy.lateSpokenKept], [copy.originalFailed, copy.goodbyeNotConfirmed]));\n      setComposerWait(false);")).toBe(true);
  });

  it("is used by the talk room when restore keeps spoken words in the composer", async () => {
    const { readFileSync } = await import("node:fs");
    const { resolve } = await import("node:path");
    const talkRoom = readFileSync(resolve(__dirname, "../../src/components/talk/talk-room.tsx"), "utf8");
    expect(talkRoom.includes("else if (announceKeptSpeechDuringRestore(restoringDropRef.current)) setNote(copy.keptDuringRestore);\n        setComposerWait(true);")).toBe(true);
  });
});
