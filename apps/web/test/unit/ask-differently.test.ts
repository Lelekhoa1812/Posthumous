import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { askDifferentlyDraft, askDifferentlyVisible } from "../../src/lib/talk/ask-differently";

const talkRoom = readFileSync(resolve(__dirname, "../../src/components/talk/talk-room.tsx"), "utf8");

describe("askDifferentlyVisible", () => {
  it("offers Ask differently after an abstain", () => {
    expect(askDifferentlyVisible("ABSTAIN", "answered", "ready")).toBe(true);
  });

  it("offers Ask differently after a partial answer", () => {
    expect(askDifferentlyVisible("PARTIAL", "answered", "ready")).toBe(true);
  });

  it("does not offer Ask differently after a full answer", () => {
    expect(askDifferentlyVisible("ANSWER", "answered", "ready")).toBe(false);
  });

  it("offers Ask differently after a clarify so the listener can rephrase", () => {
    expect(askDifferentlyVisible("CLARIFY", "answered", "ready")).toBe(true);
  });

  it("does not offer Ask differently after a blocked or neutral reply", () => {
    expect(askDifferentlyVisible("BLOCK", "answered", "ready")).toBe(false);
    expect(askDifferentlyVisible("NEUTRAL", "answered", "ready")).toBe(false);
  });

  it("hides Ask differently while spoken words are still being read", () => {
    expect(askDifferentlyVisible("ABSTAIN", "answered", "ready", true)).toBe(false);
  });
});

describe("talk room Ask differently", () => {
  it("is used by the talk room while spoken words are still being read", () => {
    expect(talkRoom.includes("askDifferentlyVisible(item.outcome, item.status, phase, hands.transcribing || holdTranscribing || holdMicStarting || handsState === \"starting\"")).toBe(true);
  });
});

describe("askDifferentlyDraft", () => {
  it("keeps the previous question so the listener can rephrase it", () => {
    expect(askDifferentlyDraft("Where was the market?")).toBe("Where was the market?");
  });
});

describe("askDifferentlyMayReplace", () => {
  it("keeps typed words already in the composer", async () => {
    const { askDifferentlyMayReplace } = await import("../../src/lib/talk/ask-differently");
    expect(askDifferentlyMayReplace("And where did she plant it?")).toBe(false);
  });

  it("lets Ask differently fill an empty composer", async () => {
    const { askDifferentlyMayReplace } = await import("../../src/lib/talk/ask-differently");
    expect(askDifferentlyMayReplace("")).toBe(true);
  });

  it("is used by the talk room so typed words stay", () => {
    expect(talkRoom.includes("askDifferentlyMayReplace(draft)")).toBe(true);
    expect(talkRoom.includes("copy.askDifferentlyKeepDraft")).toBe(true);
  });
});

describe("talk room Ask differently", () => {
  it("offers Ask differently and keeps the previous question visible", () => {
    expect(talkRoom.includes("askDifferentlyVisible")).toBe(true);
    expect(talkRoom.includes("copy.askDifferently")).toBe(true);
    expect(talkRoom.includes("askDifferentlyDraft")).toBe(true);
  });

  it("clears the previous question once the rephrased ask is accepted", () => {
    expect(talkRoom.includes("setRephraseAsked(null)")).toBe(true);
  });
});
