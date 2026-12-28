import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { markEarlierConversation, mergeEarlierConversation, thisVisitAnswered, thisVisitEmpty } from "../../src/lib/talk/earlier-conversation";
import type { Exchange } from "../../src/lib/talk/restored-exchanges";

const talkRoom = readFileSync(resolve(__dirname, "../../src/components/talk/talk-room.tsx"), "utf8");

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

  it("treats a new conversation as empty while earlier lines stay on screen", () => {
    expect(thisVisitEmpty(markEarlierConversation([line("a")]))).toBe(true);
    expect(thisVisitEmpty([line("b")])).toBe(false);
  });

  it("shows the opening starters again after Start again", () => {
    expect(talkRoom.includes("thisVisitEmpty(exchanges)")).toBe(true);
  });

  it("does not treat an earlier answered line as this visit's last answer", () => {
    const earlier = markEarlierConversation([{ ...line("a"), suggestions: [{ unitId: "u1", text: "And then?" }] }]);
    expect(thisVisitAnswered(earlier)).toBeUndefined();
    expect(thisVisitAnswered([...earlier, line("b")])?.requestId).toBe("b");
    expect(talkRoom.includes("thisVisitAnswered(exchanges)")).toBe(true);
  });
});
