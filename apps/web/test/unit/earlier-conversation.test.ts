import { describe, expect, it } from "vitest";
import { markEarlierConversation, mergeEarlierConversation } from "../../src/lib/talk/earlier-conversation";
import type { Exchange } from "../../src/lib/talk/restored-exchanges";

const line = (requestId: string): Exchange => ({
  requestId,
  asked: "Where did she grow up?",
  status: "answered",
  code: null,
  lines: [],
  safety: "NONE",
  suggestions: [],
  turnId: "t1",
});

describe("earlier conversation", () => {
  it("marks the lines already on screen as the earlier conversation", () => {
    expect(markEarlierConversation([line("a")]).map((item) => item.earlier)).toEqual([true]);
  });

  it("keeps earlier lines in front of the new conversation", () => {
    const merged = mergeEarlierConversation(markEarlierConversation([line("a")]), [line("b")]);
    expect(merged.map((item) => item.requestId)).toEqual(["a", "b"]);
    expect(merged[0]?.earlier).toBe(true);
    expect(merged[1]?.earlier).toBeUndefined();
  });
});
