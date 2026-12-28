import { describe, expect, it } from "vitest";
import { escapeStopsTurn } from "../../src/lib/talk/escape-stop";

describe("escapeStopsTurn", () => {
  it("stops a waiting turn when no citation sheet is open", () => {
    expect(escapeStopsTurn("thinking", false)).toBe(true);
  });

  it("leaves Escape for the citation sheet while a turn is waiting", () => {
    expect(escapeStopsTurn("thinking", true)).toBe(false);
  });

  it("does not stop a turn when the room is ready", () => {
    expect(escapeStopsTurn("ready", false)).toBe(false);
  });
});
