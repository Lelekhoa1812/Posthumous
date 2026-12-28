import { describe, expect, it } from "vitest";
import { conversationText } from "@/lib/talk/conversation-text";
import type { Exchange } from "@/lib/talk/restored-exchanges";

const labels = { title: "A conversation with Nana", aiNote: "Replies are AI-generated from her stories.", you: "You", reply: "Nana", from: "From", newConversation: "New conversation" };
const line = (text: string, sourceLabels: string[] = []) =>
  ({ kind: "DIRECT", text, caption: null, voice: "TEXT", sources: sourceLabels.map((label) => ({ unitId: label, charStart: 0, charEnd: 1, label })) }) as unknown as Exchange["lines"][number];
const ex = (over: Partial<Exchange>): Exchange => ({ requestId: "r", asked: "q", status: "answered", code: null, lines: [], safety: "NONE" as Exchange["safety"], suggestions: [], turnId: "t", ...over });

describe("conversationText", () => {
  it("writes the heading, the AI note, each question and reply, and the stories a reply drew on", () => {
    const text = conversationText(
      [ex({ asked: "Where did you grow up?", lines: [line("In a small village by the river.", ["The village", "The village", "The river"])] })],
      labels,
      "2026-12-10",
    );
    expect(text).toBe(
      "A conversation with Nana\n2026-12-10\n\nReplies are AI-generated from her stories.\n\nYou: Where did you grow up?\nNana: In a small village by the river.\n  From: The village; The river\n",
    );
  });

  it("leaves out unanswered turns and turns answered with crisis resources", () => {
    const text = conversationText(
      [
        ex({ asked: "waiting one", status: "waiting" }),
        ex({ asked: "failed one", status: "failed" }),
        ex({ asked: "a hard moment", safety: "CRISIS" as Exchange["safety"], lines: [line("resources")] }),
        ex({ asked: "kept", lines: [line("an answer")] }),
      ],
      labels,
      "2026-12-10",
    );
    expect(text).toContain("You: kept");
    expect(text).not.toContain("waiting one");
    expect(text).not.toContain("failed one");
    expect(text).not.toContain("a hard moment");
    expect(text).not.toContain("resources");
  });

  it("keeps a stopped reply that already had lines", () => {
    const text = conversationText(
      [ex({ asked: "Where did you grow up?", status: "failed", code: "turn_stopped", lines: [line("In a small village by the river.")] })],
      labels,
      "2026-12-10",
    );
    expect(text).toContain("You: Where did you grow up?");
    expect(text).toContain("Nana: In a small village by the river.");
  });

  it("writes the New conversation divider between earlier lines and the new conversation", () => {
    const text = conversationText(
      [
        ex({ asked: "Where did you grow up?", earlier: true, lines: [line("In a small village by the river.")] }),
        ex({ asked: "Where was the market?", lines: [line("By the river on Sunday.")] }),
      ],
      labels,
      "2026-12-10",
    );
    expect(text).toContain("New conversation");
    expect(text.indexOf("New conversation")).toBeGreaterThan(text.indexOf("Where did you grow up?"));
    expect(text.indexOf("Where was the market?")).toBeGreaterThan(text.indexOf("New conversation"));
  });
});
