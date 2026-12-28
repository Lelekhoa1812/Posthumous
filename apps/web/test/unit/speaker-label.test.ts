import { describe, expect, it } from "vitest";
import { transcriptSpeaker } from "../../src/lib/talk/speaker-label";

describe("transcriptSpeaker", () => {
  it("labels the listener's question as You", () => {
    expect(transcriptSpeaker("asked", "You", "Mai Linh")).toBe("You");
  });

  it("labels the reply with the person's name", () => {
    expect(transcriptSpeaker("reply", "You", "Mai Linh")).toBe("Mai Linh");
  });
});
