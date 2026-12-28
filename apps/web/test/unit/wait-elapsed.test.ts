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
});
