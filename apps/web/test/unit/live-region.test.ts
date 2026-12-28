import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { liveStatusText } from "../../src/lib/talk/live-region";

const talkRoom = readFileSync(resolve(__dirname, "../../src/components/talk/talk-room.tsx"), "utf8");
const turnFeedback = readFileSync(resolve(__dirname, "../../src/components/talk/turn-feedback.tsx"), "utf8");

describe("liveStatusText", () => {
  it("stays empty while the notice is hidden, so the region can remain mounted", () => {
    expect(liveStatusText(false, "Listening. Talk, then pause when you are done.")).toBe("");
  });

  it("returns the notice text when it is showing", () => {
    expect(liveStatusText(true, "Listening. Talk, then pause when you are done.")).toBe(
      "Listening. Talk, then pause when you are done.",
    );
  });
});

describe("talk room live regions stay mounted", () => {
  it("keeps the hands-free status region in the tree and updates its text", () => {
    expect(talkRoom).toContain("liveStatusText(handsFreeOn");
    expect(talkRoom).not.toMatch(/\{handsFreeOn \? \(\s*<span className=\{styles\.handsIndicator\}/);
  });

  it("keeps the break-offer region in the tree and updates its text", () => {
    expect(talkRoom).toContain("liveStatusText(breakOffer.visible");
    expect(talkRoom).not.toMatch(/\{breakOffer\.visible \? \(\s*<div className=\{styles\.nudge\}/);
  });

  it("keeps the silence-nudge region in the tree and updates its text", () => {
    expect(talkRoom).toMatch(/liveStatusText\(\s*Boolean\(silenceNudge && lastAnswered\)/);
    expect(talkRoom).not.toMatch(/\{silenceNudge && lastAnswered \? \(\s*<p className=\{styles\.nudge\}/);
  });

  it("keeps the feedback-thanks region in the tree and updates its text", () => {
    expect(turnFeedback).toContain("liveStatusText(phase === \"thanked\"");
    expect(turnFeedback).not.toMatch(/if \(phase === "thanked"\) \{\s*return \(\s*<p className=\{styles\.feedbackNote\} role="status">/);
  });
});
