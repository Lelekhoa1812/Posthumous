import { describe, expect, it } from "vitest";
import { thinkingNoteVisible } from "../../src/lib/talk/thinking-note";

const allowed = ["Reply copied.", "The quote was cut to fit the question box. Copy reply still has the full words."];

describe("thinkingNoteVisible", () => {
  it("shows a copy confirmation while the room is thinking or restoring", () => {
    expect(thinkingNoteVisible("Reply copied.", allowed)).toBe(true);
  });

  it("hides a note that is not a listener action", () => {
    expect(thinkingNoteVisible("Thinking about their stories…", allowed)).toBe(false);
  });
});
