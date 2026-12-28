import { describe, expect, it } from "vitest";
import { composerTypingStopsVoice } from "../../src/lib/talk/composer-voice";

describe("composerTypingStopsVoice", () => {
  it("keeps the reply playing while the listener types a follow-up", () => {
    expect(composerTypingStopsVoice()).toBe(false);
  });
});
