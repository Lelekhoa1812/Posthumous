import { describe, expect, it } from "vitest";
import { streamDropIssue } from "../../src/lib/talk/stream-drop";

describe("streamDropIssue", () => {
  it("treats a drop after the server accepted the question as an unknown outcome", () => {
    expect(streamDropIssue(true)).toBe("turn_unknown");
  });

  it("treats a drop before the server accepted the question as a network failure", () => {
    expect(streamDropIssue(false)).toBe("network");
  });
});
