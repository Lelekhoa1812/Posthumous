import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { unavailableAskAgainVisible } from "../../src/lib/talk/unavailable-ask-again";

const talkRoom = readFileSync(resolve(__dirname, "../../src/components/talk/talk-room.tsx"), "utf8");

describe("unavailableAskAgainVisible", () => {
  it("offers Ask again when the stories could not be searched", () => {
    expect(
      unavailableAskAgainVisible(
        "ABSTAIN",
        [{ text: "The stories could not be searched just now. Please ask again in a moment." }],
        "ready",
      ),
    ).toBe(true);
  });

  it("offers Ask again when the Vietnamese search-failed line is shown", () => {
    expect(
      unavailableAskAgainVisible(
        "ABSTAIN",
        [{ text: "Lúc này chưa tra được các câu chuyện. Bạn có thể hỏi lại sau một chút." }],
        "ready",
      ),
    ).toBe(true);
  });

  it("does not offer Ask again after a true abstain", () => {
    expect(
      unavailableAskAgainVisible("ABSTAIN", [{ text: "Their stories do not mention that." }], "ready"),
    ).toBe(false);
  });

  it("hides Ask again while spoken words are still being read", () => {
    expect(
      unavailableAskAgainVisible(
        "ABSTAIN",
        [{ text: "The stories could not be searched just now. Please ask again in a moment." }],
        "ready",
        true,
      ),
    ).toBe(false);
  });

  it("hides Ask again while goodbye is waiting or unconfirmed", () => {
    expect(
      unavailableAskAgainVisible(
        "ABSTAIN",
        [{ text: "The stories could not be searched just now. Please ask again in a moment." }],
        "ready",
        false,
        true,
      ),
    ).toBe(false);
  });

  it("hides Ask again while check-words or kept typed words are waiting", () => {
    expect(
      unavailableAskAgainVisible(
        "ABSTAIN",
        [{ text: "The stories could not be searched just now. Please ask again in a moment." }],
        "ready",
        false,
        false,
        true,
      ),
    ).toBe(false);
  });

  it("hides Ask again while an original recording is opening", () => {
    expect(
      unavailableAskAgainVisible(
        "ABSTAIN",
        [{ text: "The stories could not be searched just now. Please ask again in a moment." }],
        "ready",
        false,
        false,
        false,
        true,
      ),
    ).toBe(false);
  });

  it("hides Ask again when a later failed question already offers Ask again", () => {
    expect(
      unavailableAskAgainVisible(
        "ABSTAIN",
        [{ text: "The stories could not be searched just now. Please ask again in a moment." }],
        "ready",
        false,
        false,
        false,
        false,
        true,
      ),
    ).toBe(false);
  });

  it("hides Ask again while a leftover-stop current note is the status sentence", () => {
    expect(
      unavailableAskAgainVisible(
        "ABSTAIN",
        [{ text: "The stories could not be searched just now. Please ask again in a moment." }],
        "ready",
        false,
        false,
        false,
        false,
        false,
        true,
      ),
    ).toBe(false);
  });
});

describe("talk room unavailable Ask again", () => {
  it("offers Ask again after the stories could not be searched", () => {
    expect(talkRoom.includes("unavailableAskAgainVisible")).toBe(true);
  });

  it("is used by the talk room while spoken words are still being read", () => {
    expect(talkRoom.includes("composerWaitActive(composerWait, draft)")).toBe(true);
  });

  it("is used by the talk room when a later failed question already offers Ask again", () => {
    expect(talkRoom.includes("lastFailed != null && exchanges.indexOf(lastFailed) > exchanges.indexOf(lastAnswered)")).toBe(true);
  });

  it("is used by the talk room while a leftover-stop current note is showing", () => {
    expect(talkRoom.includes("lastFailed != null && exchanges.indexOf(lastFailed) > exchanges.indexOf(lastAnswered), currentNoteOverLeftoverStop(note, issue, [copy.checkWords, copy.micBlocked, copy.originalFailed, copy.goodbyeNotConfirmed, copy.handsFreeMicBlocked, copy.handsFreeFailed, copy.missed, copy.copyReplyDone, copy.copyReplyFailed, copy.quoteReplyKeepDraft, copy.quoteReplyCut, copy.askDifferentlyKeepDraft, copy.voiceFailed, copy.voiceQuota, autoplayCopy.note, copy.misheard, copy.acknowledged, copy.lateSpokenDropped])")).toBe(true);
  });
});
